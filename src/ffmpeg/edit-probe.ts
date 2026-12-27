import { z } from "zod";
import { sourceColorTags } from "../media/color.js";
import { MediaEditError } from "../media/editing.js";
import type { MediaExecutionOptions } from "../media/media-engine.js";
import { installHint, isMissingExecutable, runExecutable } from "./process.js";

const streamSchema = z.object({
  ...sourceColorTags.shape,
  codec_type: z.string(),
  codec_name: z.string().optional(),
  codec_tag_string: z.string().optional(),
  profile: z.string().optional(),
  level: z.number().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  pix_fmt: z.string().optional(),
  sample_aspect_ratio: z.string().optional(),
  r_frame_rate: z.string().optional(),
  avg_frame_rate: z.string().optional(),
  time_base: z.string().optional(),
  has_b_frames: z.number().int().nonnegative().optional(),
  sample_fmt: z.string().optional(),
  sample_rate: z.string().optional(),
  channels: z.number().int().positive().optional(),
  channel_layout: z.string().optional(),
  extradata_hash: z.string().optional(),
  start_time: z.string().optional(),
  duration: z.string().optional(),
});

const metadataSchema = z.object({
  streams: z.array(streamSchema),
  format: z.object({
    duration: z.string().optional(),
    start_time: z.string().optional(),
  }),
});

type Stream = z.infer<typeof streamSchema>;
type VideoStream = Stream & {
  width: number;
  height: number;
  codec_name: string;
};

export interface EditMediaInfo {
  durationSeconds: number;
  startTime: number | undefined;
  video: VideoStream;
  audio?: Stream;
  streams: Stream[];
}

function finiteNumber(value: string | undefined): number | undefined {
  if (!value || value.trim() === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

export async function inspectEditMedia(
  filename: string,
  options?: MediaExecutionOptions,
): Promise<EditMediaInfo> {
  let output: string;
  try {
    output = await runExecutable(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_streams",
        "-show_format",
        "-show_data_hash",
        "sha256",
        "-of",
        "json",
        "-i",
        filename,
      ],
      options,
    );
  } catch (error) {
    if (isMissingExecutable(error)) {
      throw new MediaEditError(`ffprobe is missing. ${installHint}`, {
        cause: error,
      });
    }
    throw error;
  }
  let data: z.infer<typeof metadataSchema>;
  try {
    data = metadataSchema.parse(JSON.parse(output) as unknown);
  } catch (error) {
    throw new MediaEditError(`Invalid ffprobe metadata for ${filename}.`, {
      cause: error,
    });
  }
  const video = data.streams.find((stream) => stream.codec_type === "video");
  if (!video?.width || !video.height || !video.codec_name) {
    throw new MediaEditError(`No usable video stream found in ${filename}.`);
  }
  const durationSeconds =
    finiteNumber(data.format.duration) ?? finiteNumber(video.duration);
  if (durationSeconds === undefined || durationSeconds <= 0) {
    throw new MediaEditError(
      `Could not determine the video duration of ${filename}.`,
    );
  }
  return {
    durationSeconds,
    startTime: finiteNumber(data.format.start_time),
    video: {
      ...video,
      width: video.width,
      height: video.height,
      codec_name: video.codec_name,
    },
    audio: data.streams.find((stream) => stream.codec_type === "audio"),
    streams: data.streams,
  };
}

const packetSchema = z.object({
  packets: z
    .array(z.object({ pts_time: z.string().optional(), flags: z.string() }))
    .default([]),
});

export function ffmpegTime(seconds: number): string {
  return seconds.toFixed(6);
}

export async function hasKeyframeBoundaries(
  filename: string,
  boundaries: number[],
  options?: MediaExecutionOptions,
): Promise<boolean> {
  const intervals = boundaries
    .map(
      (time) =>
        `${ffmpegTime(Math.max(0, time - 0.1))}%${ffmpegTime(time + 0.1)}`,
    )
    .join(",");
  const output = await runExecutable(
    "ffprobe",
    [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-read_intervals",
      intervals,
      "-show_packets",
      "-show_entries",
      "packet=pts_time,flags",
      "-of",
      "json",
      "-i",
      filename,
    ],
    options,
  );
  const packets = packetSchema.parse(JSON.parse(output) as unknown).packets;
  const times = packets
    .filter((packet) => packet.flags.includes("K"))
    .map((packet) => finiteNumber(packet.pts_time));
  return boundaries.every((boundary) =>
    times.some(
      (time) => time !== undefined && Math.abs(time - boundary) <= 0.000001,
    ),
  );
}
