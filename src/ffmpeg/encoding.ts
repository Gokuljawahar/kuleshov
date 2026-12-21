import { extname } from "node:path";
import type { EditMediaInfo } from "./edit-probe.js";

export function encodingArgs(output: string): string[] {
  const extension = extname(output).toLowerCase();
  if (extension === ".webm") {
    return [
      "-c:v",
      "libvpx-vp9",
      "-crf",
      "30",
      "-b:v",
      "0",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "libopus",
      "-b:a",
      "128k",
    ];
  }
  if (extension === ".avi") {
    return [
      "-c:v",
      "mpeg4",
      "-q:v",
      "3",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "libmp3lame",
      "-q:a",
      "2",
    ];
  }
  return [
    "-c:v",
    "libx264",
    "-preset",
    "fast",
    "-crf",
    "20",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
  ];
}

export function canCopyToOutput(info: EditMediaInfo, output: string): boolean {
  const extension = extname(output).toLowerCase();
  const video = info.video.codec_name;
  const audio = info.audio?.codec_name;
  if (extension === ".mkv") {
    return (
      [
        "h264",
        "hevc",
        "mpeg4",
        "mpeg1video",
        "mpeg2video",
        "av1",
        "vp8",
        "vp9",
        "mjpeg",
        "prores",
        "ffv1",
        "theora",
        "vc1",
        "wmv3",
      ].includes(video) &&
      (!info.audio ||
        [
          "aac",
          "mp3",
          "mp2",
          "opus",
          "vorbis",
          "flac",
          "alac",
          "ac3",
          "eac3",
          "dts",
          "pcm_s16le",
          "pcm_s24le",
          "pcm_s32le",
          "pcm_f32le",
          "pcm_f64le",
        ].includes(audio ?? ""))
    );
  }
  if (extension === ".webm") {
    return (
      ["vp8", "vp9", "av1"].includes(video) &&
      (!info.audio || ["opus", "vorbis"].includes(audio ?? ""))
    );
  }
  if (extension === ".mov") {
    return (
      ["h264", "hevc", "mpeg4", "mjpeg", "prores"].includes(video) &&
      (!info.audio ||
        [
          "aac",
          "mp3",
          "alac",
          "ac3",
          "eac3",
          "pcm_s16le",
          "pcm_s24le",
          "pcm_s32le",
        ].includes(audio ?? ""))
    );
  }
  if ([".mp4", ".m4v"].includes(extension)) {
    return (
      ["h264", "hevc", "mpeg4", "av1", "mjpeg", "vp9"].includes(video) &&
      (!info.audio ||
        ["aac", "mp3", "alac", "ac3", "eac3"].includes(audio ?? ""))
    );
  }
  if (extension === ".avi") {
    return (
      ["mpeg4", "mjpeg"].includes(video) &&
      (!info.audio || ["mp3", "pcm_s16le"].includes(audio ?? ""))
    );
  }
  return false;
}
