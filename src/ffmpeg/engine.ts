import type {
  ComponentStatus,
  EngineAvailability,
  MediaEngine,
  VideoMetadata,
} from "../media/media-engine.js";
import { probeVideo } from "./probe.js";
import { installHint, isMissingExecutable, runExecutable } from "./process.js";

type FfmpegComponents = { ffmpeg: ComponentStatus; ffprobe: ComponentStatus };

async function checkExecutable(
  executable: "ffmpeg" | "ffprobe",
): Promise<ComponentStatus> {
  try {
    const output = await runExecutable(executable, ["-version"], {
      timeoutMs: 30_000,
    });
    const version = output.trim().split(/\r?\n/)[0];
    if (!version) throw new Error("No version information returned.");
    return { available: true, version };
  } catch (error) {
    return {
      available: false,
      error: isMissingExecutable(error)
        ? `${executable} was not found on PATH.`
        : `${executable} could not run: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

// Adapter pattern: expose FFmpeg operations through the engine-independent interface.
export class FfmpegEngine implements MediaEngine {
  async checkAvailability(): Promise<EngineAvailability<FfmpegComponents>> {
    const [ffmpeg, ffprobe] = await Promise.all([
      checkExecutable("ffmpeg"),
      checkExecutable("ffprobe"),
    ]);
    const components = { ffmpeg, ffprobe };
    return ffmpeg.available && ffprobe.available
      ? { ok: true, components }
      : { ok: false, components, installHint };
  }

  probeVideo(filename: string): Promise<VideoMetadata> {
    return probeVideo(filename);
  }
}
