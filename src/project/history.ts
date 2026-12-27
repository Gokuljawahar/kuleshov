import { constants, type BigIntStats } from "node:fs";
import { lstat, mkdir, open, rm, type FileHandle } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { MediaEditError } from "../media/editing.js";
import { throwIfMediaCancelled } from "../media/media-engine.js";
import type { ProjectContext } from "./context.js";

export type HistoryInput =
  | {
      tool: "export";
      input: { revision: number; format: "otio" | "fcpxml" | "mlt" };
    }
  | { tool: "trim"; input: { path: string; start: number; end: number } }
  | { tool: "concat"; input: { paths: string[] } }
  | {
      tool: "render";
      input: { version: number; planHash: string; durationSeconds: number };
    };

export function historyPath(root: string, file: string): string {
  if (!isAbsolute(file)) return file;
  const path = relative(root, file);
  if (isAbsolute(path)) {
    throw new MediaEditError(
      "Cannot store a relative history path across volumes. Use the same drive as the project for inputs and outputs.",
    );
  }
  return path.split(sep).join("/");
}

export function relativeHistoryInput(
  root: string,
  entry: HistoryInput,
): HistoryInput {
  if (entry.tool === "render" || entry.tool === "export") return entry;
  if (entry.tool === "trim") {
    return {
      tool: entry.tool,
      input: { ...entry.input, path: historyPath(root, entry.input.path) },
    };
  }
  return {
    tool: entry.tool,
    input: {
      ...entry.input,
      paths: entry.input.paths.map((path) => historyPath(root, path)),
    },
  };
}

type HistoryRecord = (
  | HistoryInput
  | {
      tool: "render";
      input: {
        mode: "final";
        version: number;
        look: string;
        height: number;
        subtitles: string;
      };
    }
  | {
      tool: "plan" | "plan-draft" | "undo";
      input: { previous: number | null; version: number };
    }
) & { timestamp: string; output: string };

export class HistoryRollbackError extends AggregateError {
  constructor(errors: unknown[], message: string, cause: unknown) {
    super(errors, message, { cause });
    this.name = "HistoryRollbackError";
  }
}

async function acquireLock(
  path: string,
  signal?: AbortSignal,
): Promise<FileHandle> {
  const deadline = Date.now() + 5000;
  while (true) {
    throwIfMediaCancelled(signal);
    try {
      return await open(path, "wx");
    } catch (error) {
      if (!(error instanceof Error && "code" in error)) throw error;
      // Windows can briefly deny creation while the prior lock is pending deletion.
      const pendingDeletion =
        process.platform === "win32" && error.code === "EPERM";
      if (error.code !== "EEXIST" && !pendingDeletion) throw error;
      if (Date.now() >= deadline) {
        throw new MediaEditError(
          `Could not acquire the project history lock: ${path}. Retry once the other edit finishes.`,
          { cause: error },
        );
      }
      await delay(25);
    }
  }
}

async function openHistory(path: string): Promise<FileHandle> {
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.isSymbolicLink()) {
      throw new MediaEditError(`History must be a regular file: ${path}`);
    }
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT"))
      throw error;
  }
  // A read/write handle permits truncating a partial write on Windows.
  return open(path, constants.O_RDWR | constants.O_CREAT);
}

// Serialize publication and history writes so failed appends can roll back both.
export async function commitWithHistory(
  context: ProjectContext,
  entry: HistoryRecord | (() => HistoryRecord),
  verifyHistory: (stats: BigIntStats) => void,
  publish: (historyStats: BigIntStats) => Promise<() => Promise<void>>,
): Promise<void> {
  await mkdir(context.metadataDirectory, { recursive: true });
  const historyFile = join(context.metadataDirectory, "history.jsonl");
  const lockPath = join(context.metadataDirectory, "history.lock");
  const lock = await acquireLock(lockPath, context.execution?.signal);
  try {
    const history = await openHistory(historyFile);
    try {
      const historyStats = await history.stat({ bigint: true });
      verifyHistory(historyStats);
      const { size } = await history.stat();
      let separator = "";
      if (size > 0) {
        const last = Buffer.alloc(1);
        await history.read(last, 0, 1, size - 1);
        if (last[0] !== 10) separator = "\n";
      }

      throwIfMediaCancelled(context.execution?.signal);
      const rollback = await publish(historyStats);
      try {
        const line = Buffer.from(
          `${separator}${JSON.stringify(typeof entry === "function" ? entry() : entry)}\n`,
          "utf8",
        );
        let offset = 0;
        while (offset < line.length) {
          const { bytesWritten } = await history.write(
            line,
            offset,
            line.length - offset,
            size + offset,
          );
          if (bytesWritten === 0)
            throw new MediaEditError("History write made no progress.");
          offset += bytesWritten;
        }
      } catch (error) {
        const recovered = await Promise.allSettled([
          history.truncate(size),
          rollback(),
        ]);
        const failures = recovered.flatMap((result) =>
          result.status === "rejected" ? [result.reason as unknown] : [],
        );
        if (failures.length) {
          throw new HistoryRollbackError(
            [error, ...failures],
            `Could not record history or completely roll back the edit: ${historyFile}`,
            error,
          );
        }
        throw new MediaEditError(
          `Could not record edit history: ${historyFile}`,
          { cause: error },
        );
      }
    } finally {
      await history.close();
    }
  } finally {
    await lock.close();
    await rm(lockPath, { force: true });
  }
}
