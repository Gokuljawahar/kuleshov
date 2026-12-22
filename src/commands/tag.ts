import { z } from "zod";
import { join } from "node:path";
import type { ProjectContext } from "../project/context.js";
import type { Tool, ToolFailure } from "../tools/tool.js";
import type { ToolRegistry } from "../tools/registry.js";
import { ToolRegistryError } from "../tools/registry.js";
import { connect } from "../project/database.js";
import { recomputeShot } from "../analysis/score.js";
const schema = z.strictObject({
  shot: z.number().int().positive(),
  tag: z.enum(["keep", "avoid", "favorite", "laugh"]),
  action: z.enum(["add", "remove"]),
});
type Input = z.infer<typeof schema>;
type Result =
  | { ok: true; shot: number; tags: string[]; score: number | null }
  | ToolFailure;
class TagTool implements Tool<Input, Result> {
  readonly name = "tag";
  readonly description = "Add or remove a director tag on a shot";
  readonly inputSchema = schema;
  async run(input: Input, context: ProjectContext): Promise<Result> {
    const db = connect(join(context.metadataDirectory, "index.sqlite"));
    try {
      db.exec("BEGIN IMMEDIATE");
      if (!db.prepare("SELECT id FROM shots WHERE id=?").get(input.shot))
        throw new Error("Unknown shot ID: " + input.shot);
      if (input.action === "add" && ["keep", "avoid"].includes(input.tag)) {
        const conflict = input.tag === "keep" ? "avoid" : "keep";
        if (
          db
            .prepare("SELECT 1 FROM director_tags WHERE shot=? AND tag=?")
            .get(input.shot, conflict)
        )
          throw new Error(
            "A shot cannot have both keep and avoid tags. Remove the conflicting tag first.",
          );
      }
      if (input.action === "add")
        db.prepare(
          "INSERT INTO director_tags(shot,tag) VALUES (?,?) ON CONFLICT DO NOTHING",
        ).run(input.shot, input.tag);
      else
        db.prepare("DELETE FROM director_tags WHERE shot=? AND tag=?").run(
          input.shot,
          input.tag,
        );
      await recomputeShot(db, context.root, input.shot);
      const refreshed = db
        .prepare("SELECT score FROM shots WHERE id=?")
        .get(input.shot);
      const tags = db
        .prepare("SELECT tag FROM director_tags WHERE shot=? ORDER BY tag")
        .all(input.shot)
        .map((row) => String(row.tag));
      db.exec("COMMIT");
      return {
        ok: true,
        shot: input.shot,
        tags,
        score:
          refreshed?.score === null || refreshed?.score === undefined
            ? null
            : Number(refreshed.score),
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    } finally {
      db.close();
    }
  }
}
export function registerTagTool(registry: ToolRegistry): void {
  registry.register(new TagTool(), {
    text: (result) =>
      result.ok
        ? [
            {
              stream: "stdout",
              text: `Shot ${result.shot}: ${result.tags.join(", ")} (score ${result.score ?? "unavailable"})`,
            },
          ]
        : [{ stream: "stderr", text: result.error }],
    cli: {
      usage: "--shot <id> --tag keep|avoid|favorite|laugh --action add|remove",
      options: {
        shot: { type: "string" },
        tag: { type: "string" },
        action: { type: "string" },
      },
      input(positionals, values) {
        if (
          positionals.length ||
          values.shot === undefined ||
          values.tag === undefined ||
          values.action === undefined
        )
          throw new ToolRegistryError(
            "Tag requires --shot, --tag and --action.",
          );
        return { ...values, shot: Number(values.shot) };
      },
    },
  });
}
