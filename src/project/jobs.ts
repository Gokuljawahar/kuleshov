import type { DatabaseSync } from "node:sqlite";
import { setImmediate } from "node:timers/promises";
import { detectWhisper } from "../whisper/detect.js";
import { StageSkipped } from "../analysis/stage.js";
import { stages } from "../analysis/catalog.js";
import { dirname, join } from "node:path";
import type { MediaExecutionOptions } from "../media/media-engine.js";
import { connect, openIndex } from "./database.js";

export interface JobCounts {
  done: number;
  pending: number;
  failed: number;
  skipped: number;
}

export function jobCounts(db: DatabaseSync): JobCounts {
  const row = db
    .prepare(
      `SELECT count(*) FILTER (WHERE status='done') AS done,
    count(*) FILTER (WHERE status IN ('queued','running')) AS pending,
    count(*) FILTER (WHERE status='failed') AS failed, count(*) FILTER (WHERE status='skipped') AS skipped FROM jobs`,
    )
    .get()!;
  return {
    skipped: Number(row.skipped),
    done: Number(row.done),
    pending: Number(row.pending),
    failed: Number(row.failed),
  };
}

export function stageCounts(db?: DatabaseSync): Record<string, JobCounts> {
  const counts: Record<string, JobCounts> = Object.fromEntries(
    ["probe", ...stages.map((s) => s.name)].map((name) => [
      name,
      { done: 0, pending: 0, failed: 0, skipped: 0 },
    ]),
  );
  if (!db) return counts;
  for (const row of db
    .prepare(
      "SELECT stage,status,count(*) AS n FROM jobs GROUP BY stage,status",
    )
    .all()) {
    const bucket =
      row.status === "done" ||
      row.status === "failed" ||
      row.status === "skipped"
        ? row.status
        : "pending";
    counts[String(row.stage)]![bucket] += Number(row.n);
  }
  return counts;
}

export async function runJobs(
  directory: string,
  resume: boolean,
  options?: MediaExecutionOptions,
): Promise<JobCounts> {
  // A separate SQLite writer lock survives individual job commits and releases on process exit.
  const lock = connect(join(directory, "queue-lock.sqlite"));
  try {
    lock.exec("BEGIN IMMEDIATE");
    const db = openIndex(join(directory, "index.sqlite"));
    try {
      db.exec(
        "UPDATE jobs SET status='queued',started_at=NULL WHERE status='running'",
      );
      if (resume)
        db.exec(
          "UPDATE jobs SET status='queued',error=NULL,finished_at=NULL WHERE status='failed'",
        );
      if (resume) {
        const whisper = detectWhisper(dirname(directory));
        if (whisper.binary && whisper.model)
          db.exec(
            "UPDATE jobs SET status='queued',error=NULL,finished_at=NULL WHERE stage='transcribe' AND status='skipped'",
          );
      }
      const total = jobCounts(db).pending;
      let processed = 0;
      while (!options?.signal?.aborted) {
        const order = ["probe", ...stages.map((stage) => stage.name)];
        const job = db
          .prepare(
            `SELECT j.id,j.stage,v.id AS version,v.duration,v.fingerprint,a.path
          FROM jobs j JOIN asset_versions v ON v.id=j.asset_version JOIN assets a ON a.id=v.asset
          WHERE j.status='queued' AND NOT EXISTS (SELECT 1 FROM jobs p WHERE p.asset_version=v.id
            AND p.status NOT IN ('done','skipped') AND instr(?, ','||p.stage||',') < instr(?, ','||j.stage||','))
          ORDER BY j.id LIMIT 1`,
          )
          .get("," + order.join(",") + ",", "," + order.join(",") + ",");
        if (!job) break;
        db.prepare(
          "UPDATE jobs SET status='running',attempts=attempts+1,started_at=CURRENT_TIMESTAMP WHERE id=?",
        ).run(job.id!);
        try {
          db.exec("SAVEPOINT stage_work");
          if (job.stage !== "probe") {
            const stage = stages.find((s) => s.name === job.stage);
            if (!stage) throw new Error("Unknown job stage: " + job.stage);
            await stage.run({
              db,
              directory,
              job: Number(job.id),
              version: Number(job.version),
              source: join(dirname(directory), String(job.path)),
              fingerprint: String(job.fingerprint),
              durationUs: Math.round(Number(job.duration) * 1e6),
            });
          } else await setImmediate();
          db.prepare(
            "UPDATE jobs SET status='done',finished_at=CURRENT_TIMESTAMP WHERE id=?",
          ).run(job.id!);
          if (job.stage === "transcribe")
            db.prepare(
              "UPDATE jobs SET status='queued',finished_at=NULL WHERE asset_version=? AND stage='score' AND status='done'",
            ).run(job.version!);
          db.exec("RELEASE stage_work");
        } catch (error) {
          db.exec("ROLLBACK TO stage_work; RELEASE stage_work");
          db.prepare(
            "UPDATE jobs SET status=?,error=?,finished_at=CURRENT_TIMESTAMP WHERE id=?",
          ).run(
            error instanceof StageSkipped ? "skipped" : "failed",
            error instanceof Error ? error.message : String(error),
            job.id!,
          );
        }
        processed++;
        options?.onProgress?.({
          timeSeconds: 0,
          percent: Math.min(100, (100 * processed) / total),
        });
        await setImmediate();
      }
      return jobCounts(db);
    } finally {
      db.close();
    }
  } finally {
    lock.close();
  }
}
