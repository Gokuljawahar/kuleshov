import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { looks } from "../media/looks.js";
import { clipFilters } from "./finishing.js";
import type { PreviewRequest, FinalRequest } from "../media/editing.js";
import type { MediaExecutionOptions } from "../media/media-engine.js";
import { MediaEditError } from "../media/editing.js";
import {
  ffmpegTime,
  inspectEditMedia,
  type EditMediaInfo,
} from "./edit-probe.js";
import { rec709Filter, rec709Output } from "./color.js";
import {
  restoreSegment,
  saveSegment,
  segmentKey,
  sourceStamp,
} from "./render-checkpoints.js";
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
  const canvas = `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
  const progressArgs = options?.onProgress ? ["-progress", "pipe:2"] : [];
  const report = (
    stage: string,
    completed: number,
    stagePercent?: number,
  ): void => {
    options?.onProgress?.({
      timeSeconds: 0,
      percent:
        ((completed + (stagePercent ?? 0) / 100) / (clips.length + 2)) * 100,
      stage,
      stagePercent,
    });
  };
  const media = new Map<string, EditMediaInfo>();
  async function sourceInfo(path: string): Promise<EditMediaInfo> {
    const cached = media.get(path);
    if (cached) return cached;
    const info = await inspectEditMedia(path, options);
    media.set(path, info);
    return info;
  }
  const checkpoint = options?.renderCheckpointDirectory;
  const encoder = checkpoint
    ? await runFfmpeg(["-version"], { signal: options?.signal })
    : undefined;
  const hasGaps = clips.some((clip) => "gapUs" in clip);
  const grade = final ? looks[final.look] : "";
  // FFmpeg filters and re-encoding can drop color metadata carried by the input.
  const outputColor =
    "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709";
  const look = grade ? `${grade},${outputColor}` : "";
  let elapsedUs = 0,
    frames = 0;
  for (const [i, clip] of clips.entries()) {
    const stage = `Preparing segment ${i + 1}/${clips.length}`;
    report(stage, i);
    const isGap = "gapUs" in clip;
    const info = isGap ? undefined : await sourceInfo(clip.path);
    const audio = !isGap && !clip.muteSourceAudio && !!info?.audio;
    const color = isGap
      ? []
      : rec709Filter(info!.video, clip.finishing?.inputColor);
    elapsedUs += isGap ? clip.gapUs : clip.outUs - clip.inUs;
    const boundary = Math.round((elapsedUs * fps) / 1e6);
    const seconds = (boundary - frames) / fps;
    frames = boundary;
    if (seconds === 0) continue;
    const name = `clip-${i}.mov`;
    const stagePath = join(directory, name);
    const cache =
      checkpoint && (isGap || !clip.finishing?.title) ? checkpoint : undefined;
    const stamp = cache && !isGap ? await sourceStamp(clip.path) : undefined;
    const key = cache
      ? segmentKey([
          1,
          encoder,
          stamp,
          clip,
          seconds,
          fps,
          canvas,
          audio,
          color,
          final !== undefined,
          hasGaps,
          look,
        ])
      : undefined;
    if (cache && key && (await restoreSegment(cache, key, stagePath))) {
      if (!isGap && stamp !== (await sourceStamp(clip.path)))
        throw new MediaEditError("Source changed while restoring a segment.");
      report(`Reused segment ${i + 1}/${clips.length}`, i, 100);
      list.push(`file '${name}'\nduration ${ffmpegTime(seconds)}\n`);
      continue;
    }
    const filters = await clipFilters(
      isGap ? undefined : clip.finishing,
      directory,
      i,
    );
    // Seek early and decode through the in point so it need not be a keyframe.
    const start = isGap ? 0 : clip.inUs / 1e6,
      seek = Math.max(0, start - 1);
    await runFfmpeg(
      [
        "-nostdin",
        "-v",
        "error",
        "-n",
        ...progressArgs,
        ...(isGap
          ? ["-f", "lavfi", "-i", `color=black:s=${width}x${height}:r=${fps}`]
          : ["-ss", ffmpegTime(seek), "-i", clip.path]),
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
          `fps=${fps},${canvas}`,
          ...color,
          ...filters.video,
          ...(!isGap && hasGaps && look ? [look] : []),
          "tpad=stop_mode=clone:stop_duration=1",
        ].join(","),
        "-c:v",
        "libx264",
        "-preset",
        final ? "ultrafast" : "veryfast",
        ...(final ? ["-qp", "0"] : []),
        "-pix_fmt",
        "yuv420p",
        ...rec709Output,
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
        stagePath,
      ],
      {
        ...options,
        cwd: directory,
        durationSeconds: seconds,
        onProgress: ({ percent }) => report(stage, i, percent),
      },
    );
    if (cache && key) {
      if (!isGap && stamp !== (await sourceStamp(clip.path)))
        throw new MediaEditError("Source changed while rendering a segment.");
      await saveSegment(cache, key, stagePath);
    }
    list.push(`file '${name}'\nduration ${ffmpegTime(seconds)}\n`);
  }
  const manifest = join(directory, "clips.ffconcat");
  await writeFile(manifest, list.join(""), { flag: "wx" });
  const audio = request.audio ?? [];
  for (const path of new Set(audio.map((clip) => clip.path))) {
    const hasAudio = Boolean((await sourceInfo(path)).audio);
    if (!hasAudio)
      throw new MediaEditError(
        `Independent audio source has no audio stream: ${path}`,
      );
  }
  const audioInputs = audio.flatMap((clip) => [
    "-ss",
    ffmpegTime(clip.inUs / 1e6),
    "-t",
    ffmpegTime((clip.outUs - clip.inUs) / 1e6),
    "-i",
    clip.path,
  ]);
  const mixFilters = audio.map((clip, index) => {
    const filters = [
      "aresample=48000",
      "aformat=channel_layouts=stereo",
      "asetpts=PTS-STARTPTS",
      `volume=${clip.gainDb ?? 0}dB`,
    ];
    if (clip.fadeInUs)
      filters.push(`afade=t=in:d=${ffmpegTime(clip.fadeInUs / 1e6)}`);
    if (clip.fadeOutUs)
      filters.push(
        `afade=t=out:st=${ffmpegTime((clip.outUs - clip.inUs - clip.fadeOutUs) / 1e6)}:d=${ffmpegTime(clip.fadeOutUs / 1e6)}`,
      );
    filters.push(`adelay=${Math.round((clip.startUs * 48_000) / 1e6)}S:all=1`);
    return `[${index + 1}:a:0]${filters.join(",")}[a${index}]`;
  });
  const mix = [
    ...mixFilters,
    `[0:a:0]${audio.map((_, index) => `[a${index}]`).join("")}amix=inputs=${audio.length + 1}:duration=first:normalize=0,atrim=duration=${ffmpegTime(frames / fps)}[mix]`,
  ].join(";");
  const cutawayInputs: string[] = [];
  const pictureFilters: string[] = [];
  let picture = "0:v:0";
  let nextInput = audio.length + 1;
  for (const [index, clip] of (request.cutaways ?? []).entries()) {
    const first = Math.round((clip.startUs * fps) / 1e6);
    const end = Math.round(
      ((clip.startUs + clip.outUs - clip.inUs) * fps) / 1e6,
    );
    if (first === end) continue;
    const input = nextInput++;
    cutawayInputs.push(
      "-ss",
      ffmpegTime(clip.inUs / 1e6),
      "-t",
      ffmpegTime((clip.outUs - clip.inUs) / 1e6),
      "-i",
      clip.path,
    );
    const finishing = await clipFilters(
      clip.finishing,
      directory,
      clips.length + index,
    );
    const color = rec709Filter(
      (await sourceInfo(clip.path)).video,
      clip.finishing?.inputColor,
    );
    const filters = [`fps=${fps}`, canvas, ...color, ...finishing.video];
    if (hasGaps && look)
      filters.push(look.replace(/\[(\w+)\]/g, "[cutaway" + index + "$1]"));
    filters.push(
      "tpad=stop_mode=clone:stop_duration=1",
      `trim=end_frame=${end - first}`,
    );
    if (clip.fadeIn)
      filters.push("format=yuva420p", `fade=t=in:s=0:n=${end - first}:alpha=1`);
    filters.push(`setpts=PTS-STARTPTS+${first}/(${fps}*TB)`);
    pictureFilters.push(
      `[${input}:v:0]${filters.join(",")}[cutaway${index}]`,
      `[${picture}][cutaway${index}]overlay=eof_action=pass:repeatlast=0:enable='gte(n,${first})*lt(n,${end})'[picture${index}]`,
    );
    picture = `picture${index}`;
  }
  const finalFilters = !hasGaps && look ? look : outputColor;
  if (pictureFilters.length) {
    pictureFilters.push(`[${picture}]${finalFilters}[outputVideo]`);
    picture = "outputVideo";
  }
  const graph = [...pictureFilters, ...(audio.length ? [mix] : [])].join(";");
  const encoding = final ? "Encoding master" : "Assembling preview";
  report(encoding, clips.length);
  await runFfmpeg(
    [
      "-nostdin",
      "-v",
      "error",
      "-n",
      ...progressArgs,
      "-f",
      "concat",
      "-safe",
      "1",
      "-i",
      manifest,
      ...audioInputs,
      ...cutawayInputs,
      ...(graph ? ["-filter_complex", graph] : []),
      "-map",
      pictureFilters.length ? `[${picture}]` : picture,
      "-map",
      audio.length ? "[mix]" : "0:a:0",
      "-c:v",
      ...(final || pictureFilters.length
        ? [
            "libx264",
            "-crf",
            "18",
            "-preset",
            "medium",
            "-pix_fmt",
            "yuv420p",
            ...(pictureFilters.length ? [] : ["-vf", finalFilters]),
          ]
        : ["copy"]),
      ...rec709Output,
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
    {
      ...options,
      cwd: directory,
      durationSeconds: frames / fps,
      onProgress: ({ percent }) => report(encoding, clips.length, percent),
    },
  );
  report(encoding, clips.length, 100);
  report("Verifying output", clips.length + 1);
  const result = await inspectEditMedia(output, options);
  if (
    result.video.color_primaries !== "bt709" ||
    result.video.color_transfer !== "bt709" ||
    result.video.color_space !== "bt709" ||
    result.video.color_range !== "tv"
  )
    throw new MediaEditError(
      "Render color tags differ from the Rec.709 SDR output profile.",
    );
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
  report("Render verified", clips.length + 2);
  return result.durationSeconds;
}
