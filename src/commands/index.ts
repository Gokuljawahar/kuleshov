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
  })
  .refine(
    (input) => !(input.status && input.resume),
    "Choose status or resume.",
  );
type Input = z.infer<typeof schema>;
type Result =
  | ({ ok: true } & JobCounts & { stages?: Record<string, JobCounts> })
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
          return { ok: true, ...jobCounts(db), stages: stageCounts(db) };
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
                  .join(""),
            },
          ]
        : [{ stream: "stderr", text: result.error }],
    cli: {
      usage: "[--status | --resume]",
      options: { status: { type: "boolean" }, resume: { type: "boolean" } },
      input(positionals, values) {
        if (positionals.length)
          throw new ToolRegistryError("Index accepts no positional arguments.");
        return values;
      },
    },
  });
}
