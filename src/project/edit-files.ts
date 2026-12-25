import { constants, type BigIntStats } from "node:fs";
import {
  copyFile,
  link,
  lstat,
  mkdir,
  mkdtemp,
  realpath,
  rename,
  rm,
  stat,
} from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { z } from "zod";
import { MediaEditError } from "../media/editing.js";
import { throwIfMediaCancelled } from "../media/media-engine.js";
import type { ConfirmationRequired } from "../tools/tool.js";
import type { ProjectContext } from "./context.js";
import {
  commitWithHistory,
  historyPath,
  relativeHistoryInput,
  HistoryRollbackError,
  type HistoryInput,
} from "./history.js";

export interface SourceFile {
  path: string;
  canonicalPath: string;
  stats: BigIntStats;
}

export function sameIdentity(a: BigIntStats, b: BigIntStats): boolean {
  return a.ino !== 0n && a.ino === b.ino && a.dev === b.dev;
}

function samePath(a: string, b: string): boolean {
  return process.platform === "win32"
    ? a.toLowerCase() === b.toLowerCase()
    : a === b;
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

async function inspectFile(path: string): Promise<SourceFile | undefined> {
  try {
    return {
      path,
      canonicalPath: await realpath(path),
      stats: await stat(path, { bigint: true }),
    };
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw error;
  }
}

export async function resolveSource(
  context: ProjectContext,
  filename: string,
): Promise<SourceFile> {
  const path = resolve(context.root, filename);
  const source = await inspectFile(path);
  if (!source) throw new MediaEditError(`Input file not found: ${filename}`);
  if (!source.stats.isFile())
    throw new MediaEditError(`Input must be a regular video file: ${filename}`);
  return source;
}

export async function protectedSources(
  context: ProjectContext,
  sources: SourceFile[],
): Promise<SourceFile[]> {
  const result = [...sources];
  if (context.manifest.status === "loaded") {
    for (const video of context.manifest.project.videos) {
      if (
        typeof video !== "object" ||
        video === null ||
        !("path" in video) ||
        typeof video.path !== "string"
      )
        continue;
      const path = resolve(context.root, video.path);
      if (result.some((source) => samePath(source.path, path))) continue;
      const source = await inspectFile(path);
      if (source?.stats.isFile()) result.push(source);
    }
  }
  return result;
}

async function checkOutput(
  output: string,
  sources: SourceFile[],
): Promise<SourceFile | undefined> {
  if (
    sources.some(
      (source) =>
        samePath(output, source.path) || samePath(output, source.canonicalPath),
    )
  ) {
    throw new MediaEditError(
      `Output would overwrite source footage: ${output}`,
    );
  }
  const existing = await inspectFile(output);
  if (
    existing &&
    sources.some(
      (source) =>
        sameIdentity(existing.stats, source.stats) ||
        samePath(existing.canonicalPath, source.canonicalPath),
    )
  ) {
    throw new MediaEditError(
      `Output would overwrite source footage: ${output}`,
    );
  }
  let entry: BigIntStats | undefined;
  try {
    entry = await lstat(output, { bigint: true });
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  if (!entry) return undefined;
  if (!entry.isFile() || entry.isSymbolicLink()) {
    throw new MediaEditError(`Output must be a regular file: ${output}`);
  }
  return existing;
}

const indexedDuration = z.object({
  path: z.string(),
  durationSeconds: z.number().nonnegative(),
});

function sourceMinutes(
  context: ProjectContext,
  history: HistoryInput,
): number | null {
  if (history.tool === "render") return history.input.durationSeconds / 60;
  if (history.tool === "export") return 0;
  if (history.tool === "trim")
    return (history.input.end - history.input.start) / 60;
  if (context.manifest.status !== "loaded") return null;

  const durations = new Map<string, number>();
  for (const video of context.manifest.project.videos) {
    const entry = indexedDuration.safeParse(video);
    if (entry.success) {
      const { path, durationSeconds } = entry.data;
      durations.set(resolve(context.root, path), durationSeconds);
    }
  }
  let seconds = 0;
  for (const path of history.input.paths) {
    const duration = durations.get(path);
    if (duration === undefined) return null;
    seconds += duration;
  }
  return seconds / 60;
}

const overwriteMessage =
  "Output already exists. Use --confirm and --force to overwrite it.";

export async function exclusiveCopy(
  source: string,
  destination: string,
): Promise<void> {
  try {
    await link(source, destination);
  } catch (error) {
    if (!(
      error instanceof Error &&
      "code" in error &&
      ["EXDEV", "EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"].includes(
        String(error.code),
      )
    )) {
      throw error;
    }
    await copyFile(source, destination, constants.COPYFILE_EXCL);
  }
}

async function publishOutput(
  staged: string,
  output: string,
  backup: string,
  existing: SourceFile | undefined,
): Promise<() => Promise<void>> {
  if (existing) {
    await exclusiveCopy(output, backup);
    await rename(staged, output);
  } else {
    try {
      await exclusiveCopy(staged, output);
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "EEXIST"
      ) {
        throw new MediaEditError(overwriteMessage, { cause: error });
      }
      throw error;
    }
  }
  const published = await stat(output, { bigint: true });
  return async () => {
    const current = await stat(output, { bigint: true });
    if (!sameIdentity(published, current)) {
      throw new MediaEditError(
        `Output changed while recording history: ${output}`,
      );
    }
    if (existing) await rename(backup, output);
    else await rm(output);
  };
}

export async function stageEdit<T extends object>(
  context: ProjectContext,
  sources: SourceFile[],
  filename: string,
  { confirm, force }: { confirm?: boolean; force: boolean },
  history: HistoryInput,
  render: (output: string) => Promise<T>,
): Promise<({ ok: true; output: string } & T) | ConfirmationRequired> {
  const output = resolve(context.root, filename);
  if (!extname(output))
    throw new MediaEditError(
      "Output filename must include a video extension, such as .mp4.",
    );
  const protectedFiles = await protectedSources(context, sources);
  const original = await checkOutput(output, protectedFiles);
  if (original && confirm !== true) {
    return {
      ok: false,
      status: "confirmation_required",
      error: overwriteMessage,
      estimate: {
        destination: output,
        sourceMinutes: sourceMinutes(context, history),
        wallTimeSeconds: null,
        temporaryBytes: null,
        outputBytes: null,
        fees: "None (local FFmpeg)",
      },
    };
  }
  if (original && !force) throw new MediaEditError(overwriteMessage);
  const record = {
    ...relativeHistoryInput(context.root, history),
    output: historyPath(context.root, output),
  };
  const parent = dirname(output);
  await mkdir(parent, { recursive: true });
  const temporaryDirectory = await mkdtemp(join(parent, ".kuleshov-"));
  const staged = join(temporaryDirectory, `render${extname(output)}`);
  let retainRecoveryFiles = false;
  try {
    throwIfMediaCancelled(context.execution?.signal);
    const result = await render(staged);
    const rendered = await stat(staged);
    if (!rendered.isFile() || rendered.size === 0) {
      throw new MediaEditError(
        `The edit did not create a usable output: ${basename(output)}`,
      );
    }
    await commitWithHistory(
      context,
      {
        timestamp: new Date().toISOString(),
        ...record,
        ...(history.tool === "render" && { preview: result }),
      },
      (stats) => {
        if (
          protectedFiles.some((source) => sameIdentity(stats, source.stats))
        ) {
          throw new MediaEditError("History file aliases source footage.");
        }
      },
      async (historyStats) => {
        const existing = await checkOutput(output, protectedFiles);
        if (existing && !original) throw new MediaEditError(overwriteMessage);
        if (existing && sameIdentity(existing.stats, historyStats)) {
          throw new MediaEditError(
            "Output would overwrite the project history.",
          );
        }
        return publishOutput(
          staged,
          output,
          join(temporaryDirectory, "previous"),
          existing,
        );
      },
    );
    return { ok: true, ...result, output };
  } catch (error) {
    if (error instanceof HistoryRollbackError) {
      retainRecoveryFiles = true;
      throw new MediaEditError(
        `${error.message}. Recovery files retained at ${temporaryDirectory}.`,
        { cause: error },
      );
    }
    throw error;
  } finally {
    if (!retainRecoveryFiles)
      await rm(temporaryDirectory, { recursive: true, force: true });
  }
}
