import { resolve } from "node:path";
import { installHint, isMissingExecutable, runExecutable } from "./process.js";

export interface VideoMetadata {
  durationSeconds: number | null;
  resolution: { width: number; height: number };
  codec: string;
}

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
  if (!stream) throw new Error("ffprobe found no video stream.");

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
    throw new Error(
      "ffprobe did not report a valid video resolution and codec.",
    );
  }

  const format = asRecord(data?.format);
  return {
    durationSeconds:
      parseDuration(format?.duration) ?? parseDuration(stream.duration) ?? null,
    resolution: { width, height },
    codec,
  };
}

export async function probeVideo(filename: string): Promise<VideoMetadata> {
  try {
    const output = await runExecutable("ffprobe", [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "format=duration:stream=duration,width,height,codec_name",
      "-of",
      "json",
      "-i",
      resolve(filename),
    ]);
    return parseProbeOutput(output);
  } catch (error) {
    if (isMissingExecutable(error))
      throw new Error(`ffprobe is missing. ${installHint}`, { cause: error });
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not probe ${filename}: ${message}`, {
      cause: error,
    });
  }
}
