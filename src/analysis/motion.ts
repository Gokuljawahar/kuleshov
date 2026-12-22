import { frames, measure } from "./metadata.js";
import { proxyPath, type Stage } from "./stage.js";

export function medianMotion(
  output: string,
  shots: { start: number; end: number }[],
): (number | null)[] {
  return motionValues(output, shots).median;
}

export function motionValues(
  output: string,
  shotRanges: { start: number; end: number }[],
): { median: (number | null)[]; peak: (number | null)[] } {
  const groups = shotRanges.map((): number[] => []);
  let index = 0;
  let previous = -Infinity;
  for (const { timeUs, tags } of frames(output)) {
    while (index < shotRanges.length && shotRanges[index]!.end <= timeUs)
      index++;
    const value = Number(tags["lavfi.signalstats.YDIF"]);
    if (!Number.isFinite(value)) throw new Error("Invalid signalstats YDIF.");
    if (index < shotRanges.length && previous >= shotRanges[index]!.start)
      groups[index]!.push(value);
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
    median,
    peak: groups.map((group) =>
      group.length ? group[group.length - 1]! : null,
    ),
  };
}

export const motion: Stage = {
  name: "motion",
  migration: "ALTER TABLE shots ADD COLUMN motion REAL;",
  async run(context) {
    const shots = context.db
      .prepare(
        "SELECT id,start_us,end_us FROM shots WHERE asset_version=? ORDER BY start_us",
      )
      .all(context.version);
    const output = await measure(
      proxyPath(context),
      "v",
      "fps=5,signalstats,metadata=print:key=lavfi.signalstats.YDIF:file=-",
    );
    const values = motionValues(
      output,
      shots.map((s) => ({ start: Number(s.start_us), end: Number(s.end_us) })),
    );
    const update = context.db.prepare(
      "UPDATE shots SET motion=?,motion_peak=? WHERE id=?",
    );
    shots.forEach((s, i) =>
      update.run(values.median[i] ?? null, values.peak[i] ?? null, s.id!),
    );
  },
};
