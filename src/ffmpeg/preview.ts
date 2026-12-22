import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { PreviewRequest } from "../media/editing.js";
import type { MediaExecutionOptions } from "../media/media-engine.js";
import { MediaEditError } from "../media/editing.js";
import { ffmpegTime, inspectEditMedia } from "./edit-probe.js";
import { runFfmpeg } from "./runner.js";

// The caller owns the private staging directory and removes intermediates after publication.
export async function renderPreview(
  { clips, output }: PreviewRequest,
  options?: MediaExecutionOptions,
): Promise<number> {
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
    const boundary = Math.round((elapsedUs * 30) / 1e6);
    const seconds = (boundary - frames) / 30;
    frames = boundary;
    const name = `clip-${i}.mov`;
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
        "fps=30,scale=960:540:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=960:540:(ow-iw)/2:(oh-ih)/2,setsar=1,tpad=stop_mode=clone:stop_duration=1",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-pix_fmt",
        "yuv420p",
        "-bf",
        "0",
        "-af",
        "aresample=48000:first_pts=0,apad",
        "-ar",
        "48000",
        "-ac",
        "2",
        "-c:a",
        "pcm_s16le",
        join(directory, name),
      ],
      options,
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
      "copy",
      "-c:a",
      "aac",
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
    Math.abs(result.durationSeconds - elapsedUs / 1e6) > 0.1 ||
    Math.abs(Number(result.video.duration) - frames / 30) > 0.05
  )
    throw new MediaEditError(
      "Preview duration differs from the selected plan.",
    );
  return result.durationSeconds;
}
