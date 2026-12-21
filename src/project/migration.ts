import { randomUUID } from "node:crypto";
import { lstat, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { MediaEditError } from "../media/editing.js";
import { historyPath, relativeHistoryInput } from "./history.js";
export class ProjectMigrationError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ProjectMigrationError";
  }
}

async function directoryExists(path: string): Promise<boolean> {
  try {
    const entry = await lstat(path);
    if (!entry.isDirectory()) {
      throw new ProjectMigrationError(
        `Expected a project directory at ${path}. Move the conflicting file or link and retry.`,
      );
    }
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return false;
    throw error;
  }
}

const legacyEntry = z.discriminatedUnion("tool", [
  z.looseObject({
    tool: z.literal("trim"),
    input: z.looseObject({
      path: z.string(),
      start: z.number(),
      end: z.number(),
    }),
    output: z.string(),
  }),
  z.looseObject({
    tool: z.literal("concat"),
    input: z.looseObject({ paths: z.array(z.string()) }),
    output: z.string(),
  }),
]);
function migrateHistoryLine(root: string, line: string): string {
  let data: unknown;
  try {
    data = JSON.parse(line);
  } catch (error) {
    // Retain truncated or unrecognized records verbatim for recovery.
    if (error instanceof SyntaxError) return line;
    throw error;
  }
  const entry = legacyEntry.safeParse(data);
  if (!entry.success) return line;
  return JSON.stringify({
    ...entry.data,
    ...relativeHistoryInput(root, entry.data),
    output: historyPath(root, entry.data.output),
  });
}

async function migrateHistory(root: string, legacy: string): Promise<void> {
  const path = join(legacy, "history.jsonl");
  try {
    if (!(await lstat(path)).isFile()) return;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return;
    throw error;
  }
  const original = await readFile(path, "utf8");
  const updated = original
    .split("\n")
    .map((line) => migrateHistoryLine(root, line))
    .join("\n");
  if (updated === original) return;
  const temporary = join(legacy, `history-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, updated, { flag: "wx" });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function migrateProject(
  root: string,
  destination: string,
): Promise<void> {
  const legacy = join(root, ".agentcut");
  if (!(await directoryExists(legacy))) return;
  if (await directoryExists(destination)) {
    throw new ProjectMigrationError(
      `Both ${legacy} and ${destination} exist. Back up and reconcile the project directories before retrying.`,
    );
  }
  try {
    await migrateHistory(root, legacy);
    await rename(legacy, destination);
  } catch (cause) {
    if (cause instanceof MediaEditError) throw cause;
    throw new ProjectMigrationError(
      `Could not rename ${legacy} to ${destination}. Check folder permissions and retry.`,
      { cause },
    );
  }
}
