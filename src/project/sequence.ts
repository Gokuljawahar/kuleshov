import { z } from "zod";
import { finishingSchema } from "../media/finishing.js";

export const rationalTimeSchema = z.strictObject({
  value: z.number().int().safe(),
  numerator: z.number().int().positive(),
  denominator: z.number().int().positive(),
});
export const sourceReference = {
  shot: z.int().positive().optional(),
  assetVersion: z.int().positive().optional(),
};
export function hasOneSource(source: {
  shot?: number;
  assetVersion?: number;
}): boolean {
  return (source.shot === undefined) !== (source.assetVersion === undefined);
}
export function sourceLabel(source: {
  shot?: number;
  assetVersion?: number;
}): string {
  return source.shot === undefined
    ? `asset version ${source.assetVersion}`
    : `shot ${source.shot}`;
}

export const sequenceClipSchema = z
  .strictObject({
    id: z.string().min(1),
    kind: z.literal("clip"),
    ...sourceReference,
    source: z.strictObject({
      start: rationalTimeSchema,
      duration: rationalTimeSchema,
    }),
    timelineStart: rationalTimeSchema,
    enabled: z.boolean().default(true),
    linkedAudio: z.boolean().default(true),
    fadeInUs: z.int().nonnegative().optional(),
    fadeOutUs: z.int().nonnegative().optional(),
    effects: z.array(finishingSchema).default([]),
  })
  .refine(hasOneSource, "Choose one shot or asset version.");
export const sequenceGapSchema = z.strictObject({
  id: z.string().min(1),
  kind: z.literal("gap"),
  timelineStart: rationalTimeSchema,
  duration: rationalTimeSchema,
});
export const sequenceTransitionSchema = z.strictObject({
  id: z.string().min(1),
  kind: z.literal("transition"),
  from: z.string().min(1),
  to: z.string().min(1),
  duration: rationalTimeSchema,
  effect: z.enum(["dissolve", "dip-to-black"]),
});
export const sequenceItemSchema = z.discriminatedUnion("kind", [
  sequenceClipSchema,
  sequenceGapSchema,
  sequenceTransitionSchema,
]);
export const sequenceTrackSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().trim().min(1),
  kind: z.enum(["video", "audio", "title"]),
  items: z.array(sequenceItemSchema),
});
export const sequenceSchema = z.strictObject({
  frameRate: z.strictObject({
    numerator: z.number().int().positive(),
    denominator: z.number().int().positive(),
  }),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  tracks: z.array(sequenceTrackSchema).min(1),
});
export type RationalTime = z.infer<typeof rationalTimeSchema>;
export type Sequence = z.infer<typeof sequenceSchema>;
export type SequenceClip = z.infer<typeof sequenceClipSchema>;

export function microseconds(value: number): RationalTime {
  return { value, numerator: 1, denominator: 1_000_000 };
}
export function toMicroseconds(time: RationalTime): number {
  const ticks = BigInt(time.value) * BigInt(time.numerator) * 1_000_000n;
  const denominator = BigInt(time.denominator);
  const value = Number(ticks / denominator);
  if (ticks % denominator !== 0n || !Number.isSafeInteger(value))
    throw new Error(
      "Sequence time cannot be represented exactly in microseconds.",
    );
  return value;
}

export function validateSequence(sequence: Sequence): void {
  const tracks = new Map(sequence.tracks.map((track) => [track.id, track]));
  if (tracks.size !== sequence.tracks.length)
    throw new Error("Track IDs must be unique.");
  for (const track of sequence.tracks) {
    const ids = new Set<string>();
    for (const item of track.items) {
      if (ids.has(item.id))
        throw new Error(`Item IDs must be unique within track ${track.id}.`);
      ids.add(item.id);
      if (item.kind === "clip" && track.kind === "title")
        throw new Error(
          "Title tracks contain title graphics, not source clips.",
        );
      if (item.kind === "gap" && track.kind === "title")
        throw new Error("Title tracks cannot contain picture gaps.");
      if (
        item.kind === "transition" &&
        (track.kind === "audio" || !ids.has(item.from) || item.from === item.to)
      )
        throw new Error(
          "A transition must reference an earlier item on the same video track.",
        );
    }
    const timed = track.items.filter((item) => item.kind !== "transition");
    let end = 0;
    for (const item of timed) {
      const start = toMicroseconds(item.timelineStart);
      const duration =
        item.kind === "clip"
          ? toMicroseconds(item.source.duration)
          : toMicroseconds(item.duration);
      if (start < 0 || duration <= 0)
        throw new Error("Sequence item times must be positive.");
      if (start < end)
        throw new Error(
          `Track ${track.name} contains overlapping clips or gaps.`,
        );
      end = start + duration;
      if (!Number.isSafeInteger(end))
        throw new Error("Sequence item end exceeds microsecond precision.");
    }
  }
  for (const track of sequence.tracks)
    for (const item of track.items)
      if (item.kind === "transition") {
        const target = track.items.find(
          (candidate) => candidate.id === item.to,
        );
        if (
          !track.items.some((candidate) => candidate.id === item.from) ||
          !target ||
          target.kind === "transition"
        )
          throw new Error(
            "Transitions must reference two clips or gaps on the same track.",
          );
      }
}

export function legacyBeats(sequence: Sequence): {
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
  const video = sequence.tracks.find((track) => track.kind === "video");
  if (!video) throw new Error("Sequence needs a video track.");
  let last = 0;
  const clips = video.items.flatMap((item) => {
    if (item.kind === "gap" || item.kind === "transition") return [];
    const start = toMicroseconds(item.source.start),
      duration = toMicroseconds(item.source.duration);
    if (toMicroseconds(item.timelineStart) !== last)
      throw new Error(
        "The current renderer supports continuous primary video. Use zero-length gaps until gap rendering is enabled.",
      );
    last += duration;
    return [
      {
        shot: item.shot,
        assetVersion: item.assetVersion,
        inUs: start,
        outUs: start + duration,
        note: "",
        finishing: item.effects[0],
      },
    ];
  });
  return [{ label: "Sequence", clips }];
}

export function sequenceFromBeats(
  beats: {
    label: string;
    clips: {
      shot?: number;
      assetVersion?: number;
      inUs: number;
      outUs: number;
      note: string;
      finishing?: z.infer<typeof finishingSchema>;
    }[];
  }[],
): Sequence {
  let cursor = 0,
    index = 0;
  const items = beats.flatMap((beat) =>
    beat.clips.map((clip) => {
      const duration = clip.outUs - clip.inUs;
      const item = {
        id: `clip-${++index}`,
        kind: "clip" as const,
        shot: clip.shot,
        source: {
          start: microseconds(clip.inUs),
          duration: microseconds(duration),
        },
        timelineStart: microseconds(cursor),
        enabled: true,
        linkedAudio: true,
        effects: clip.finishing ? [clip.finishing] : [],
      };
      cursor += duration;
      return item;
    }),
  );
  return {
    frameRate: { numerator: 24, denominator: 1 },
    width: 1920,
    height: 1080,
    tracks: [{ id: "video-1", name: "V1", kind: "video", items }],
  };
}
