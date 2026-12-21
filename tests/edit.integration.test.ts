import { spawnSync } from "node:child_process";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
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

  async function generate(
    filename: string,
    size: string,
    codec: string,
    audio = false,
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
        `testsrc=size=${size}:rate=10`,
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
        "format=duration:stream=codec_type,codec_name,width,height,nb_frames,start_time",
        "-of",
        "json",
        "-i",
        filename,
      ]),
    );
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "agentcut-edit-integration-"));
    await generate(first, "160x120", "mpeg4");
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
    expect(rerun.error).toContain("--force");
    const replaced = command([
      "trim",
      first,
      "--start",
      "1",
      "--end",
      "2",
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
      await readFile(join(directory, ".agentcut", "history.jsonl"), "utf8")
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
      input: { path: join(directory, first), start: 1, end: 2 },
      output: copy.output,
    });
  }, 30_000);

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
    await expect(
      access(join(directory, "renders", "first clip-trim-0s-4s.mp4")),
    ).rejects.toThrow();
    await expect(
      access(join(directory, ".agentcut", "history.jsonl")),
    ).rejects.toThrow();
  }, 30_000);
});
