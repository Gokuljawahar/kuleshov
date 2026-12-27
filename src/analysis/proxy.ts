import { extname } from "node:path";
import { inspectEditMedia } from "../ffmpeg/edit-probe.js";
import { sample } from "../project/assets.js";
import { renderArtifact, type Stage } from "./stage.js";

async function canRemuxSource(source: string): Promise<boolean> {
  if (extname(source).toLowerCase() !== ".mp4") return false;
  const { video, audio, startTime } = await inspectEditMedia(source);
  return (
    startTime === 0 &&
    Number(video.start_time) === 0 &&
    video.width <= 960 &&
    video.height <= 540 &&
    video.codec_name === "h264" &&
    video.pix_fmt === "yuv420p" &&
    (!audio || (audio.codec_name === "aac" && Number(audio.start_time) === 0))
  );
}

export const proxy: Stage = {
  name: "proxy",
  migration: `CREATE TABLE artifacts(id INTEGER PRIMARY KEY, job INTEGER NOT NULL REFERENCES jobs,
    kind TEXT NOT NULL, path TEXT NOT NULL UNIQUE, checksum TEXT NOT NULL);`,
  async run(context) {
    if ((await sample(context.source)).fingerprint !== context.fingerprint)
      throw new Error(
        "Source contents differ from the indexed version. Run init.",
      );
    const remux = context.momentPass && (await canRemuxSource(context.source));
    await renderArtifact(
      context,
      "proxy",
      `.kuleshov/cache/proxies/${context.version}.mp4`,
      [
        ...(context.onProgress ? ["-progress", "pipe:2"] : []),
        "-copyts",
        "-start_at_zero",
        "-i",
        context.source,
        "-map",
        "0:v:0",
        "-map",
        "0:a:0?",
        ...(remux
          ? ["-c", "copy"]
          : [
              "-vf",
              "scale=-2:540",
              "-fps_mode",
              "vfr",
              "-pix_fmt",
              "yuv420p",
              "-c:v",
              "libx264",
              "-preset",
              "veryfast",
              "-crf",
              "23",
              "-c:a",
              "aac",
            ]),
      ],
      {
        durationSeconds: context.durationUs / 1e6,
        onProgress: ({ percent }) => context.onProgress?.(percent),
      },
    );
  },
};
