import { z } from "zod";
import type { DatabaseSync } from "node:sqlite";
import type { ProjectContext } from "../project/context.js";
import { ToolRegistryError, type ToolRegistry } from "../tools/registry.js";
import type { Tool, ToolFailure } from "../tools/tool.js";
import { ensureKeyframe, existingKeyframes } from "../analysis/keyframes.js";
import { resultLines, shotTags, withShotIndex } from "./retrieval.js";

const schema = z.strictObject({ shot: z.number().int().positive() });
type Input = z.infer<typeof schema>;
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
function describeShot(db: DatabaseSync, context: ProjectContext, id: number) {
  const shot = lookupShot(db, id);
  const range = [
    Number(shot.asset_version),
    Number(shot.end_us),
    Number(shot.start_us),
  ];
  const transcript = db
    .prepare(
      "SELECT start_us AS startUs,end_us AS endUs,text FROM transcripts WHERE asset_version=? AND start_us<? AND end_us>? ORDER BY start_us,id",
    )
    .all(...range);
  const audioEvents = db
    .prepare(
      "SELECT start_us AS startUs,end_us AS endUs,kind,level_db AS levelDb FROM audio_events WHERE asset_version=? AND start_us<? AND end_us>? ORDER BY start_us,id",
    )
    .all(...range);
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
    transcript,
    audioEvents,
    keyframes: existingKeyframes(db, context.root, id),
  };
}
type DescribeResult =
  ({ ok: true } & ReturnType<typeof describeShot>) | ToolFailure;
class DescribeTool implements Tool<Input, DescribeResult> {
  readonly sharesExcerpts = true;
  readonly name = "describe";
  readonly description =
    "Read the stored evidence and score breakdown for one shot";
  readonly inputSchema = schema;
  async run({ shot }: Input, context: ProjectContext): Promise<DescribeResult> {
    return withShotIndex(context, (db) => describeShot(db, context, shot));
  }
}
type FramesResult =
  { ok: true; shot: number; keyframes: string[] } | ToolFailure;
class KeyframesTool implements Tool<Input, FramesResult> {
  readonly sharesExcerpts = true;
  readonly name = "keyframes";
  readonly description = "Get the cached representative still for a shot";
  readonly inputSchema = schema;
  async run({ shot }: Input, context: ProjectContext): Promise<FramesResult> {
    return withShotIndex(context, async (db) => {
      db.exec("BEGIN IMMEDIATE");
      const row = lookupShot(db, shot);
      const paths = await ensureKeyframe(
        db,
        context.metadataDirectory,
        Number(row.asset_version),
        shot,
        Number(row.start_us),
        Number(row.end_us),
      );
      db.exec("COMMIT");
      return { shot, keyframes: paths };
    });
  }
}
export function registerShotDetailsTools(registry: ToolRegistry): void {
  registry.register(new DescribeTool(), { cli, text: resultLines });
  registry.register(new KeyframesTool(), { cli, text: resultLines });
}
