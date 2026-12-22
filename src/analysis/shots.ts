import { runFfmpeg } from "../ffmpeg/runner.js";
import { frames, measure } from "./metadata.js";
import { proxyPath, type Stage } from "./stage.js";

// scdet expresses luma change as a percentage. Decision 010 starts at 10.
const threshold = 10;

export function shotRanges(
  output: string,
  durationUs: number,
): { start: number; end: number; confidence: number }[] {
  if (durationUs <= 0)
    throw new Error("Shot detection requires a known duration.");
  const cuts = [{ start: 0, confidence: 1 }];
  for (const { timeUs, tags } of frames(output)) {
    if (timeUs <= cuts.at(-1)!.start || timeUs >= durationUs) continue;
    const confidence = Number(tags["lavfi.scd.score"]) / 100;
    if (!Number.isFinite(confidence)) throw new Error("Invalid scdet score.");
    cuts.push({ start: timeUs, confidence });
  }
  return cuts.map((cut, i) => ({
    ...cut,
    end: cuts[i + 1]?.start ?? durationUs,
  }));
}

export const shots: Stage = {
  name: "shots",
  migration: `CREATE TABLE shots(id INTEGER PRIMARY KEY, asset_version INTEGER NOT NULL REFERENCES asset_versions,
    start_us INTEGER NOT NULL, end_us INTEGER NOT NULL, confidence REAL NOT NULL,
    threshold REAL NOT NULL, detector_version TEXT NOT NULL, UNIQUE(asset_version,start_us));`,
  async run(context) {
    const output = await measure(
      proxyPath(context),
      "v",
      `scdet=t=${threshold},metadata=mode=select:key=lavfi.scd.time,metadata=print:file=-`,
    );
    const version = (await runFfmpeg(["-version"])).split(/\r?\n/)[0]!;
    const insert = context.db.prepare(
      "INSERT INTO shots(asset_version,start_us,end_us,confidence,threshold,detector_version) VALUES (?,?,?,?,?,?)",
    );
    for (const shot of shotRanges(output, context.durationUs))
      insert.run(
        context.version,
        shot.start,
        shot.end,
        shot.confidence,
        threshold,
        version,
      );
  },
};
