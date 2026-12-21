import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  MediaEditError,
  type ConcatRequest,
  type EditResult,
} from "../media/editing.js";
import type { MediaExecutionOptions } from "../media/media-engine.js";
import {
  ffmpegTime,
  inspectEditMedia,
  type EditMediaInfo,
} from "./edit-probe.js";
import { canCopyToOutput, encodingArgs } from "./encoding.js";
import { runExecutable } from "./process.js";

function copySignature(info: EditMediaInfo): string {
  return JSON.stringify(info.streams, (key, value: unknown) =>
    key === "duration" ? undefined : value,
  );
}

function canConcatCopy(infos: EditMediaInfo[], output: string): boolean {
  const first = infos[0];
  if (!first) return false;
  const signature = copySignature(first);
  return infos.every(
    (info) =>
      info.startTime === 0 &&
      info.streams.length === (info.audio ? 2 : 1) &&
      canCopyToOutput(info, output) &&
      copySignature(info) === signature,
  );
}

function concatPath(path: string): string {
  const filename =
    process.platform === "win32" ? path.replaceAll("\\", "/") : path;
  return `file '${filename.replaceAll("'", "'\\''")}'\n`;
}

async function copyConcat(
  request: ConcatRequest,
  durationSeconds: number,
  options?: MediaExecutionOptions,
): Promise<void> {
  const listFile = join(dirname(request.output), `concat-${randomUUID()}.txt`);
  try {
    await writeFile(listFile, request.inputs.map(concatPath).join(""), {
      flag: "wx",
    });
    await runExecutable(
      "ffmpeg",
      [
        "-hide_banner",
        "-n",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        listFile,
        "-map",
        "0:v:0",
        "-map",
        "0:a:0?",
        "-c",
        "copy",
        request.output,
      ],
      { ...options, durationSeconds },
    );
  } finally {
    await rm(listFile, { force: true });
  }
}

function frameRate(
  info: EditMediaInfo,
): { rate: string; value: number } | undefined {
  for (const rate of [info.video.avg_frame_rate, info.video.r_frame_rate]) {
    if (!rate || !/^\d+\/\d+$/.test(rate)) continue;
    const [numerator, denominator] = rate.split("/").map(Number);
    if (numerator && denominator && Number.isFinite(numerator / denominator))
      return { rate, value: numerator / denominator };
  }
  return undefined;
}

function highestFrameRate(infos: EditMediaInfo[]): string {
  let highest: ReturnType<typeof frameRate>;
  for (const info of infos) {
    const candidate = frameRate(info);
    if (candidate && (!highest || candidate.value > highest.value))
      highest = candidate;
  }
  return highest?.rate ?? "30";
}

function largestResolution(infos: EditMediaInfo[]): {
  width: number;
  height: number;
} {
  const { video } = infos.reduce((best, current) => {
    const a = best.video;
    const b = current.video;
    const difference = b.width * b.height - a.width * a.height;
    return difference > 0 || (difference === 0 && b.width > a.width)
      ? current
      : best;
  });
  return {
    width: Math.ceil(video.width / 2) * 2,
    height: Math.ceil(video.height / 2) * 2,
  };
}

async function normalizeConcat(
  request: ConcatRequest,
  infos: EditMediaInfo[],
  durationSeconds: number,
  options?: MediaExecutionOptions,
): Promise<void> {
  const { width, height } = request.resolution ?? largestResolution(infos);
  const fps = request.fps ?? highestFrameRate(infos);
  const hasAudio = infos.some((info) => Boolean(info.audio));
  const filters: string[] = [];
  const streams: string[] = [];
  for (const [index, info] of infos.entries()) {
    filters.push(
      `[${index}:v:0]setpts=PTS-STARTPTS,scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps},format=yuv420p[v${index}]`,
    );
    streams.push(`[v${index}]`);
    if (hasAudio) {
      const duration = ffmpegTime(info.durationSeconds);
      const audio = info.audio
        ? `[${index}:a:0]aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,apad`
        : "anullsrc=r=48000:cl=stereo";
      filters.push(
        `${audio},atrim=duration=${duration},asetpts=PTS-STARTPTS[a${index}]`,
      );
      streams.push(`[a${index}]`);
    }
  }
  filters.push(
    `${streams.join("")}concat=n=${infos.length}:v=1:a=${hasAudio ? 1 : 0}[v]${hasAudio ? "[a]" : ""}`,
  );
  await runExecutable(
    "ffmpeg",
    [
      "-hide_banner",
      "-n",
      ...request.inputs.flatMap((input) => ["-i", input]),
      "-filter_complex",
      filters.join(";"),
      "-map",
      "[v]",
      ...(hasAudio ? ["-map", "[a]"] : []),
      ...encodingArgs(request.output),
      request.output,
    ],
    { ...options, durationSeconds },
  );
}

export async function concatVideos(
  request: ConcatRequest,
  options?: MediaExecutionOptions,
): Promise<EditResult> {
  if (request.inputs.length < 2)
    throw new MediaEditError("Concat requires at least two video inputs.");
  const infos: EditMediaInfo[] = [];
  for (const input of request.inputs) {
    infos.push(await inspectEditMedia(input, options));
  }
  const duration = infos.reduce((sum, info) => sum + info.durationSeconds, 0);
  const copy =
    !request.resolution &&
    !request.fps &&
    request.inputs.every((filename) => !/[\r\n]/.test(filename)) &&
    canConcatCopy(infos, request.output);
  if (copy) await copyConcat(request, duration, options);
  else await normalizeConcat(request, infos, duration, options);
  await inspectEditMedia(request.output, options);
  return copy
    ? {
        mode: "copy",
        reason:
          "The clips have matching stream properties and a compatible output container.",
      }
    : {
        mode: "normalize",
        reason:
          "The input streams were normalized to matching video dimensions, frame rate, and audio format before concatenation.",
      };
}
