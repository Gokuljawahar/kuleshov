import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { runExecutable } from "../src/ffmpeg/process.js";

const toolsMissing = ["ffmpeg", "ffprobe"].some((executable) => {
  const { error } = spawnSync(executable, ["-version"], { windowsHide: true });
  return error && "code" in error && error.code === "ENOENT";
});
const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

it.skipIf(toolsMissing).each([
  {
    input: "raw.nut",
    output: "render.mkv",
    codec: "rawvideo",
    pixelFormat: "rgb24",
    end: "0.6",
  },
  {
    input: "vp9.webm",
    output: "render.mov",
    codec: "libvpx-vp9",
    pixelFormat: "yuv420p",
    end: "1",
  },
])(
  "re-encodes $input into a muxer-compatible $output",
  async ({ input, output, codec, pixelFormat, end }) => {
    const directory = await mkdtemp(
      join(await realpath(tmpdir()), "kuleshov-muxer-"),
    );
    try {
      const source = join(directory, input);
      await runExecutable(
        "ffmpeg",
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-f",
          "lavfi",
          "-i",
          "testsrc=size=160x120:rate=10",
          "-t",
          "1",
          "-c:v",
          codec,
          "-pix_fmt",
          pixelFormat,
          source,
        ],
        { timeoutMs: 10_000 },
      );
      const footage = await readFile(source);
      const result = spawnSync(
        process.execPath,
        [
          "--import",
          import.meta.resolve("tsx"),
          cli,
          "trim",
          input,
          "--start",
          "0",
          "--end",
          end,
          "--output",
          output,
          "--json",
        ],
        {
          cwd: directory,
          encoding: "utf8",
          windowsHide: true,
          timeout: 30_000,
        },
      );
      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status, result.stdout).toBe(0);
      expect(JSON.parse(result.stdout)).toMatchObject({
        ok: true,
        mode: "reencode",
        output: join(directory, output),
      });
      const probe = JSON.parse(
        await runExecutable("ffprobe", [
          "-v",
          "error",
          "-select_streams",
          "v:0",
          "-show_entries",
          "stream=codec_name:format=duration",
          "-of",
          "json",
          "-i",
          join(directory, output),
        ]),
      );
      expect(probe.streams[0].codec_name).toBe("h264");
      expect(Number(probe.format.duration)).toBeCloseTo(Number(end), 1);
      expect(await readFile(source)).toEqual(footage);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
  30_000,
);
