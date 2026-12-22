import { frames, measure } from "./metadata.js";
import { proxyPath, type Stage } from "./stage.js";

export function medianMotion(
  output: string,
  shots: { start: number; end: number }[],
): (number | null)[] {
  const groups = shots.map((): number[] => []);
  let index = 0;
  let previous = -Infinity;
  for (const { timeUs, tags } of frames(output)) {
    while (index < shots.length && shots[index]!.end <= timeUs) index++;
    const shot = shots[index];
    const value = Number(tags["lavfi.signalstats.YDIF"]);
    if (!Number.isFinite(value)) throw new Error("Invalid signalstats YDIF.");
    // A difference belongs to the shot only if both sampled frames do.
    if (shot && previous >= shot.start) groups[index]!.push(value);
    previous = timeUs;
  }
  return groups.map((group) => {
    if (!group.length) return null;
    group.sort((a, b) => a - b);
    const mid = Math.floor(group.length / 2);
    return group.length % 2 ? group[mid]! : (group[mid - 1]! + group[mid]!) / 2;
  });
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
    const values = medianMotion(
      output,
      shots.map((s) => ({ start: Number(s.start_us), end: Number(s.end_us) })),
    );
    const update = context.db.prepare("UPDATE shots SET motion=? WHERE id=?");
    shots.forEach((s, i) => update.run(values[i] ?? null, s.id!));
  },
};
