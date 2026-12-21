import {
  MediaEditError,
  type EditResult,
  type TrimRequest,
} from "../media/editing.js";
import type { MediaExecutionOptions } from "../media/media-engine.js";
import {
  ffmpegTime,
  hasKeyframeBoundaries,
  inspectEditMedia,
} from "./edit-probe.js";
import { canCopyToOutput, encodingArgs } from "./encoding.js";
import { runExecutable } from "./process.js";

export async function trimVideo(
  request: TrimRequest,
  options?: MediaExecutionOptions,
): Promise<EditResult> {
  const { input, output, startSeconds, endSeconds } = request;
  if (
    !Number.isFinite(startSeconds) ||
    !Number.isFinite(endSeconds) ||
    startSeconds < 0 ||
    endSeconds <= startSeconds
  ) {
    throw new MediaEditError(
      "Trim end must be after start, and both times must be non-negative.",
    );
  }
  const info = await inspectEditMedia(input, options);
  if (endSeconds > info.durationSeconds) {
    throw new MediaEditError(
      `Trim end ${endSeconds}s exceeds input duration ${info.durationSeconds}s: ${input}`,
    );
  }

  const duration = endSeconds - startSeconds;
  const wholeClip = startSeconds === 0 && endSeconds === info.durationSeconds;
  let copy = false;
  if (canCopyToOutput(info, output)) {
    // Partial stream copy is safe only for zero-based video without B-frames or
    // audio packet alignment concerns, with both boundaries on keyframes or EOF.
    copy =
      wholeClip ||
      (!info.audio &&
        info.startTime === 0 &&
        info.video.start_time !== undefined &&
        Number(info.video.start_time) === 0 &&
        info.video.has_b_frames === 0 &&
        (await hasKeyframeBoundaries(
          input,
          [
            startSeconds,
            ...(endSeconds === info.durationSeconds ? [] : [endSeconds]),
          ],
          options,
        )));
  }

  const args = [
    "-hide_banner",
    "-n",
    "-ss",
    ffmpegTime(startSeconds),
    "-i",
    input,
    ...(!wholeClip ? ["-t", ffmpegTime(duration)] : []),
    "-map",
    "0:v:0",
    "-map",
    "0:a:0?",
    ...(copy
      ? ["-c", "copy"]
      : [
          "-vf",
          `trim=end=${ffmpegTime(duration)},setpts=PTS-STARTPTS,pad=ceil(iw/2)*2:ceil(ih/2)*2`,
          ...encodingArgs(output),
        ]),
    output,
  ];
  await runExecutable("ffmpeg", args, {
    ...options,
    durationSeconds: duration,
  });
  await inspectEditMedia(output, options);
  return copy
    ? {
        mode: "copy",
        reason: wholeClip
          ? "The full clip can be remuxed without encoding."
          : "The cut boundaries are keyframe-aligned and safe for stream copy.",
      }
    : {
        mode: "reencode",
        reason:
          "The cut boundaries, stream timing, or output container require re-encoding for an accurate trim.",
      };
}
