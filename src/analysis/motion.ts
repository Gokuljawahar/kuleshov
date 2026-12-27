import { stat } from "node:fs/promises";
import { throwIfMediaCancelled } from "../media/media-engine.js";
import { frames, measure } from "./metadata.js";
import { proxyPath, type Stage } from "./stage.js";

export const momentWindowUs = 8_000_000;

interface MotionWindow {
  shotIndex: number;
  startUs: number;
  peakUs: number;
  peak: number;
}

export function medianMotion(
  output: string,
  shots: { start: number; end: number }[],
): (number | null)[] {
  return motionValues(output, shots).median;
}

export function motionValues(
  output: string,
  shotRanges: { start: number; end: number }[],
  offsetUs = 0,
): {
  median: (number | null)[];
  peak: (number | null)[];
  windows: MotionWindow[];
} {
  const groups = shotRanges.map((): number[] => []);
  const windows: MotionWindow[] = [];
  let index = 0;
  let previous = -Infinity;
  for (const { timeUs: localTime, tags } of frames(output)) {
    const timeUs = localTime + offsetUs;
    while (index < shotRanges.length && shotRanges[index]!.end <= timeUs)
      index++;
    const value = Number(tags["lavfi.signalstats.YDIF"]);
    if (!Number.isFinite(value)) throw new Error("Invalid signalstats YDIF.");
    const shot = shotRanges[index];
    if (shot && previous >= shot.start) {
      groups[index]!.push(value);
      const startUs =
        shot.start +
        Math.floor((timeUs - shot.start) / momentWindowUs) * momentWindowUs;
      const window = windows.at(-1);
      if (window?.shotIndex !== index || window.startUs !== startUs) {
        windows.push({
          shotIndex: index,
          startUs,
          peakUs: timeUs,
          peak: value,
        });
      } else if (value > window.peak) {
        window.peakUs = timeUs;
        window.peak = value;
      }
    }
    previous = timeUs;
  }
  const median = groups.map((group) => {
    if (!group.length) return null;
    group.sort((a, b) => a - b);
    const middle = Math.floor(group.length / 2);
    return group.length % 2
      ? group[middle]!
      : (group[middle - 1]! + group[middle]!) / 2;
  });
  return {
    windows,
    median,
    peak: groups.map((group) =>
      group.length ? group[group.length - 1]! : null,
    ),
  };
}

export const motion: Stage = {
  name: "motion",
  incremental: true,
  migration: "ALTER TABLE shots ADD COLUMN motion REAL;",
  async run(context) {
    const shots = context.db
      .prepare(
        "SELECT id,start_us,end_us FROM shots WHERE asset_version=? ORDER BY start_us",
      )
      .all(context.version);
    const proxy = proxyPath(context);
    const info = await stat(proxy);
    const profile = JSON.stringify([1, info.size, info.mtimeMs, info.ctimeMs]);
    const checkpoint = context.db
      .prepare(
        "SELECT profile,through_us FROM motion_checkpoints WHERE asset_version=?",
      )
      .get(context.version);
    let cursor =
      checkpoint?.profile === profile ? Number(checkpoint.through_us) : 0;
    const update = context.db.prepare(
      "UPDATE shots SET motion=?,motion_peak=? WHERE id=?",
    );
    const clear = context.db.prepare(
      "DELETE FROM motion_windows WHERE shot IN (SELECT id FROM shots WHERE asset_version=?)",
    );
    const insert = context.db.prepare(
      "INSERT INTO motion_windows(shot,start_us,peak_us,peak) VALUES (?,?,?,?)",
    );
    const save = context.db
      .prepare(`INSERT INTO motion_checkpoints VALUES (?,?,?)
      ON CONFLICT(asset_version) DO UPDATE SET profile=excluded.profile,through_us=excluded.through_us`);
    const blockUs = 600_000_000;
    while (cursor < context.durationUs) {
      throwIfMediaCancelled(context.signal);
      const block = shots.filter(
        (shot) =>
          Number(shot.start_us) >= cursor &&
          Number(shot.start_us) < cursor + blockUs,
      );
      if (!block.length) break;
      const end = Number(block.at(-1)!.end_us);
      const start = Math.max(
        0,
        Math.floor(cursor / 200_000) * 200_000 - 400_000,
      );
      const output = await measure(
        proxy,
        "v",
        "fps=5,signalstats,metadata=print:key=lavfi.signalstats.YDIF:file=-",
        context.durationUs > blockUs
          ? { startUs: start, endUs: end + 400_000, signal: context.signal }
          : undefined,
      );
      const values = motionValues(
        output,
        block.map((shot) => ({
          start: Number(shot.start_us),
          end: Number(shot.end_us),
        })),
        start,
      );
      throwIfMediaCancelled(context.signal);
      context.db.exec("BEGIN IMMEDIATE");
      try {
        if (!cursor) clear.run(context.version);
        block.forEach((shot, i) =>
          update.run(
            values.median[i] ?? null,
            values.peak[i] ?? null,
            shot.id!,
          ),
        );
        for (const window of values.windows)
          insert.run(
            block[window.shotIndex]!.id!,
            window.startUs,
            window.peakUs,
            window.peak,
          );
        save.run(context.version, profile, end);
        context.db.exec("COMMIT");
      } catch (error) {
        context.db.exec("ROLLBACK");
        throw error;
      }
      cursor = end;
      context.onProgress?.((cursor / context.durationUs) * 100);
    }
  },
};
