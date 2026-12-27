import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { openIndex, openReadIndex } from "../project/database.js";
import type { ProjectContext } from "../project/context.js";
import type { OutputLine } from "../tools/registry.js";
import type { ToolFailure } from "../tools/tool.js";

export async function withShotIndex<T extends object>(
  context: ProjectContext,
  read: (db: DatabaseSync) => T | Promise<T>,
  write = false,
): Promise<({ ok: true } & T) | ToolFailure> {
  if (context.manifest.status !== "loaded" || !context.manifest.project.privacy)
    return {
      ok: false,
      error:
        "Choose project privacy with kuleshov init --privacy local or --privacy agent --recipient <name>.",
    };
  let db: DatabaseSync | undefined;
  try {
    db = (write ? openIndex : openReadIndex)(
      join(context.metadataDirectory, "index.sqlite"),
    );
    return { ok: true, ...(await read(db)) };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    db?.close();
  }
}
export function resultLines(result: { ok: true } | ToolFailure): OutputLine[] {
  return result.ok
    ? [{ stream: "stdout", text: JSON.stringify(result, null, 2) }]
    : [{ stream: "stderr", text: result.error }];
}

export function shotTags(db: DatabaseSync, shot: number): string[] {
  return db
    .prepare("SELECT tag FROM director_tags WHERE shot=? ORDER BY tag")
    .all(shot)
    .map((row) => String(row.tag));
}
