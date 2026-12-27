import { z } from "zod";
import type { DatabaseSync } from "node:sqlite";
import type { ProjectContext } from "../project/context.js";
import { ToolRegistryError, type ToolRegistry } from "../tools/registry.js";
import type { Tool, ToolFailure } from "../tools/tool.js";
import { ensureKeyframe, existingKeyframes } from "../analysis/keyframes.js";
import {
  maxSamples,
  sampleKeyframes,
  type SampleRequest,
} from "../analysis/keyframe-samples.js";
import { resultLines, shotTags, withShotIndex } from "./retrieval.js";

const schema = z.strictObject({ shot: z.number().int().positive() });
type Input = z.infer<typeof schema>;
const evidenceSchema = schema.extend({
  atUs: z.int().nonnegative().optional(),
  seconds: z.number().min(1).max(60).optional(),
});
type EvidenceInput = z.infer<typeof evidenceSchema>;
const transcriptLimit = 20;
const audioLimit = 24;
const cli = {
  usage: "--shot <id>",
  options: { shot: { type: "string" as const } },
  input(positionals: string[], values: Record<string, unknown>) {
    if (positionals.length || values.shot === undefined)
      throw new ToolRegistryError("Supply --shot <id>.");
    return { shot: Number(values.shot) };
  },
};
function lookupShot(db: DatabaseSync, id: number) {
  const row = db
    .prepare(
      `SELECT s.*,a.path AS file FROM shots s JOIN asset_versions v ON v.id=s.asset_version
 JOIN assets a ON a.id=v.asset WHERE s.id=?`,
    )
    .get(id);
  if (!row) throw new ToolRegistryError("Unknown shot ID: " + id);
  return row;
}
function describeShot(
  db: DatabaseSync,
  context: ProjectContext,
  { shot: id, atUs, seconds = 20 }: EvidenceInput,
) {
  const shot = lookupShot(db, id);
  const startUs = Number(shot.start_us);
  const endUs = Number(shot.end_us);
  const start = atUs ?? startUs;
  if (start < startUs || start >= endUs)
    throw new ToolRegistryError("Choose a source time inside the shot.");
  const end = Math.min(endUs, start + Math.round(seconds * 1e6));
  const range = [Number(shot.asset_version), end, start];
  const transcript = db
    .prepare(
      "SELECT start_us AS startUs,end_us AS endUs,substr(text,1,320) AS text,language FROM transcripts WHERE asset_version=? AND start_us<? AND end_us>? ORDER BY start_us,id LIMIT ?",
    )
    .all(...range, transcriptLimit + 1);
  const audioEvents = db
    .prepare(
      "SELECT start_us AS startUs,end_us AS endUs,kind,level_db AS levelDb FROM audio_events WHERE asset_version=? AND start_us<? AND end_us>? ORDER BY start_us,id LIMIT ?",
    )
    .all(...range, audioLimit + 1);
  const factors = Object.fromEntries(
    Object.entries({
      speech: "speech",
      sound: "sound",
      motion: "motion_factor",
      length: "length_factor",
      variety: "variety_factor",
      director: "director_factor",
    }).map(([name, column]) => [
      name,
      { value: shot[column], contribution: shot[name + "_points"] },
    ]),
  );
  return {
    shot: id,
    file: String(shot.file),
    startUs: Number(shot.start_us),
    endUs: Number(shot.end_us),
    score: shot.score,
    factors,
    unavailable:
      shot.unavailable_json === null
        ? null
        : z.array(z.string()).parse(JSON.parse(String(shot.unavailable_json))),
    tags: shotTags(db, id),
    evidenceWindow: {
      startUs: start,
      endUs: end,
      nextStartUs: end < endUs ? end : null,
      transcriptCapped: transcript.length > transcriptLimit,
      audioCapped: audioEvents.length > audioLimit,
    },
    transcript: transcript.slice(0, transcriptLimit),
    audioEvents: audioEvents.slice(0, audioLimit),
    keyframes: existingKeyframes(db, context.root, id),
  };
}
type DescribeResult =
  ({ ok: true } & ReturnType<typeof describeShot>) | ToolFailure;
class DescribeTool implements Tool<Input, DescribeResult> {
  readonly sharesExcerpts = true;
  readonly name = "describe";
  readonly description =
    "Read one bounded window of shot evidence and the shot score breakdown";
  readonly inputSchema = evidenceSchema;
  async run(
    input: EvidenceInput,
    context: ProjectContext,
  ): Promise<DescribeResult> {
    return withShotIndex(context, (db) => describeShot(db, context, input));
  }
}
const framesSchema = schema
  .partial()
  .extend({
    file: z.string().trim().min(1).optional(),
    count: z.int().min(1).max(maxSamples).optional(),
    startUs: z.int().nonnegative().optional(),
    endUs: z.int().positive().optional(),
  })
  .refine(
    ({ shot, file }) => (shot === undefined) !== (file === undefined),
    "Supply either a shot ID or an indexed project-relative file.",
  )
  .refine(
    ({ file, startUs, endUs }) =>
      startUs === undefined && endUs === undefined
        ? file === undefined
        : startUs !== undefined && endUs !== undefined && startUs < endUs,
    "Supply both range bounds with start before end. File requests require a range.",
  );
type FramesResult =
  | { ok: true; shot: number; keyframes: string[] }
  | ({ ok: true } & Awaited<ReturnType<typeof sampleKeyframes>>)
  | ToolFailure;
class KeyframesTool implements Tool<SampleRequest, FramesResult> {
  readonly sharesExcerpts = true;
  readonly name = "keyframes";
  readonly description =
    "Get the cached midpoint still, or sample up to 12 timestamped stills across a shot or source range. Narrow the bounds to zoom in.";
  readonly inputSchema = framesSchema;
  async run(
    input: SampleRequest,
    context: ProjectContext,
  ): Promise<FramesResult> {
    if (
      input.file !== undefined ||
      input.count !== undefined ||
      input.startUs !== undefined
    )
      return withShotIndex(context, (db) =>
        sampleKeyframes(db, context, input),
      );
    const shot = input.shot!;
    return withShotIndex(
      context,
      async (db) => {
        const row = lookupShot(db, shot);
        const paths = await ensureKeyframe(
          db,
          context.metadataDirectory,
          Number(row.asset_version),
          shot,
          Number(row.start_us),
          Number(row.end_us),
          context.execution?.signal,
        );
        return { shot, keyframes: paths };
      },
      true,
    );
  }
}
export function registerShotDetailsTools(registry: ToolRegistry): void {
  registry.register(new DescribeTool(), {
    text: resultLines,
    cli: {
      usage: "--shot <id> [--at-us N] [--seconds N]",
      options: {
        ...cli.options,
        "at-us": { type: "string" },
        seconds: { type: "string" },
      },
      input(positionals, values) {
        return {
          ...cli.input(positionals, values),
          ...(values["at-us"] !== undefined && {
            atUs: Number(values["at-us"]),
          }),
          ...(values.seconds !== undefined && {
            seconds: Number(values.seconds),
          }),
        };
      },
    },
  });
  registry.register(new KeyframesTool(), {
    text: resultLines,
    cli: {
      usage: "(--shot ID | --file PATH) [--count N] [--start-us N --end-us N]",
      options: {
        ...cli.options,
        file: { type: "string" },
        count: { type: "string" },
        "start-us": { type: "string" },
        "end-us": { type: "string" },
      },
      input(positionals, values) {
        if (positionals.length)
          throw new ToolRegistryError("Use --shot or --file.");
        return {
          ...(values.shot !== undefined && { shot: Number(values.shot) }),
          ...(values.file !== undefined && { file: values.file }),
          ...(values.count !== undefined && { count: Number(values.count) }),
          ...(values["start-us"] !== undefined && {
            startUs: Number(values["start-us"]),
          }),
          ...(values["end-us"] !== undefined && {
            endUs: Number(values["end-us"]),
          }),
        };
      },
    },
  });
}
