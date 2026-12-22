import { renderTimeline } from "./timeline.js";
import {
  throwIfMediaCancelled,
  type ComponentStatus,
  type EngineAvailability,
  type MediaEngine,
  type MediaExecutionOptions,
  type VideoMetadata,
} from "../media/media-engine.js";
import type {
  ConcatRequest,
  EditResult,
  TrimRequest,
  PreviewRequest,
  FinalRequest,
} from "../media/editing.js";
import { concatVideos } from "./concat.js";
import { probeVideo } from "./probe.js";
import { trimVideo } from "./trim.js";
import { installHint, isMissingExecutable, runExecutable } from "./process.js";

type FfmpegComponents = { ffmpeg: ComponentStatus; ffprobe: ComponentStatus };

async function checkExecutable(
  executable: "ffmpeg" | "ffprobe",
  options?: MediaExecutionOptions,
): Promise<ComponentStatus> {
  try {
    const output = await runExecutable(executable, ["-version"], {
      ...options,
      timeoutMs: 30_000,
    });
    const version = output.trim().split(/\r?\n/)[0];
    if (!version) throw new Error("No version information returned.");
    return { available: true, version };
  } catch (error) {
    throwIfMediaCancelled(options?.signal);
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
  async checkAvailability(
    options?: MediaExecutionOptions,
  ): Promise<EngineAvailability<FfmpegComponents>> {
    throwIfMediaCancelled(options?.signal);
    const [ffmpeg, ffprobe] = await Promise.all([
      checkExecutable("ffmpeg", options),
      checkExecutable("ffprobe", options),
    ]);
    const components = { ffmpeg, ffprobe };
    return ffmpeg.available && ffprobe.available
      ? { ok: true, components }
      : { ok: false, components, installHint };
  }

  final(
    request: FinalRequest,
    options?: MediaExecutionOptions,
  ): Promise<number> {
    return renderTimeline(request, options);
  }
  preview(
    request: PreviewRequest,
    options?: MediaExecutionOptions,
  ): Promise<number> {
    return renderTimeline(request, options);
  }

  probeVideo(
    filename: string,
    ...options: [options?: MediaExecutionOptions]
  ): Promise<VideoMetadata> {
    return probeVideo(filename, ...options);
  }

  trim(
    request: TrimRequest,
    options?: MediaExecutionOptions,
  ): Promise<EditResult> {
    return trimVideo(request, options);
  }

  concat(
    request: ConcatRequest,
    options?: MediaExecutionOptions,
  ): Promise<EditResult> {
    return concatVideos(request, options);
  }
}
