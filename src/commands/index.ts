import type { DatabaseSync } from "node:sqlite";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { connect } from "../project/database.js";
import {
  jobCounts,
  runJobs,
  stageCounts,
  type JobCounts,
} from "../project/jobs.js";
import type { ProjectContext } from "../project/context.js";
import type { Tool, ToolFailure } from "../tools/tool.js";
import { ToolRegistryError, type ToolRegistry } from "../tools/registry.js";

const schema = z
  .strictObject({
    status: z.boolean().optional(),
    resume: z.boolean().optional(),
    momentPass: z.boolean().optional(),
  })
  .refine(
    (input) => !(input.status && (input.resume || input.momentPass)),
    "Choose status or resume.",
  );
type Input = z.infer<typeof schema>;
interface IndexSection {
  file: string;
  stage: string;
  throughUs: number;
}

function partialSections(db: DatabaseSync): IndexSection[] {
  const tables = db
    .prepare(
      `SELECT count(*) AS n FROM sqlite_schema
    WHERE type='table' AND name IN ('audio_checkpoints','motion_checkpoints','transcript_checkpoints')`,
    )
    .get();
  if (tables?.n !== 3) return [];
  return db
    .prepare(
      `WITH checkpoints AS (
    SELECT asset_version,through_us,'audio' AS stage FROM audio_checkpoints
    UNION ALL SELECT asset_version,through_us,'motion' FROM motion_checkpoints
    UNION ALL SELECT asset_version,through_us,'transcribe' FROM transcript_checkpoints
  )
  SELECT a.path,c.stage,c.through_us FROM checkpoints c
    JOIN asset_versions v ON v.id=c.asset_version JOIN assets a ON a.id=v.asset
    JOIN jobs j ON j.asset_version=c.asset_version AND j.stage=c.stage
  WHERE j.status IN ('queued','running','failed')
    AND v.id=(SELECT max(id) FROM asset_versions WHERE asset=a.id)
  ORDER BY a.path,c.stage`,
    )
    .all()
    .map((row) => ({
      file: String(row.path),
      stage: String(row.stage),
      throughUs: Number(row.through_us),
    }));
}

type Result =
  | ({ ok: true } & JobCounts & {
        stages?: Record<string, JobCounts>;
        sections?: IndexSection[];
      })
  | ToolFailure;

class IndexTool implements Tool<Input, Result> {
  readonly name = "index";
  readonly description = "Run queued indexing jobs or report their status";
  readonly inputSchema = schema;

  async run(input: Input, context: ProjectContext): Promise<Result> {
    const path = join(context.metadataDirectory, "index.sqlite");
    try {
      try {
        await stat(path);
      } catch (error) {
        if (!(
          error instanceof Error &&
          "code" in error &&
          error.code === "ENOENT"
        ))
          throw error;
        if (input.status)
          return {
            ok: true,
            done: 0,
            pending: 0,
            failed: 0,
            skipped: 0,
            stages: stageCounts(),
          };
        throw new Error("Run init to create the project index.", {
          cause: error,
        });
      }
      if (input.status) {
        const db = connect(path, true);
        try {
          const sections = partialSections(db);
          return {
            ok: true,
            ...jobCounts(db),
            stages: stageCounts(db),
            ...(sections.length && { sections }),
          };
        } finally {
          db.close();
        }
      }
      return {
        ok: true,
        ...(await runJobs(
          context.metadataDirectory,
          !!input.resume,
          context.execution,
          input.momentPass,
        )),
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}

export function registerIndexTool(registry: ToolRegistry): void {
  registry.register(new IndexTool(), {
    text: (result) =>
      result.ok
        ? [
            {
              stream: "stdout",
              text:
                `Done: ${result.done}, pending: ${result.pending}, failed: ${result.failed}, skipped: ${result.skipped}` +
                Object.entries(result.stages ?? {})
                  .map(
                    ([name, c]) =>
                      `\n${name}: ${c.done} done, ${c.pending} pending, ${c.failed} failed, ${c.skipped} skipped`,
                  )
                  .join("") +
                (result.sections ?? [])
                  .map(
                    ({ file, stage, throughUs }) =>
                      `\n${file}: ${stage} searchable through ${(throughUs / 1e6).toFixed(1)} s`,
                  )
                  .join(""),
            },
          ]
        : [{ stream: "stderr", text: result.error }],
    cli: {
      usage: "[--status | [--resume] [--moment-pass]]",
      options: {
        status: { type: "boolean" },
        resume: { type: "boolean" },
        "moment-pass": { type: "boolean" },
      },
      input(positionals, values) {
        if (positionals.length)
          throw new ToolRegistryError("Index accepts no positional arguments.");
        return {
          status: values.status,
          resume: values.resume,
          momentPass: values["moment-pass"],
        };
      },
    },
  });
}
