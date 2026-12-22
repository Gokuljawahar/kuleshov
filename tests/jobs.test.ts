import { expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openIndex } from "../src/project/database.js";
import { runJobs } from "../src/project/jobs.js";

it("recovers running jobs, finishes the active job on cancellation and skips done jobs on resume", async () => {
  const dir = await mkdtemp(join(tmpdir(), "queue-"));
  const db = openIndex(join(dir, "index.sqlite"));
  try {
    db.exec(`INSERT INTO assets(path) VALUES ('a');
      INSERT INTO asset_versions(asset,fingerprint,size,mtime) VALUES (1,'a',1,1),(1,'b',1,1),(1,'c',1,1);
      INSERT INTO jobs(asset_version,stage,status,attempts) VALUES
        (1,'probe','done',1),(2,'probe','running',1),(3,'probe','queued',0); DELETE FROM jobs WHERE stage!='probe'`);
    const controller = new AbortController();
    expect(
      await runJobs(dir, false, {
        signal: controller.signal,
        onProgress: () => controller.abort(),
      }),
    ).toEqual({ done: 2, pending: 1, skipped: 0, failed: 0 });
    expect(await runJobs(dir, true)).toEqual({
      done: 3,
      pending: 0,
      skipped: 0,
      failed: 0,
    });
    expect(
      db
        .prepare("SELECT attempts FROM jobs ORDER BY id")
        .all()
        .map((r) => r.attempts),
    ).toEqual([1, 2, 1]);
  } finally {
    db.close();
    await rm(dir, { recursive: true, force: true });
  }
});
