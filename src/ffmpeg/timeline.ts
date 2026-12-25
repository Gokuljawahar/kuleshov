import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { looks } from "../media/looks.js";
import { clipFilters } from "./finishing.js";
import type { PreviewRequest, FinalRequest } from "../media/editing.js";
import type { MediaExecutionOptions } from "../media/media-engine.js";
import { MediaEditError } from "../media/editing.js";
import { ffmpegTime, inspectEditMedia } from "./edit-probe.js";
import { runFfmpeg } from "./runner.js";

// The caller owns the private staging directory and removes intermediates after publication.
export async function renderTimeline(
  request: PreviewRequest | FinalRequest,
  options?: MediaExecutionOptions,
): Promise<number> {
  const { clips, output } = request;
  const final = "height" in request ? request : undefined;
  const fps = final ? 24 : 30,
    height = final?.height ?? 540,
    width = (height * 16) / 9;
  const directory = dirname(output),
    list: string[] = [];
  const audioTracks = new Map<string, boolean>();
  let elapsedUs = 0,
    frames = 0;
  for (const [i, clip] of clips.entries()) {
    let audio = audioTracks.get(clip.path);
    if (audio === undefined) {
      audio = Boolean((await inspectEditMedia(clip.path, options)).audio);
      audioTracks.set(clip.path, audio);
    }
    elapsedUs += clip.outUs - clip.inUs;
    const boundary = Math.round((elapsedUs * fps) / 1e6);
    const seconds = (boundary - frames) / fps;
    frames = boundary;
    const name = `clip-${i}.mov`;
    const filters = await clipFilters(clip.finishing, directory, i);
    // Seek early and decode through the in point so it need not be a keyframe.
    const start = clip.inUs / 1e6,
      seek = Math.max(0, start - 1);
    await runFfmpeg(
      [
        "-nostdin",
        "-v",
        "error",
        "-n",
        "-ss",
        ffmpegTime(seek),
        "-i",
        clip.path,
        ...(!audio ? ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"] : []),
        "-ss",
        ffmpegTime(start - seek),
        "-t",
        ffmpegTime(seconds),
        "-map",
        "0:v:0",
        "-map",
        audio ? "0:a:0" : "1:a:0",
        "-vf",
        [
          `fps=${fps},scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1`,
          ...filters.video,
          "tpad=stop_mode=clone:stop_duration=1",
        ].join(","),
        "-c:v",
        "libx264",
        "-preset",
        final ? "ultrafast" : "veryfast",
        ...(final ? ["-qp", "0"] : []),
        "-pix_fmt",
        "yuv420p",
        "-bf",
        "0",
        "-af",
        ["aresample=48000:first_pts=0", ...filters.audio, "apad"].join(","),
        "-ar",
        "48000",
        "-ac",
        "2",
        "-c:a",
        "pcm_s16le",
        join(directory, name),
      ],
      { ...options, cwd: directory },
    );
    list.push(`file '${name}'\nduration ${ffmpegTime(seconds)}\n`);
  }
  const manifest = join(directory, "clips.ffconcat");
  await writeFile(manifest, list.join(""), { flag: "wx" });
  await runFfmpeg(
    [
      "-nostdin",
      "-v",
      "error",
      "-n",
      "-f",
      "concat",
      "-safe",
      "1",
      "-i",
      manifest,
      "-map",
      "0:v:0",
      "-map",
      "0:a:0",
      "-c:v",
      ...(final
        ? [
            "libx264",
            "-crf",
            "18",
            "-preset",
            "medium",
            "-pix_fmt",
            "yuv420p",
            ...(looks[final.look] ? ["-vf", looks[final.look]] : []),
          ]
        : ["copy"]),
      "-c:a",
      "aac",
      ...(final ? ["-b:a", "192k"] : []),
      "-ar",
      "48000",
      "-ac",
      "2",
      "-movflags",
      "+faststart",
      output,
    ],
    options,
  );
  const result = await inspectEditMedia(output, options);
  if (
    Math.abs(result.durationSeconds - elapsedUs / 1e6) >
      (final ? 1 / fps : 0.1) ||
    Math.abs(Number(result.video.duration) - frames / fps) > 0.05
  )
    throw new MediaEditError("Render duration differs from the selected plan.");
  if (
    final &&
    (result.video.width !== width ||
      result.video.height !== height ||
      result.video.codec_name !== "h264" ||
      result.video.avg_frame_rate !== "24/1" ||
      result.audio?.codec_name !== "aac" ||
      result.audio.channels !== 2 ||
      result.audio.sample_rate !== "48000")
  )
    throw new MediaEditError("Master stream verification failed.");
  return result.durationSeconds;
}
