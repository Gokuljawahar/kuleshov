import type { DatabaseSync } from "node:sqlite";
import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { runFfmpeg } from "../ffmpeg/runner.js";

export interface StageContext {
  db: DatabaseSync;
  directory: string;
  job: number;
  version: number;
  source: string;
  fingerprint: string;
  durationUs: number;
}

export class StageSkipped extends Error {}

export interface Stage {
  name: string;
  migration: string;
  run(context: StageContext): Promise<void>;
}

export function proxyPath(context: StageContext): string {
  return join(context.directory, "cache", "proxies", context.version + ".mp4");
}

export async function renderArtifact(
  context: Pick<StageContext, "directory" | "db" | "job">,
  kind: string,
  relative: string,
  args: string[],
): Promise<number> {
  const path = join(dirname(context.directory), relative);
  await mkdir(dirname(path), { recursive: true });
  const temporary = path + ".partial" + extname(path);
  try {
    await runFfmpeg(["-nostdin", "-y", "-v", "error", ...args, temporary]);
    if (!(await stat(temporary)).size)
      throw new Error("Empty artifact: " + relative);
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(temporary)) hash.update(chunk);
    await rename(temporary, path);
    return Number(
      context.db
        .prepare(
          "INSERT INTO artifacts(job,kind,path,checksum) VALUES (?,?,?,?)",
        )
        .run(context.job, kind, relative, hash.digest("hex")).lastInsertRowid,
    );
  } finally {
    await rm(temporary, { force: true });
  }
}
