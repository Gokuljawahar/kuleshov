import type { DatabaseSync } from "node:sqlite";
import { setImmediate } from "node:timers/promises";
import { join } from "node:path";
import type { MediaExecutionOptions } from "../media/media-engine.js";
import { connect, openIndex } from "./database.js";

export interface JobCounts { done: number; pending: number; failed: number }

export function jobCounts(db: DatabaseSync): JobCounts {
  const row = db.prepare(`SELECT count(*) FILTER (WHERE status='done') AS done,
    count(*) FILTER (WHERE status IN ('queued','running')) AS pending,
    count(*) FILTER (WHERE status='failed') AS failed FROM jobs`).get()!;
  return { done: Number(row.done), pending: Number(row.pending), failed: Number(row.failed) };
}

export async function runJobs(
  directory: string, resume: boolean, options?: MediaExecutionOptions,
): Promise<JobCounts> {
  // A separate SQLite writer lock survives individual job commits and releases on process exit.
  const lock = connect(join(directory, "queue-lock.sqlite"));
  try {
    lock.exec("BEGIN IMMEDIATE");
    const db = openIndex(join(directory, "index.sqlite"));
    try {
      db.exec("UPDATE jobs SET status='queued',started_at=NULL WHERE status='running'");
      if (resume) db.exec("UPDATE jobs SET status='queued',error=NULL,finished_at=NULL WHERE status='failed'");
      const total = jobCounts(db).pending;
      let processed = 0;
      while (!options?.signal?.aborted) {
        const job = db.prepare("SELECT id,stage FROM jobs WHERE status='queued' ORDER BY id LIMIT 1").get();
        if (!job) break;
        db.prepare("UPDATE jobs SET status='running',attempts=attempts+1,started_at=CURRENT_TIMESTAMP WHERE id=?").run(job.id!);
        try {
          if (job.stage !== "probe") throw new Error(`Unknown job stage: ${job.stage}`);
          await setImmediate(); // The probe stage has no media work yet.
          db.prepare("UPDATE jobs SET status='done',finished_at=CURRENT_TIMESTAMP WHERE id=?").run(job.id!);
        } catch (error) {
          db.prepare("UPDATE jobs SET status='failed',error=?,finished_at=CURRENT_TIMESTAMP WHERE id=?")
            .run(error instanceof Error ? error.message : String(error), job.id!);
        }
        processed++;
        options?.onProgress?.({ timeSeconds: 0, percent: Math.min(100, 100 * processed / total) });
        await setImmediate();
      }
      return jobCounts(db);
    } finally { db.close(); }
  } finally { lock.close(); }
}
