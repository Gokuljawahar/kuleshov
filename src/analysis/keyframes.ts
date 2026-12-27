import { renameSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { runFfmpeg } from "../ffmpeg/runner.js";
import { throwIfMediaCancelled } from "../media/media-engine.js";
import type { Stage } from "./stage.js";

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
  signal?: AbortSignal,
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
  const midpoint = Math.floor((start + end) / 2);
  // Include the preceding keyframe for sparse VFR, then select the last frame at or before the midpoint.
  const seek = Math.max(start, midpoint - 1e6);
  const destination = join(dirname(directory), relative);
  await mkdir(dirname(destination), { recursive: true });
  const temporary = await mkdtemp(join(dirname(destination), ".tmp-"));
  const image = join(temporary, "frame.jpg");
  try {
    await runFfmpeg(
      [
        "-nostdin",
        "-y",
        "-v",
        "error",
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
        image,
      ],
      { signal },
    );
    const jpeg = await readFile(image);
    if (!jpeg.length) throw new Error("Empty keyframe: " + relative);
    const checksum = createHash("sha256").update(jpeg).digest("hex");
    throwIfMediaCancelled(signal);
    db.exec("BEGIN IMMEDIATE");
    try {
      const cached = existingKeyframes(db, dirname(directory), shot);
      if (cached.length) {
        db.exec("COMMIT");
        return cached;
      }
      const previous = db
        .prepare("SELECT artifact FROM keyframes WHERE shot=?")
        .get(shot);
      db.prepare("DELETE FROM keyframes WHERE shot=?").run(shot);
      db.prepare(
        "DELETE FROM artifacts WHERE job=? AND kind='keyframe' AND (id=? OR path=?)",
      ).run(proxy.job!, previous?.artifact ?? null, relative);
      const artifact = db
        .prepare(
          "INSERT INTO artifacts(job,kind,path,checksum) VALUES(?,?,?,?)",
        )
        .run(proxy.job!, "keyframe", relative, checksum).lastInsertRowid;
      db.prepare(
        "INSERT INTO keyframes(shot,artifact,time_us) VALUES(?,?,?)",
      ).run(shot, artifact, midpoint);
      renameSync(image, destination);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
  return [relative];
}

export const keyframes: Stage = {
  name: "keyframes",
  incremental: true,
  migration: `CREATE TABLE keyframes(shot INTEGER PRIMARY KEY REFERENCES shots,
    artifact INTEGER NOT NULL UNIQUE REFERENCES artifacts, time_us INTEGER NOT NULL);`,
  async run({ db, directory, version, onProgress, signal }) {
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
        signal,
      );
      onProgress?.(((index + 1) / rows.length) * 100);
    }
  },
};
