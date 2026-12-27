import type { DatabaseSync } from "node:sqlite";
import { statSync } from "node:fs";
import { dirname, join } from "node:path";
import { runFfmpeg } from "../ffmpeg/runner.js";
import type { Stage } from "./stage.js";

export const scoringVersion = "1.0";
export const weights = {
  speech: 20,
  sound: 20,
  motion: 15,
  length: 10,
  variety: 15,
  director: 20,
} as const;
export function clamp(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}
export function lengthFactor(durationSeconds: number): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return 0;
  return clamp(Math.min(1, durationSeconds / 2, 8 / durationSeconds));
}
export interface ScoreFactors {
  speech: number;
  sound: number;
  motion: number;
  length: number;
  variety: number;
  director: number;
}
export interface ScoreResult {
  score: number;
  factors: ScoreFactors;
  contributions: ScoreFactors;
  strongestEventUs: number | null;
}
export function scoreFactors(factors: ScoreFactors): ScoreResult {
  const values = Object.fromEntries(
    Object.entries(factors).map(([key, value]) => [key, clamp(value)]),
  ) as unknown as ScoreFactors;
  const contributions = Object.fromEntries(
    Object.entries(weights).map(([key, weight]) => [
      key,
      values[key as keyof ScoreFactors] * weight,
    ]),
  ) as unknown as ScoreFactors;
  return {
    score: Math.round(
      Object.values(contributions).reduce((sum, n) => sum + n, 0),
    ),
    factors: values,
    contributions,
    strongestEventUs: null,
  };
}
export function variety(current: number[], previous?: number[]): number {
  if (!previous) return 0.5;
  if (current.length !== 64 || previous.length !== 64)
    throw new Error("Variety requires 8 by 8 grayscale frames.");
  return clamp(
    current.reduce((sum, value, i) => sum + Math.abs(value - previous[i]!), 0) /
      64 /
      40,
  );
}
export function speechCoverage(
  segments: { start: number; end: number }[],
  start: number,
  end: number,
): number {
  const intervals = segments
    .map((s) => [Math.max(start, s.start), Math.min(end, s.end)] as const)
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0]);
  let total = 0,
    left = -1,
    right = -1;
  for (const [a, b] of intervals) {
    if (left < 0) [left, right] = [a, b];
    else if (a <= right) right = Math.max(right, b);
    else {
      total += right - left;
      [left, right] = [a, b];
    }
  }
  if (left >= 0) total += right - left;
  return end > start ? clamp(total / (end - start)) : 0;
}
export interface ShotEvidence {
  start: number;
  end: number;
  motion: number | null;
  motionPeak: number | null;
  transcript: { start: number; end: number; text?: string }[];
  audio: { start: number; end: number; level: number | null; kind: string }[];
  tags: string[];
  currentGray?: number[];
  previousGray?: number[];
}
export function calculateShotScore(
  shot: ShotEvidence,
): ScoreResult & { unavailable: string[] } {
  const unavailable: string[] = [];
  const duration = shot.end - shot.start;
  const transcript = shot.transcript;
  if (!transcript.length) unavailable.push("speech");
  const audio = shot.audio.filter(
    (e) => e.kind === "loudness" && e.level !== null,
  );
  const silence = shot.audio.some((e) => e.kind === "no_audio");
  if (silence || !audio.length)
    unavailable.push(silence ? "audio:no_audio" : "audio");
  const baseline = audio.map((e) => e.level!).sort((a, b) => a - b);
  const median = baseline.length
    ? (baseline[Math.floor((baseline.length - 1) / 2)]! +
        baseline[Math.ceil((baseline.length - 1) / 2)]!) /
      2
    : null;
  const windows = audio.filter((e) => e.start < shot.end && e.end > shot.start);
  const peak = windows.reduce<(typeof windows)[number] | undefined>(
    (best, e) => (!best || e.level! > best.level! ? e : best),
    undefined,
  );
  const motion =
    shot.motion === null
      ? null
      : clamp(
          (shot.motion < 0.01
            ? (shot.motionPeak ?? shot.motion)
            : shot.motion) / 20,
        );
  if (motion === null) unavailable.push("motion");
  const current = shot.currentGray;
  const view = current ? variety(current, shot.previousGray) : null;
  if (view === null) unavailable.push("variety");
  const tags = shot.tags;
  const director = tags.includes("favorite") ? 1 : 0;
  const factors: ScoreFactors = {
    speech: speechCoverage(transcript, shot.start, shot.end),
    sound:
      tags.includes("laugh") ||
      transcript.some(
        (s) =>
          s.start < shot.end &&
          s.end > shot.start &&
          /\[laughter\]/i.test(s.text ?? ""),
      )
        ? 1
        : peak && median !== null
          ? clamp(Math.max(0, peak.level! - median) / 12)
          : 0,
    motion: motion ?? 0,
    length: lengthFactor(duration / 1e6),
    variety: view ?? 0,
    director,
  };
  const result = scoreFactors(factors);
  return { ...result, strongestEventUs: peak?.start ?? null, unavailable };
}

async function samples(
  path: string | undefined,
  time: number,
): Promise<number[] | undefined> {
  if (!path) return undefined;
  const output = await runFfmpeg(
    [
      "-v",
      "error",
      "-ss",
      (time / 1e6).toFixed(6),
      "-i",
      path,
      "-frames:v",
      "1",
      "-vf",
      "scale=8:8:flags=area,format=gray",
      "-f",
      "rawvideo",
      "-",
    ],
    { stdoutEncoding: "latin1" },
  );
  if (!output.length) return undefined;
  if (output.length !== 64) throw new Error("Expected 64 grayscale samples.");
  return Array.from(output, (char) => char.charCodeAt(0));
}
export const score: Stage = {
  name: "score",
  migration:
    "ALTER TABLE shots ADD COLUMN motion_peak REAL; ALTER TABLE shots ADD COLUMN score INTEGER; ALTER TABLE shots ADD COLUMN speech REAL; ALTER TABLE shots ADD COLUMN sound REAL; ALTER TABLE shots ADD COLUMN motion_factor REAL; ALTER TABLE shots ADD COLUMN length_factor REAL; ALTER TABLE shots ADD COLUMN variety_factor REAL; ALTER TABLE shots ADD COLUMN director_factor REAL; ALTER TABLE shots ADD COLUMN speech_points REAL; ALTER TABLE shots ADD COLUMN sound_points REAL; ALTER TABLE shots ADD COLUMN motion_points REAL; ALTER TABLE shots ADD COLUMN length_points REAL; ALTER TABLE shots ADD COLUMN variety_points REAL; ALTER TABLE shots ADD COLUMN director_points REAL; ALTER TABLE shots ADD COLUMN factor_json TEXT; ALTER TABLE shots ADD COLUMN contribution_json TEXT; ALTER TABLE shots ADD COLUMN strongest_event_us INTEGER; ALTER TABLE shots ADD COLUMN scoring_version TEXT; ALTER TABLE shots ADD COLUMN unavailable_json TEXT; CREATE TABLE director_tags(shot INTEGER NOT NULL REFERENCES shots, tag TEXT NOT NULL CHECK(tag IN ('keep','avoid','favorite','laugh')), PRIMARY KEY(shot,tag));",
  async run(context) {
    await scoreShots(
      context.db,
      dirname(context.directory),
      context.version,
      undefined,
      context.onProgress,
    );
  },
};

export async function recomputeShot(
  db: DatabaseSync,
  root: string,
  shotId: number,
): Promise<void> {
  const row = db
    .prepare("SELECT asset_version FROM shots WHERE id=?")
    .get(shotId);
  if (!row) throw new Error("Unknown shot ID: " + shotId);
  await scoreShots(db, root, Number(row.asset_version), shotId);
}

async function scoreShots(
  db: DatabaseSync,
  root: string,
  version: number,
  shotId?: number,
  onProgress?: (percent: number) => void,
): Promise<void> {
  const artifact = db
    .prepare(
      "SELECT a.path FROM artifacts a JOIN jobs j ON j.id=a.job WHERE j.asset_version=? AND j.stage='proxy' AND j.status='done' AND a.kind='proxy'",
    )
    .get(version);
  const path = artifact && join(root, String(artifact.path));
  const proxy =
    path && statSync(path, { throwIfNoEntry: false })?.isFile()
      ? path
      : undefined;
  const rows = db
    .prepare(
      "SELECT * FROM shots WHERE asset_version=? AND (? IS NULL OR id=?) ORDER BY start_us",
    )
    .all(version, shotId ?? null, shotId ?? null);
  const transcript = db.prepare(
    "SELECT start_us,end_us,text FROM transcripts WHERE asset_version=?",
  );
  const audio = db.prepare(
    "SELECT start_us,end_us,level_db,kind FROM audio_events WHERE asset_version=?",
  );
  const tag = db.prepare("SELECT tag FROM director_tags WHERE shot=?");
  const update = db.prepare(
    "UPDATE shots SET score=?,speech=?,sound=?,motion_factor=?,length_factor=?,variety_factor=?,director_factor=?,speech_points=?,sound_points=?,motion_points=?,length_points=?,variety_points=?,director_points=?,factor_json=?,contribution_json=?,strongest_event_us=?,scoring_version=?,unavailable_json=? WHERE id=?",
  );
  let previous: number[] | undefined;
  if (shotId !== undefined && rows[0]) {
    const prior = db
      .prepare(
        "SELECT start_us,end_us FROM shots WHERE asset_version=? AND start_us<? ORDER BY start_us DESC LIMIT 1",
      )
      .get(version, rows[0].start_us!);
    if (prior)
      previous = await samples(
        proxy,
        (Number(prior.start_us) + Number(prior.end_us)) / 2,
      );
  }
  for (const [index, row] of rows.entries()) {
    const current = await samples(
      proxy,
      (Number(row.start_us) + Number(row.end_us)) / 2,
    );
    const result = calculateShotScore({
      start: Number(row.start_us),
      end: Number(row.end_us),
      motion: row.motion === null ? null : Number(row.motion),
      motionPeak: row.motion_peak === null ? null : Number(row.motion_peak),
      transcript: transcript.all(version).map((s) => ({
        start: Number(s.start_us),
        end: Number(s.end_us),
        text: String(s.text),
      })),
      audio: audio.all(version).map((e) => ({
        start: Number(e.start_us),
        end: Number(e.end_us),
        level: e.level_db === null ? null : Number(e.level_db),
        kind: String(e.kind),
      })),
      tags: tag.all(Number(row.id)).map((t) => String(t.tag)),
      currentGray: current,
      previousGray: previous,
    });
    update.run(
      result.score,
      result.factors.speech,
      result.factors.sound,
      result.factors.motion,
      result.factors.length,
      result.factors.variety,
      result.factors.director,
      result.contributions.speech,
      result.contributions.sound,
      result.contributions.motion,
      result.contributions.length,
      result.contributions.variety,
      result.contributions.director,
      JSON.stringify(result.factors),
      JSON.stringify(result.contributions),
      result.strongestEventUs,
      scoringVersion,
      JSON.stringify(result.unavailable),
      row.id!,
    );
    previous = current;
    onProgress?.(((index + 1) / rows.length) * 100);
  }
}
