import type { DatabaseSync } from "node:sqlite";
import { setImmediate } from "node:timers/promises";
import { detectWhisper } from "../whisper/detect.js";
import { StageSkipped } from "../analysis/stage.js";
import { stages } from "../analysis/catalog.js";
import { basename, dirname, join } from "node:path";
import type { MediaExecutionOptions } from "../media/media-engine.js";
import { connect, openIndex } from "./database.js";

const stageLabels: Record<string, string> = {
  probe: "Reading media metadata",
  proxy: "Generating proxy",
  shots: "Detecting shots",
  keyframes: "Extracting keyframes",
  audio: "Analyzing audio",
  motion: "Analyzing motion",
  transcribe: "Transcribing audio",
  score: "Ranking shots",
};

export interface JobCounts {
  done: number;
  pending: number;
  failed: number;
  skipped: number;
}

export function jobCounts(
  db: DatabaseSync,
  stageFilter: string | null = null,
): JobCounts {
  const row = db
    .prepare(
      `SELECT count(*) FILTER (WHERE status='done') AS done,
    count(*) FILTER (WHERE status IN ('queued','running')) AS pending,
    count(*) FILTER (WHERE status='failed') AS failed, count(*) FILTER (WHERE status='skipped') AS skipped FROM jobs
    WHERE $stages IS NULL OR instr($stages, ','||stage||',')>0`,
    )
    .get({ $stages: stageFilter })!;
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
  momentPass = false,
): Promise<JobCounts> {
  // A separate SQLite writer lock survives individual job commits and releases on process exit.
  const lock = connect(join(directory, "queue-lock.sqlite"));
  try {
    lock.exec("BEGIN IMMEDIATE");
    const db = openIndex(join(directory, "index.sqlite"));
    try {
      const order = momentPass
        ? ["probe", "proxy", "shots", "audio", "motion"]
        : ["probe", ...stages.map((stage) => stage.name)];
      const stageList = "," + order.join(",") + ",";
      const stageFilter = momentPass ? stageList : null;
      db.exec(
        "UPDATE jobs SET status='queued',started_at=NULL WHERE status='running'",
      );
      if (resume)
        db.prepare(
          `UPDATE jobs SET status='queued',error=NULL,finished_at=NULL
            WHERE status='failed' AND ($filter IS NULL OR instr($filter, ','||stage||',')>0)`,
        ).run({ $filter: stageFilter });
      if (resume && !momentPass) {
        const whisper = detectWhisper(dirname(directory));
        if (whisper.binary && whisper.model)
          db.prepare(
            `UPDATE jobs SET status='queued',error=NULL,finished_at=NULL
            WHERE stage='transcribe' AND (
              status='skipped' OR (
                status='done'
                AND asset_version IN (SELECT max(id) FROM asset_versions GROUP BY asset)
                AND EXISTS (
                  SELECT 1 FROM transcripts WHERE transcripts.asset_version=jobs.asset_version AND model<>?
                )
              )
            )`,
          ).run(basename(whisper.model));
      }
      const report = (
        stage: string,
        file?: string,
        stagePercent?: number,
      ): void => {
        const { done, failed, skipped, pending } = counts;
        const processed = done + failed + skipped;
        const total = processed + pending;
        options?.onProgress?.({
          timeSeconds: 0,
          percent: total ? (processed / total) * 100 : 0,
          stage,
          stagePercent,
          detail: [`${processed}/${total} jobs processed`, file]
            .filter(Boolean)
            .join(" | "),
        });
      };
      let counts = jobCounts(db, stageFilter);
      let started = false;
      while (!options?.signal?.aborted) {
        const job = db
          .prepare(
            `SELECT j.id,j.stage,v.id AS version,v.duration,v.fingerprint,a.path
          FROM jobs j JOIN asset_versions v ON v.id=j.asset_version JOIN assets a ON a.id=v.asset
          WHERE j.status='queued' AND ($filter IS NULL OR instr($filter, ','||j.stage||',')>0)
          AND NOT EXISTS (SELECT 1 FROM jobs p WHERE p.asset_version=v.id
            AND p.status NOT IN ('done','skipped') AND instr($order, ','||p.stage||',') > 0
            AND instr($order, ','||p.stage||',') < instr($order, ','||j.stage||','))
          ORDER BY j.id LIMIT 1`,
          )
          .get({ $filter: stageFilter, $order: stageList });
        if (!job) break;
        db.prepare(
          "UPDATE jobs SET status='running',attempts=attempts+1,started_at=CURRENT_TIMESTAMP WHERE id=?",
        ).run(job.id!);
        started = true;
        const stageName = String(job.stage);
        const label = stageLabels[stageName] ?? stageName;
        const file = String(job.path);
        report(label, file);
        const stage = stages.find((candidate) => candidate.name === stageName);
        const atomic = !stage?.incremental;
        try {
          if (atomic) db.exec("SAVEPOINT stage_work");
          if (stage) {
            await stage.run({
              db,
              directory,
              job: Number(job.id),
              version: Number(job.version),
              source: join(dirname(directory), String(job.path)),
              fingerprint: String(job.fingerprint),
              durationUs: Math.round(Number(job.duration) * 1e6),
              momentPass,
              signal: options?.signal,
              onProgress: options?.onProgress
                ? (percent) => report(label, file, percent)
                : undefined,
            });
          } else if (stageName === "probe") await setImmediate();
          else throw new Error("Unknown job stage: " + stageName);
          db.prepare(
            "UPDATE jobs SET status='done',finished_at=CURRENT_TIMESTAMP WHERE id=?",
          ).run(job.id!);
          if (job.stage === "transcribe")
            db.prepare(
              "UPDATE jobs SET status='queued',finished_at=NULL WHERE asset_version=? AND stage='score' AND status='done'",
            ).run(job.version!);
          if (atomic) db.exec("RELEASE stage_work");
        } catch (error) {
          if (atomic) db.exec("ROLLBACK TO stage_work; RELEASE stage_work");
          db.prepare(
            "UPDATE jobs SET status=?,error=?,finished_at=CURRENT_TIMESTAMP WHERE id=?",
          ).run(
            !atomic && options?.signal?.aborted
              ? "queued"
              : error instanceof StageSkipped
                ? "skipped"
                : "failed",
            error instanceof Error ? error.message : String(error),
            job.id!,
          );
        }
        counts = jobCounts(db, stageFilter);
        await setImmediate();
      }
      if (started)
        report(
          options?.signal?.aborted
            ? "Indexing interrupted"
            : counts.pending || counts.failed
              ? "Indexing needs attention"
              : momentPass
                ? "Moment pass finished"
                : "Indexing finished",
        );
      return momentPass ? jobCounts(db) : counts;
    } finally {
      db.close();
    }
  } finally {
    lock.close();
  }
}
