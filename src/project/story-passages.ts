import type { DatabaseSync } from "node:sqlite";
import { planSequence, type EditPlan } from "./edit-plan.js";
import { toMicroseconds } from "./sequence.js";

export const storyRoles = ["setup", "payoff", "context"] as const;
type StoryRole = (typeof storyRoles)[number];

interface Passage {
  assetVersion: number;
  startUs: number;
  endUs: number;
}

export function protectPassage(
  db: DatabaseSync,
  range: Passage,
  beat: string,
  role: StoryRole,
): void {
  if (!beat.trim() || beat.length > 120)
    throw new Error("Enter a story beat name up to 120 characters.");
  db.prepare(
    `INSERT INTO story_passages(asset_version,start_us,end_us,beat,role)
    VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING`,
  ).run(range.assetVersion, range.startUs, range.endUs, beat.trim(), role);
}

export function storyCoverage(
  db: DatabaseSync,
  plan: EditPlan,
): {
  id: number;
  beat: string;
  role: string;
  assetVersion: number;
  startUs: number;
  endUs: number;
  status: "covered" | "partial" | "omitted";
}[] {
  const source = db.prepare("SELECT asset_version FROM shots WHERE id=?");
  const ranges = new Map<number, Passage[]>();
  for (const track of planSequence(plan).tracks) {
    if (track.kind !== "video") continue;
    for (const item of track.items) {
      if (item.kind !== "clip" || !item.enabled) continue;
      const version =
        item.assetVersion ?? Number(source.get(item.shot!)?.asset_version);
      const startUs = toMicroseconds(item.source.start);
      const entries = ranges.get(version) ?? [];
      entries.push({
        assetVersion: version,
        startUs,
        endUs: startUs + toMicroseconds(item.source.duration),
      });
      ranges.set(version, entries);
    }
  }
  for (const entries of ranges.values())
    entries.sort((a, b) => a.startUs - b.startUs);
  return db
    .prepare("SELECT * FROM story_passages ORDER BY beat,id")
    .all()
    .map((row) => {
      const assetVersion = Number(row.asset_version);
      const startUs = Number(row.start_us);
      const endUs = Number(row.end_us);
      let cursor = startUs;
      let intersects = false;
      for (const range of ranges.get(assetVersion) ?? []) {
        if (range.startUs >= endUs) break;
        intersects ||= range.endUs > startUs;
        if (range.startUs <= cursor) cursor = Math.max(cursor, range.endUs);
        if (cursor >= endUs) break;
      }
      return {
        id: Number(row.id),
        beat: String(row.beat),
        role: String(row.role),
        assetVersion,
        startUs,
        endUs,
        status:
          cursor >= endUs ? "covered" : intersects ? "partial" : "omitted",
      };
    });
}
