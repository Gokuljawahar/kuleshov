import type { DatabaseSync } from "node:sqlite";
import { planSequence, type EditPlan } from "./edit-plan.js";
import { sourceLabel, toMicroseconds } from "./sequence.js";

const radius = 2_000_000;
const padding = 120_000;
const minimum = 500_000;

interface BoundaryReview {
  track: string;
  trackId: string;
  clip: string;
  source: string;
  boundary: "in" | "out";
  atUs: number;
  status: "clear" | "inside-speech" | "no-nearby-transcript";
  suggestedUs: number | null;
}

export function reviewDialogue(
  db: DatabaseSync,
  plan: EditPlan,
  assets: Map<number, number>,
): BoundaryReview[] {
  const lookup = db.prepare(
    "SELECT asset_version,start_us,end_us FROM shots WHERE id=?",
  );
  const transcript = db.prepare(`SELECT start_us,end_us FROM transcripts
    WHERE asset_version=? AND start_us<? AND end_us>? ORDER BY start_us,id`);
  const result: BoundaryReview[] = [];
  for (const track of planSequence(plan).tracks) {
    for (const item of track.items) {
      if (
        item.kind !== "clip" ||
        !item.enabled ||
        (track.kind === "video" && !item.linkedAudio)
      )
        continue;
      const shot = item.shot === undefined ? undefined : lookup.get(item.shot);
      const version = item.assetVersion ?? Number(shot?.asset_version);
      const sourceStart = Number(shot?.start_us ?? 0);
      const sourceEnd = Number(shot?.end_us ?? assets.get(version));
      const start = toMicroseconds(item.source.start);
      const end = start + toMicroseconds(item.source.duration);
      for (const boundary of ["in", "out"] as const) {
        const atUs = boundary === "in" ? start : end;
        const lines = transcript
          .all(version, atUs + radius + padding, atUs - radius - padding)
          .map((row) => ({
            start: Number(row.start_us),
            end: Number(row.end_us),
          }));
        const inside = lines.some(
          (line) => line.start < atUs && atUs < line.end,
        );
        const low = Math.max(
          atUs - radius,
          boundary === "in" ? sourceStart : start + minimum,
        );
        const high = Math.min(
          atUs + radius,
          boundary === "in" ? end - minimum : sourceEnd,
        );
        const suggestedUs = inside
          ? (lines
              .flatMap((line) => [line.start - padding, line.end + padding])
              .filter(
                (time) =>
                  time >= low &&
                  time <= high &&
                  lines.every(
                    (line) =>
                      time <= line.start - padding ||
                      time >= line.end + padding,
                  ),
              )
              .sort(
                (a, b) => Math.abs(a - atUs) - Math.abs(b - atUs) || a - b,
              )[0] ?? null)
          : null;
        result.push({
          track: track.name,
          trackId: track.id,
          clip: item.id,
          source: sourceLabel(item),
          boundary,
          atUs,
          status: inside
            ? "inside-speech"
            : lines.length
              ? "clear"
              : "no-nearby-transcript",
          suggestedUs,
        });
      }
    }
  }
  return result;
}
