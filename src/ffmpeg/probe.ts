import { resolve } from "node:path";
import { sourceColorTags } from "../media/color.js";
import {
  FileProbeError,
  throwIfMediaCancelled,
  type MediaExecutionOptions,
  type VideoMetadata,
} from "../media/media-engine.js";
import { installHint, isMissingExecutable, runExecutable } from "./process.js";

export { FileProbeError, type VideoMetadata } from "../media/media-engine.js";

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
}

function parseDuration(value: unknown): number | undefined {
  if (typeof value !== "number" && typeof value !== "string") return undefined;
  if (typeof value === "string" && value.trim() === "") return undefined;
  const duration = Number(value);
  return Number.isFinite(duration) && duration >= 0 ? duration : undefined;
}

export function parseProbeOutput(output: string): VideoMetadata {
  const data = asRecord(JSON.parse(output) as unknown);
  const streams = data?.streams;
  const stream = Array.isArray(streams) ? asRecord(streams[0]) : undefined;
  if (!stream) throw new FileProbeError("ffprobe found no video stream.");

  const { width, height, codec_name: codec } = stream;
  if (
    typeof width !== "number" ||
    !Number.isInteger(width) ||
    width <= 0 ||
    typeof height !== "number" ||
    !Number.isInteger(height) ||
    height <= 0 ||
    typeof codec !== "string" ||
    codec.length === 0
  ) {
    throw new FileProbeError(
      "ffprobe did not report a valid video resolution and codec.",
    );
  }

  const format = asRecord(data?.format);
  const color = sourceColorTags.parse(stream);
  return {
    ...(Object.keys(color).length && { color }),
    durationSeconds:
      parseDuration(format?.duration) ?? parseDuration(stream.duration) ?? null,
    resolution: { width, height },
    codec,
  };
}

export async function probeVideo(
  filename: string,
  ...options: [options?: MediaExecutionOptions]
): Promise<VideoMetadata> {
  const absolutePath = resolve(filename);
  try {
    const output = await runExecutable(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_entries",
        "format=duration:stream=duration,width,height,codec_name,color_primaries,color_transfer,color_space,color_range",
        "-of",
        "json",
        "-i",
        absolutePath,
      ],
      ...options,
    );
    return parseProbeOutput(output);
  } catch (error) {
    throwIfMediaCancelled(options[0]?.signal);
    if (error instanceof FileProbeError) throw error;
    if (isMissingExecutable(error))
      throw new Error(`ffprobe is missing. ${installHint}`, { cause: error });
    if (error instanceof Error && "code" in error) {
      if (typeof error.code === "number") {
        const stderr =
          "stderr" in error && typeof error.stderr === "string"
            ? error.stderr.trim().split(/\r?\n/).at(-1)?.trim()
            : undefined;
        const reason = stderr?.startsWith(`${absolutePath}:`)
          ? stderr.slice(absolutePath.length + 1).trim()
          : stderr;
        throw new FileProbeError(
          reason?.slice(0, 200) || `ffprobe exited with code ${error.code}.`,
          { cause: error },
        );
      }
      if (error.code === null && "killed" in error && error.killed === true) {
        throw new FileProbeError("ffprobe timed out.", { cause: error });
      }
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not probe ${filename}: ${message}`, {
      cause: error,
    });
  }
}
