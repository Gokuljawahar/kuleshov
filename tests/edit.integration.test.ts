import { spawnSync } from "node:child_process";
import { access, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runExecutable } from "../src/ffmpeg/process.js";

const toolsMissing = ["ffmpeg", "ffprobe"].some((executable) => {
  const { error } = spawnSync(executable, ["-version"], { windowsHide: true });
  return error && "code" in error && error.code === "ENOENT";
});
const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

describe.skipIf(toolsMissing)("real FFmpeg editing tools", () => {
  let directory: string;
  const first = "first clip.mp4";
  const second = "second's clip.mp4";
  const different = "different.mp4";

  async function generate(
    filename: string,
    size: string,
    codec: string,
    audio = false,
    rate = 10,
  ): Promise<void> {
    await runExecutable(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        `testsrc=size=${size}:rate=${rate}`,
        ...(audio
          ? ["-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100"]
          : []),
        "-t",
        "3",
        "-c:v",
        codec,
        "-g",
        "10",
        "-bf",
        "0",
        "-pix_fmt",
        "yuv420p",
        ...(audio ? ["-c:a", "aac"] : []),
        join(directory, filename),
      ],
      { timeoutMs: 10_000 },
    );
  }

  function command(args: string[], expectedExit = 0) {
    const result = spawnSync(
      process.execPath,
      ["--import", import.meta.resolve("tsx"), cli, ...args, "--json"],
      {
        cwd: directory,
        encoding: "utf8",
        windowsHide: true,
        timeout: 30_000,
      },
    );
    expect(result.error).toBeUndefined();
    expect(result.stderr).toBe("");
    expect(result.status, result.stdout).toBe(expectedExit);
    return JSON.parse(result.stdout);
  }

  async function probe(filename: string) {
    return JSON.parse(
      await runExecutable("ffprobe", [
        "-v",
        "error",
        "-show_entries",
        "format=duration:stream=codec_type,codec_name,width,height,nb_frames,start_time,avg_frame_rate",
        "-of",
        "json",
        "-i",
        filename,
      ]),
    );
  }

  beforeEach(async () => {
    directory = await mkdtemp(
      join(await realpath(tmpdir()), "kuleshov-edit-integration-"),
    );
    await generate(first, "160x120", "mpeg4");
    await generate(second, "160x120", "mpeg4");
    await generate(different, "120x160", "libx264", true);
  }, 30_000);

  afterEach(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  it("copies keyframe-aligned trims and re-encodes fractional-frame trims", async () => {
    const original = await readFile(join(directory, first));
    const copy = command(["trim", first, "--start", "00:00:01", "--end", "2"]);
    expect(copy).toMatchObject({
      ok: true,
      mode: "copy",
      output: join(directory, "renders", "first clip-trim-1s-2s.mp4"),
    });
    const copied = await probe(copy.output);
    expect(copied.streams[0].codec_name).toBe("mpeg4");
    expect(Number(copied.format.duration)).toBeCloseTo(1, 2);

    const precise = command([
      "trim",
      first,
      "--start",
      "0.25",
      "--end",
      "00:00:01.750",
      "--output",
      "precise trim.mp4",
    ]);
    expect(precise).toMatchObject({
      ok: true,
      mode: "reencode",
      output: join(directory, "precise trim.mp4"),
    });
    const encoded = await probe(precise.output);
    expect(encoded.streams[0]).toMatchObject({
      codec_name: "h264",
      nb_frames: "15",
      start_time: "0.000000",
    });
    expect(Number(encoded.format.duration)).toBeCloseTo(1.5, 2);
    expect(await readFile(join(directory, first))).toEqual(original);

    const rerun = command(["trim", first, "--start", "1", "--end", "2"], 1);
    expect(rerun.status).toBe("confirmation_required");
    expect(rerun.estimate.destination).toBe(copy.output);
    const replaced = command([
      "trim",
      first,
      "--start",
      "1",
      "--end",
      "2",
      "--confirm",
      "--force",
    ]);
    expect(replaced.ok).toBe(true);
    const source = command(
      [
        "trim",
        first,
        "--start",
        "0",
        "--end",
        "1",
        "--output",
        first,
        "--force",
      ],
      1,
    );
    expect(source.error).toContain("overwrite source footage");
    expect(await readFile(join(directory, first))).toEqual(original);
    const history = (
      await readFile(join(directory, ".kuleshov", "history.jsonl"), "utf8")
    )
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(history.map((entry) => entry.tool)).toEqual([
      "trim",
      "trim",
      "trim",
    ]);
    expect(history[0]).toMatchObject({
      input: { path: first, start: 1, end: 2 },
      output: "renders/first clip-trim-1s-2s.mp4",
    });
  }, 30_000);

  it("joins matching clips and normalizes codec, resolution, and missing audio", async () => {
    const original = await readFile(join(directory, different));
    const copied = command(["concat", first, second]);
    expect(copied).toMatchObject({ ok: true, mode: "copy" });
    const same = await probe(copied.output);
    expect(same.streams[0]).toMatchObject({
      codec_name: "mpeg4",
      width: 160,
      height: 120,
    });
    expect(Number(same.format.duration)).toBeCloseTo(6, 2);

    const normalized = command([
      "concat",
      first,
      different,
      "--output",
      "normalized.mp4",
    ]);
    expect(normalized).toMatchObject({ ok: true, mode: "normalize" });
    const mixed = await probe(normalized.output);
    expect(mixed.streams).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          codec_name: "h264",
          codec_type: "video",
          width: 160,
          height: 120,
        }),
        expect.objectContaining({ codec_name: "aac", codec_type: "audio" }),
      ]),
    );
    expect(Number(mixed.format.duration)).toBeCloseTo(6, 1);
    expect(await readFile(join(directory, different))).toEqual(original);
    const history = (
      await readFile(join(directory, ".kuleshov", "history.jsonl"), "utf8")
    )
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(history.map((entry) => entry.tool)).toEqual(["concat", "concat"]);
    expect(history[1]).toMatchObject({
      input: { paths: [first, different] },
      output: "normalized.mp4",
    });
  }, 30_000);

  it("keeps the largest canvas and fastest rate and honors overrides even on matching clips", async () => {
    await generate("fast.mp4", "640x360", "mpeg4", false, 24);
    await generate("large.mp4", "1280x720", "mpeg4", false, 12);
    const joined = command(["concat", "fast.mp4", "large.mp4"]);
    const full = await probe(joined.output);
    expect(full.streams[0]).toMatchObject({
      width: 1280,
      height: 720,
      avg_frame_rate: "24/1",
    });
    expect(Number(full.format.duration)).toBeCloseTo(6, 2);
    const resized = command([
      "concat",
      first,
      second,
      "--resolution",
      "320x180",
      "--fps",
      "24000/1001",
    ]);
    expect(resized.mode).toBe("normalize");
    const preview = await probe(resized.output);
    expect(preview.streams[0]).toMatchObject({
      width: 320,
      height: 180,
      avg_frame_rate: "24000/1001",
    });
    expect(Number(preview.format.duration)).toBeCloseTo(6, 1);
  }, 30000);

  it("rejects invalid ranges and missing inputs without publishing history", async () => {
    expect(
      command(["trim", first, "--start", "2", "--end", "1"], 1).error,
    ).toContain("after start");
    expect(
      command(["trim", first, "--start", "0", "--end", "4"], 1).error,
    ).toContain("exceeds input duration");
    expect(
      command(["trim", "missing.mp4", "--start", "0", "--end", "1"], 1).error,
    ).toContain("Input file not found");
    expect(command(["concat", first, "missing.mp4"], 1).error).toContain(
      "Input file not found",
    );
    await expect(
      access(join(directory, "renders", "first clip-trim-0s-4s.mp4")),
    ).rejects.toThrow();
    await expect(
      access(join(directory, ".kuleshov", "history.jsonl")),
    ).rejects.toThrow();
  }, 30_000);
});
