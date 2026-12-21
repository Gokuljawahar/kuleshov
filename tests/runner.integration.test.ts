import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { runCommand } from "../src/cli/execute.js";
import { runExecutable } from "../src/ffmpeg/process.js";
import { FfmpegTimeoutError } from "../src/ffmpeg/runner.js";
import { MediaCancelledError } from "../src/media/media-engine.js";
import type { ProjectContext } from "../src/project/context.js";
import { ToolRegistry } from "../src/tools/registry.js";
import { emptyInputSchema, type EmptyInput } from "../src/tools/tool.js";

const ffmpegError = spawnSync("ffmpeg", ["-version"], {
  windowsHide: true,
}).error;
const ffmpegMissing = Boolean(
  ffmpegError && "code" in ffmpegError && ffmpegError.code === "ENOENT",
);

it.skipIf(ffmpegMissing)(
  "streams FFmpeg progress through registered CLI tools while JSON mode stays quiet",
  async () => {
    const directory = await mkdtemp(join(tmpdir(), "kuleshov-runner-"));
    try {
      const input = join(directory, "test clip.mp4");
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
          "2",
          "-c:v",
          "mpeg4",
          "-pix_fmt",
          "yuv420p",
          input,
        ],
        { timeoutMs: 10_000 },
      );

      const registry = new ToolRegistry();
      registry.register({
        name: "test-render",
        description: "Exercise a real FFmpeg operation",
        inputSchema: emptyInputSchema,
        async run(_input: EmptyInput, context: ProjectContext) {
          await runExecutable(
            "ffmpeg",
            ["-hide_banner", "-stats", "-i", input, "-f", "null", "-"],
            {
              ...context.execution,
              durationSeconds: 2,
              timeoutMs: 10_000,
            },
          );
          return { ok: true as const };
        },
      });
      const humanWrites = vi.fn();
      const human = await runCommand(
        registry.get("test-render"),
        directory,
        false,
        humanWrites,
      );
      expect(human.exitCode).toBe(0);
      expect(humanWrites.mock.calls[0]?.[0]).toMatch(/^\rFFmpeg: \s*\d+\.\d%$/);
      expect(humanWrites.mock.calls.at(-1)).toEqual(["\n"]);
      const jsonWrites = vi.fn();
      const json = await runCommand(
        registry.get("test-render"),
        directory,
        true,
        jsonWrites,
      );
      expect(jsonWrites).not.toHaveBeenCalled();
      expect(json).toEqual({
        exitCode: 0,
        lines: [{ stream: "stdout", text: '{"ok":true}' }],
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
  30_000,
);

it.skipIf(ffmpegMissing)(
  "cancels a real FFmpeg operation and enforces the configured timeout",
  async () => {
    const args = [
      "-hide_banner",
      "-stats",
      "-re",
      "-f",
      "lavfi",
      "-i",
      "testsrc=size=160x120:rate=10",
      "-t",
      "15",
      "-f",
      "null",
      "-",
    ];
    const controller = new AbortController();
    const onProgress = vi.fn(() => controller.abort());
    await expect(
      runExecutable("ffmpeg", args, {
        durationSeconds: 15,
        signal: controller.signal,
        onProgress,
        timeoutMs: 10_000,
      }),
    ).rejects.toBeInstanceOf(MediaCancelledError);
    expect(onProgress).toHaveBeenCalled();

    await expect(
      runExecutable("ffmpeg", args, { timeoutMs: 100 }),
    ).rejects.toBeInstanceOf(FfmpegTimeoutError);
  },
  20_000,
);
