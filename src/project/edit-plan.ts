import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { finishingSchema } from "../media/finishing.js";
import {
  sequenceSchema,
  hasOneSource,
  sourceLabel,
  sourceReference,
  toMicroseconds,
  validateSequence,
  type Sequence,
} from "./sequence.js";

const minClipUs = 500_000;
const clip = z
  .strictObject({
    ...sourceReference,
    inUs: z.int().nonnegative(),
    outUs: z.int().positive(),
    note: z.string().default(""),
    finishing: finishingSchema.optional(),
  })
  .refine(hasOneSource, "Choose one shot or asset version.");
export const planSchema = z
  .strictObject({
    schemaVersion: z.literal(2).optional(),
    title: z.string().trim().min(1),
    brief: z.string().optional(),
    beats: z
      .array(
        z.strictObject({
          label: z.string().trim().min(1),
          clips: z.array(clip).min(1),
        }),
      )
      .min(1)
      .optional(),
    sequence: sequenceSchema.optional(),
  })
  .superRefine((plan, ctx) => {
    if (!plan.beats && !plan.sequence)
      ctx.addIssue({ code: "custom", message: "Add beats or a sequence." });
    if (plan.beats && plan.sequence)
      ctx.addIssue({
        code: "custom",
        message: "Provide one timeline representation: beats or sequence.",
      });
    if (plan.sequence)
      try {
        validateSequence(plan.sequence);
      } catch (error) {
        ctx.addIssue({
          code: "custom",
          path: ["sequence"],
          message: error instanceof Error ? error.message : String(error),
        });
      }
  });
export type EditPlan = z.infer<typeof planSchema>;
export function planSequence(plan: EditPlan): Sequence {
  if (plan.sequence) return plan.sequence;
  const beats = plan.beats;
  if (!beats) throw new Error("Plan has no sequence.");
  const items = beats.flatMap((beat) => beat.clips);
  let cursor = 0,
    id = 0;
  return {
    frameRate: { numerator: 24, denominator: 1 },
    width: 1920,
    height: 1080,
    tracks: [
      {
        id: "video-1",
        name: "V1",
        kind: "video",
        items: items.map((clip) => {
          const duration = clip.outUs - clip.inUs;
          const item = {
            id: `clip-${++id}`,
            kind: "clip" as const,
            ...(clip.shot !== undefined
              ? { shot: clip.shot }
              : { assetVersion: clip.assetVersion }),
            source: {
              start: { value: clip.inUs, numerator: 1, denominator: 1_000_000 },
              duration: {
                value: duration,
                numerator: 1,
                denominator: 1_000_000,
              },
            },
            timelineStart: {
              value: cursor,
              numerator: 1,
              denominator: 1_000_000,
            },
            enabled: true,
            linkedAudio: true,
            effects: clip.finishing ? [clip.finishing] : [],
          };
          cursor += duration;
          return item;
        }),
      },
    ],
  };
}
export function renderDurationUs(plan: EditPlan): number {
  const sequence = planSequence(plan);
  return sequence.tracks
    .find((track) => track.kind === "video")!
    .items.reduce((duration, item) => {
      if (item.kind === "transition") return duration;
      return (
        duration +
        toMicroseconds(
          item.kind === "gap" ? item.duration : item.source.duration,
        )
      );
    }, 0);
}

export function planClips(plan: EditPlan): {
  label: string;
  clips: {
    shot?: number;
    assetVersion?: number;
    inUs: number;
    outUs: number;
    note: string;
    finishing?: z.infer<typeof finishingSchema>;
  }[];
}[] {
  if (plan.beats) return plan.beats;
  const sequence = plan.sequence;
  if (!sequence) throw new Error("Plan has no sequence.");
  return sequence.tracks
    .filter((track) => track.kind === "video")
    .map((track) => ({
      label: track.name,
      clips: track.items.flatMap((item) =>
        item.kind === "clip" && item.enabled
          ? [
              {
                shot: item.shot,
                assetVersion: item.assetVersion,
                inUs:
                  ((item.source.start.value * item.source.start.numerator) /
                    item.source.start.denominator) *
                  1e6,
                outUs:
                  ((item.source.start.value * item.source.start.numerator) /
                    item.source.start.denominator) *
                    1e6 +
                  ((item.source.duration.value *
                    item.source.duration.numerator) /
                    item.source.duration.denominator) *
                    1e6,
                note: "",
                finishing: item.effects[0],
              },
            ]
          : [],
      ),
    }));
}
const shotRow = z.object({
  id: z.int(),
  version: z.int(),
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
        `SELECT s.id,v.id AS version,v.asset,s.start_us AS start,s.end_us AS end,s.score,s.strongest_event_us AS event,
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

export function planAssets(db: DatabaseSync): Map<number, number> {
  return new Map(
    db
      .prepare(
        `SELECT v.id, v.duration FROM asset_versions v
    WHERE v.duration > 0 AND v.id=(SELECT max(id) FROM asset_versions WHERE asset=v.asset)`,
      )
      .all()
      .map((row) => [Number(row.id), Math.round(Number(row.duration) * 1e6)]),
  );
}

export function validatePlan(
  plan: EditPlan,
  shots: Shot[],
  assets = new Map<number, number>(),
): PlanSummary {
  const byId = new Map(shots.map((shot) => [shot.id, shot]));
  const used = new Set<number>();
  const warnings = new Set<string>();
  let scoreSum = 0;
  let scored = 0;
  const review = (
    clip: { shot?: number; assetVersion?: number; inUs: number; outUs: number },
    enabled: boolean,
  ): string | undefined => {
    const { shot, assetVersion, inUs, outUs } = clip;
    const indexedShot = shot === undefined ? undefined : byId.get(shot);
    const end =
      assetVersion === undefined ? indexedShot?.end : assets.get(assetVersion);
    const label = sourceLabel(clip);
    if (end === undefined) return "Unknown or superseded " + label;
    if (outUs <= inUs) return "inUs must be less than outUs.";
    if (inUs < (indexedShot?.start ?? 0) || outUs > end)
      return "Clip falls outside " + label;
    if (outUs - inUs < minClipUs) return "Clip must be at least 0.5 seconds.";
    const covered = indexedShot
      ? [indexedShot]
      : shots.filter(
          (candidate) =>
            candidate.version === assetVersion &&
            candidate.start < outUs &&
            candidate.end > inUs,
        );
    for (const candidate of covered) {
      if (enabled || indexedShot) used.add(candidate.id);
      if (!enabled && candidate.keep)
        warnings.add("Keep-tagged shot " + candidate.id + " is disabled.");
      if (candidate.avoid)
        warnings.add("Shot " + candidate.id + " is tagged avoid.");
      if (candidate.score !== null) {
        scoreSum += candidate.score;
        scored++;
      }
    }
  };
  const beatDurations: PlanSummary["beatDurations"] = [];
  let totalDurationUs = 0;
  planSchema
    .superRefine((draft, ctx) => {
      if (draft.beats) {
        for (const [b, beat] of draft.beats.entries()) {
          let durationUs = 0;
          for (const [i, clip] of beat.clips.entries()) {
            const message = review(clip, true);
            if (message)
              ctx.addIssue({
                code: "custom",
                path: ["beats", b, "clips", i],
                message,
              });
            else durationUs += clip.outUs - clip.inUs;
          }
          beatDurations.push({ label: beat.label, durationUs });
          totalDurationUs += durationUs;
        }
      }
      for (const track of draft.sequence?.tracks ?? []) {
        for (const item of track.items) {
          if (item.kind === "transition") continue;
          const duration = toMicroseconds(
            item.kind === "gap" ? item.duration : item.source.duration,
          );
          totalDurationUs = Math.max(
            totalDurationUs,
            toMicroseconds(item.timelineStart) + duration,
          );
          if (item.kind !== "clip") continue;
          const inUs = toMicroseconds(item.source.start);
          const message = review(
            { ...item, inUs, outUs: inUs + duration },
            item.enabled,
          );
          if (message)
            ctx.addIssue({
              code: "custom",
              path: ["sequence", "tracks", track.id, item.id],
              message,
            });
        }
      }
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
