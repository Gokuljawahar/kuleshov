import { proxyPath, renderArtifact, type Stage } from "./stage.js";

export const keyframes: Stage = {
  name: "keyframes",
  migration: `CREATE TABLE keyframes(shot INTEGER PRIMARY KEY REFERENCES shots,
    artifact INTEGER NOT NULL UNIQUE REFERENCES artifacts, time_us INTEGER NOT NULL);`,
  async run(context) {
    const insert = context.db.prepare(
      "INSERT INTO keyframes(shot,artifact,time_us) VALUES (?,?,?)",
    );
    const shots = context.db.prepare(
      "SELECT id,start_us,end_us FROM shots WHERE asset_version=? ORDER BY start_us",
    );
    for (const shot of shots.all(context.version)) {
      const start = Number(shot.start_us);
      const midpoint = Math.floor((start + Number(shot.end_us)) / 2);
      // Seek near the midpoint and keep the last frame displayed at or before it.
      // Include the shot start for short shots and the preceding keyframe for sparse VFR.
      const seek = Math.max(start, midpoint - 1e6);
      const artifact = await renderArtifact(
        context,
        "keyframe",
        `.kuleshov/cache/keyframes/${shot.id}.jpg`,
        [
          "-ss",
          (seek / 1e6).toFixed(6),
          "-noaccurate_seek",
          "-i",
          proxyPath(context),
          "-map",
          "0:v:0",
          "-vf",
          `trim=end=${((midpoint - seek + 1) / 1e6).toFixed(6)},reverse`,
          "-frames:v",
          "1",
          "-q:v",
          "2",
          "-update",
          "1",
        ],
      );
      insert.run(shot.id!, artifact, midpoint);
    }
  },
};
