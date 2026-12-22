import { z } from "zod";

const outputSchema = z.object({
  result: z.object({ language: z.string().min(1) }),
  transcription: z.array(
    z.object({
      offsets: z
        .object({
          from: z.number().int().nonnegative(),
          to: z.number().int().nonnegative(),
        })
        .refine((t) => t.to >= t.from, "Invalid segment range"),
      text: z.string(),
      tokens: z
        .array(z.object({ text: z.string(), p: z.number().min(0).max(1) }))
        .optional(),
    }),
  ),
});

export interface Segment {
  start: number;
  end: number;
  text: string;
  language: string;
  confidence: number | null;
}

export function parseSegments(
  json: unknown,
  offsetUs: number,
  endUs: number,
): Segment[] {
  const { result, transcription } = outputSchema.parse(json);
  return transcription
    .map((segment) => {
      const tokens = segment.tokens?.filter(
        (t) => t.text.trim() && !t.text.startsWith("[_"),
      );
      return {
        start: offsetUs + segment.offsets.from * 1000,
        end: Math.min(endUs, offsetUs + segment.offsets.to * 1000),
        text: segment.text.trim(),
        language: result.language,
        confidence: tokens?.length
          ? tokens.reduce((sum, t) => sum + t.p, 0) / tokens.length
          : null,
      };
    })
    .filter((s) => s.text && s.end > s.start);
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/[\p{P}]+/gu, ""));
}

// Match repeated words only within the shared time range of successive chunks.
export function appendChunk(
  segments: Segment[],
  incoming: Segment[],
  overlapEnd: number,
): void {
  const prior = segments.filter(
    (s) => s.end > (incoming[0]?.start ?? Infinity),
  );
  for (const segment of incoming) {
    if (segment.start < overlapEnd) {
      const repeated = prior.filter(
        (s) => s.start < segment.end && s.end > segment.start,
      );
      const before = words(repeated.map((s) => s.text).join(" "));
      const after = words(segment.text);
      // Whisper can split a previously whole segment into several shorter ones.
      if (
        repeated.length &&
        before.some((_, i) => after.every((word, j) => word === before[i + j]))
      )
        continue;
      let shared = Math.min(before.length, after.length);
      while (shared && !before.slice(-shared).every((w, i) => w === after[i]))
        shared--;
      if (shared === after.length) continue;
      if (shared) {
        const start = Math.max(segment.start, repeated.at(-1)!.end);
        segments.push({
          ...segment,
          start: start < segment.end ? start : segment.start,
          text: segment.text.split(/\s+/).slice(shared).join(" "),
        });
        continue;
      }
    }
    segments.push(segment);
  }
}
