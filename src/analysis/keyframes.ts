import { statSync } from "node:fs";
import { dirname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { renderArtifact, type Stage } from "./stage.js";

export function existingKeyframes(
  db: DatabaseSync,
  root: string,
  shot: number,
): string[] {
  return db
    .prepare(
      "SELECT a.path FROM keyframes k JOIN artifacts a ON a.id=k.artifact WHERE k.shot=? ORDER BY k.time_us",
    )
    .all(shot)
    .map((row) => String(row.path))
    .filter((path) =>
      statSync(join(root, path), { throwIfNoEntry: false })?.isFile(),
    );
}

export async function ensureKeyframe(
  db: DatabaseSync,
  directory: string,
  version: number,
  shot: number,
  start: number,
  end: number,
): Promise<string[]> {
  const paths = existingKeyframes(db, dirname(directory), shot);
  if (paths.length) return paths;
  const proxy = db
    .prepare(
      `SELECT a.path,j.id AS job FROM jobs p JOIN artifacts a ON a.job=p.id AND a.kind='proxy'
 JOIN jobs j ON p.asset_version=j.asset_version AND j.stage='keyframes'
 WHERE p.asset_version=? AND p.stage='proxy' AND p.status='done'`,
    )
    .get(version);
  if (!proxy)
    throw new Error(
      "Missing proxy artifact for shot " + shot + ". Run kuleshov index.",
    );
  const relative = `.kuleshov/cache/keyframes/${shot}.jpg`;
  const previous = db
    .prepare("SELECT artifact FROM keyframes WHERE shot=?")
    .get(shot);
  db.prepare("DELETE FROM keyframes WHERE shot=?").run(shot);
  // A deleted mapping can leave the cached artifact behind.
  db.prepare(
    "DELETE FROM artifacts WHERE job=? AND kind='keyframe' AND (id=? OR path=?)",
  ).run(proxy.job!, previous?.artifact ?? null, relative);
  const midpoint = Math.floor((start + end) / 2);
  // Include the preceding keyframe for sparse VFR, then select the last frame at or before the midpoint.
  const seek = Math.max(start, midpoint - 1e6);
  const artifact = await renderArtifact(
    { db, directory, job: Number(proxy.job) },
    "keyframe",
    relative,
    [
      "-ss",
      (seek / 1e6).toFixed(6),
      "-noaccurate_seek",
      "-i",
      join(dirname(directory), String(proxy.path)),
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
  db.prepare("INSERT INTO keyframes(shot,artifact,time_us) VALUES(?,?,?)").run(
    shot,
    artifact,
    midpoint,
  );
  return [relative];
}

export const keyframes: Stage = {
  name: "keyframes",
  migration: `CREATE TABLE keyframes(shot INTEGER PRIMARY KEY REFERENCES shots,
    artifact INTEGER NOT NULL UNIQUE REFERENCES artifacts, time_us INTEGER NOT NULL);`,
  async run({ db, directory, version, onProgress }) {
    const rows = db
      .prepare(
        "SELECT id,start_us,end_us FROM shots WHERE asset_version=? ORDER BY start_us",
      )
      .all(version);
    for (const [index, shot] of rows.entries()) {
      await ensureKeyframe(
        db,
        directory,
        version,
        Number(shot.id),
        Number(shot.start_us),
        Number(shot.end_us),
      );
      onProgress?.(((index + 1) / rows.length) * 100);
    }
  },
};
