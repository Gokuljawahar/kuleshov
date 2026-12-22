import { sample } from "../project/assets.js";
import { renderArtifact, type Stage } from "./stage.js";

export const proxy: Stage = {
  name: "proxy",
  migration: `CREATE TABLE artifacts(id INTEGER PRIMARY KEY, job INTEGER NOT NULL REFERENCES jobs,
    kind TEXT NOT NULL, path TEXT NOT NULL UNIQUE, checksum TEXT NOT NULL);`,
  async run(context) {
    if ((await sample(context.source)).fingerprint !== context.fingerprint)
      throw new Error(
        "Source contents differ from the indexed version. Run init.",
      );
    await renderArtifact(
      context,
      "proxy",
      `.kuleshov/cache/proxies/${context.version}.mp4`,
      [
        "-copyts",
        "-start_at_zero",
        "-i",
        context.source,
        "-map",
        "0:v:0",
        "-map",
        "0:a:0?",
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
      ],
    );
  },
};
