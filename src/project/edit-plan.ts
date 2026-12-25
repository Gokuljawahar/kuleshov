import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { finishingSchema } from "../media/finishing.js";

const minClipUs = 500_000;
const clip = z.strictObject({
  shot: z.int().positive(),
  inUs: z.int().nonnegative(),
  outUs: z.int().positive(),
  note: z.string().default(""),
  finishing: finishingSchema.optional(),
});
export const planSchema = z.strictObject({
  title: z.string().trim().min(1),
  brief: z.string().optional(),
  beats: z
    .array(
      z.strictObject({
        label: z.string().trim().min(1),
        clips: z.array(clip).min(1),
      }),
    )
    .min(1),
});
export type EditPlan = z.infer<typeof planSchema>;
const shotRow = z.object({
  id: z.int(),
  asset: z.int(),
  start: z.int(),
  end: z.int(),
  score: z.number().nullable(),
  event: z.int().nullable(),
  keep: z.int(),
  avoid: z.int(),
});
type Shot = z.infer<typeof shotRow>;
export function planShots(db: DatabaseSync): Shot[] {
  return shotRow.array().parse(
    db
      .prepare(
        `SELECT s.id,v.asset,s.start_us AS start,s.end_us AS end,s.score,s.strongest_event_us AS event,
 EXISTS(SELECT 1 FROM director_tags WHERE shot=s.id AND tag='keep') AS keep,
 EXISTS(SELECT 1 FROM director_tags WHERE shot=s.id AND tag='avoid') AS avoid
 FROM shots s JOIN asset_versions v ON s.asset_version=v.id
 WHERE v.id=(SELECT MAX(id) FROM asset_versions WHERE asset=v.asset)
 ORDER BY keep DESC,s.score DESC,v.asset,s.start_us`,
      )
      .all(),
  );
}
export interface PlanSummary {
  totalDurationUs: number;
  beatDurations: { label: string; durationUs: number }[];
  warnings: string[];
  averageScore: number | null;
}

export function validatePlan(plan: EditPlan, shots: Shot[]): PlanSummary {
  const byId = new Map(shots.map((s) => [s.id, s]));
  const used = new Set<number>(),
    warnings = new Set<string>();
  let scoreSum = 0,
    scored = 0,
    totalDurationUs = 0;
  const beatDurations: { label: string; durationUs: number }[] = [];
  planSchema
    .superRefine((draft, ctx) => {
      draft.beats.forEach((beat, b) => {
        let durationUs = 0;
        beat.clips.forEach((c, i) => {
          const shot = byId.get(c.shot);
          const length = c.outUs - c.inUs;
          let message: string | undefined;
          if (!shot) message = "Unknown or superseded shot " + c.shot;
          else if (length <= 0) message = "inUs must be less than outUs.";
          else if (c.inUs < shot.start || c.outUs > shot.end)
            message = "Clip falls outside shot " + shot.id;
          else if (length < minClipUs)
            message = "Clip must be at least 0.5 seconds.";
          if (message) {
            ctx.addIssue({
              code: "custom",
              path: ["beats", b, "clips", i],
              message,
            });
            return;
          }
          if (shot?.avoid)
            warnings.add("Shot " + shot.id + " is tagged avoid.");
          if (shot && shot.score !== null) {
            scoreSum += shot.score;
            scored++;
          }
          used.add(c.shot);
          durationUs += length;
        });
        beatDurations.push({ label: beat.label, durationUs });
        totalDurationUs += durationUs;
      });
      if (!Number.isSafeInteger(totalDurationUs))
        ctx.addIssue({
          code: "custom",
          message: "Plan duration exceeds microsecond precision.",
        });
    })
    .parse(plan);
  for (const shot of shots)
    if (shot.keep && !used.has(shot.id))
      warnings.add("Keep-tagged shot " + shot.id + " is omitted.");
  return {
    totalDurationUs,
    beatDurations,
    warnings: [...warnings],
    averageScore: scored ? scoreSum / scored : null,
  };
}

export function suggestPlan(shots: Shot[], budget: number): EditPlan {
  const selected: Shot[] = [];
  let available = 0;
  const maxClips = Math.floor(budget / minClipUs);
  for (const shot of shots) {
    const length = shot.end - shot.start;
    if (shot.avoid || length < minClipUs) continue;
    if (selected.length === maxClips) {
      // When every remaining slot is needed for the minimum duration, trade
      // the shortest eligible excerpt for a longer one to fill the budget.
      let replace = -1;
      let shortest = length;
      for (const [index, candidate] of selected.entries()) {
        const duration = candidate.end - candidate.start;
        if (
          (!candidate.keep || shot.keep) &&
          duration < length &&
          duration <= shortest
        ) {
          shortest = duration;
          replace = index;
        }
      }
      if (replace < 0) continue;
      selected.splice(replace, 1);
      available -= shortest;
    }
    selected.push(shot);
    available += length;
    if (available >= budget) break;
  }
  if (!selected.length)
    throw new Error(
      "No eligible shots of at least 0.5 seconds. Run index or review avoid tags.",
    );
  let remaining = Math.min(available, budget);
  const excerpts = selected
    .map((s, i) => {
      const length = Math.min(
        s.end - s.start,
        remaining - (selected.length - i - 1) * minClipUs,
      );
      remaining -= length;
      const center = s.event ?? Math.floor((s.start + s.end) / 2);
      const inUs = Math.max(
        s.start,
        Math.min(s.end - length, center - Math.floor(length / 2)),
      );
      return {
        asset: s.asset,
        shot: s.id,
        inUs,
        outUs: inUs + length,
        note: "",
      };
    })
    .sort((a, b) => a.asset - b.asset || a.inUs - b.inUs);
  return {
    title: "Suggested cut",
    beats: [
      {
        label: "Highlights",
        clips: excerpts.map(({ shot, inUs, outUs, note }) => ({
          shot,
          inUs,
          outUs,
          note,
        })),
      },
    ],
  };
}
