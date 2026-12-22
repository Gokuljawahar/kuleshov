import { beforeEach, describe, expect, it, vi } from "vitest";
import { doctor } from "../src/commands/doctor.js";
import { detectWhisper } from "../src/whisper/detect.js";
import { hasFts5 } from "../src/project/database.js";
import { FfmpegEngine } from "../src/ffmpeg/engine.js";
import { installHint, runExecutable } from "../src/ffmpeg/process.js";

vi.mock("../src/ffmpeg/process.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/ffmpeg/process.js")>()),
  runExecutable: vi.fn(),
}));

describe("FfmpegEngine", () => {
  const run = vi.mocked(runExecutable);

  beforeEach(() => {
    run.mockReset();
  });

  it("reports both FFmpeg component versions and preserves doctor's original result", async () => {
    run.mockImplementation(
      async (executable) => `${executable} version test\nconfiguration: test\n`,
    );

    await expect(doctor()).resolves.toEqual({
      ok: true,
      whisper: detectWhisper(process.cwd()),
      fts5: hasFts5(),
      ffmpeg: { available: true, version: "ffmpeg version test" },
      ffprobe: { available: true, version: "ffprobe version test" },
    });
    expect(run).toHaveBeenCalledWith("ffmpeg", ["-version"], {
      timeoutMs: 30_000,
    });
    expect(run).toHaveBeenCalledWith("ffprobe", ["-version"], {
      timeoutMs: 30_000,
    });
  });

  it("reports a missing executable and a version check failure with install guidance", async () => {
    run.mockRejectedValueOnce(
      Object.assign(new Error("not found"), { code: "ENOENT" }),
    );
    run.mockResolvedValueOnce("");
    await expect(new FfmpegEngine().checkAvailability()).resolves.toEqual({
      ok: false,
      components: {
        ffmpeg: { available: false, error: "ffmpeg was not found on PATH." },
        ffprobe: {
          available: false,
          error: "ffprobe could not run: No version information returned.",
        },
      },
      installHint,
    });
  });

  it("probes a video through the existing ffprobe wrapper", async () => {
    run.mockResolvedValue(
      JSON.stringify({
        streams: [{ width: 160, height: 120, codec_name: "mpeg4" }],
        format: { duration: "2" },
      }),
    );
    await expect(new FfmpegEngine().probeVideo("clip.mp4")).resolves.toEqual({
      durationSeconds: 2,
      resolution: { width: 160, height: 120 },
      codec: "mpeg4",
    });
    expect(run).toHaveBeenCalledWith(
      "ffprobe",
      expect.arrayContaining(["-of", "json"]),
    );
  });
});
