import { stages } from "../analysis/catalog.js";
import { createRequire } from "node:module";
import type { DatabaseSync } from "node:sqlite";

const require = createRequire(import.meta.url);

export function connect(path: string, readOnly = false): DatabaseSync {
  const sqlite: typeof import("node:sqlite") = require("node:sqlite");
  return new sqlite.DatabaseSync(path, {
    readOnly,
    enableForeignKeyConstraints: true,
  });
}

const migrations = [
  `
  CREATE TABLE assets(id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE);
  CREATE TABLE asset_versions(id INTEGER PRIMARY KEY, asset INTEGER NOT NULL REFERENCES assets,
    fingerprint TEXT NOT NULL, size INTEGER NOT NULL, mtime REAL NOT NULL, duration REAL);
  CREATE INDEX versions_by_asset ON asset_versions(asset, id);
  CREATE TABLE streams(id INTEGER PRIMARY KEY, asset_version INTEGER NOT NULL REFERENCES asset_versions,
    codec TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL);
  CREATE TABLE jobs(id INTEGER PRIMARY KEY, asset_version INTEGER NOT NULL REFERENCES asset_versions,
    stage TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','done','failed')),
    attempts INTEGER NOT NULL DEFAULT 0, error TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    started_at TEXT, finished_at TEXT, UNIQUE(asset_version,stage));
 `,
  // Persisted version numbers are independent of the runtime queue order.
  ...["proxy", "shots", "keyframes", "audio", "motion", "transcribe", "score"]
    .map((name) => stages.find((stage) => stage.name === name)!)
    .map(
      (stage) =>
        stage.migration +
        `
  INSERT INTO jobs(asset_version,stage) SELECT id,'${stage.name}' FROM asset_versions;
  CREATE TRIGGER enqueue_${stage.name} AFTER INSERT ON jobs WHEN NEW.stage='probe' BEGIN
    INSERT INTO jobs(asset_version,stage) VALUES (NEW.asset_version,'${stage.name}');
  END;`,
    ),
  `CREATE VIRTUAL TABLE transcript_fts USING fts5(text, content='transcripts', content_rowid='id');
    INSERT INTO transcript_fts(transcript_fts) VALUES('rebuild');
    CREATE TRIGGER transcript_insert AFTER INSERT ON transcripts BEGIN
      INSERT INTO transcript_fts(rowid,text) VALUES(new.id,new.text); END;
    CREATE TRIGGER transcript_delete AFTER DELETE ON transcripts BEGIN
      INSERT INTO transcript_fts(transcript_fts,rowid,text) VALUES('delete',old.id,old.text); END;
    CREATE TRIGGER transcript_update AFTER UPDATE OF id,text ON transcripts BEGIN
      INSERT INTO transcript_fts(transcript_fts,rowid,text) VALUES('delete',old.id,old.text);
      INSERT INTO transcript_fts(rowid,text) VALUES(new.id,new.text); END;`,
  `CREATE TABLE export_artifacts(path TEXT PRIMARY KEY,plan_version INTEGER NOT NULL,look TEXT NOT NULL,subtitles TEXT NOT NULL,checksum TEXT NOT NULL);`,
  "ALTER TABLE streams ADD COLUMN color_json TEXT",
  `CREATE TABLE motion_windows(
    shot INTEGER NOT NULL REFERENCES shots(id) ON DELETE CASCADE,
    start_us INTEGER NOT NULL, peak_us INTEGER NOT NULL, peak REAL NOT NULL,
    PRIMARY KEY(shot,start_us)
  );
  UPDATE jobs SET status='queued',started_at=NULL,finished_at=NULL
    WHERE stage='motion' AND status='done'
      AND asset_version IN (SELECT max(id) FROM asset_versions GROUP BY asset);`,
  `CREATE TABLE story_passages(
    id INTEGER PRIMARY KEY, asset_version INTEGER NOT NULL REFERENCES asset_versions(id),
    start_us INTEGER NOT NULL, end_us INTEGER NOT NULL,
    beat TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('setup','payoff','context')),
    CHECK(start_us>=0 AND end_us>start_us),
    UNIQUE(asset_version,start_us,end_us,beat,role)
  );
  CREATE TABLE transcript_checkpoints(
    asset_version INTEGER PRIMARY KEY REFERENCES asset_versions(id),
    profile TEXT NOT NULL, through_us INTEGER NOT NULL CHECK(through_us>=0)
  );
  CREATE TABLE motion_checkpoints(
    asset_version INTEGER PRIMARY KEY REFERENCES asset_versions(id),
    profile TEXT NOT NULL, through_us INTEGER NOT NULL CHECK(through_us>=0)
  );
  CREATE TABLE audio_checkpoints(
    asset_version INTEGER PRIMARY KEY REFERENCES asset_versions(id),
    through_us INTEGER NOT NULL CHECK(through_us>=0)
  );`,
];

// SQLite requires rebuilding the parent table to widen its status CHECK.
function allowSkippedJobs(db: DatabaseSync): void {
  const triggers = db
    .prepare(
      "SELECT sql FROM sqlite_schema WHERE type='trigger' AND tbl_name='jobs'",
    )
    .all();
  db.exec(`CREATE TABLE jobs_new(id INTEGER PRIMARY KEY, asset_version INTEGER NOT NULL REFERENCES asset_versions,
    stage TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','done','failed','skipped')),
    attempts INTEGER NOT NULL DEFAULT 0, error TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    started_at TEXT, finished_at TEXT, UNIQUE(asset_version,stage));
    INSERT INTO jobs_new SELECT * FROM jobs;
    DROP TABLE jobs;
    ALTER TABLE jobs_new RENAME TO jobs;`);
  for (const trigger of triggers) db.exec(String(trigger.sql));
}

export function openIndex(path: string): DatabaseSync {
  const db = connect(path);
  try {
    db.exec(
      "PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS schema_version(version INTEGER PRIMARY KEY)",
    );
    const version = Number(
      db
        .prepare("SELECT coalesce(max(version),0) AS v FROM schema_version")
        .get()?.v,
    );
    if (version > migrations.length)
      throw new Error("Index requires a newer Kuleshov version.");
    for (let i = version; i < migrations.length; i++) {
      if (i === 6) allowSkippedJobs(db);
      db.exec(migrations[i]!);
      db.prepare("INSERT INTO schema_version VALUES (?)").run(i + 1);
    }
    if (
      version < migrations.length &&
      db.prepare("PRAGMA foreign_key_check").get()
    )
      throw new Error("Invalid foreign key after index migration.");
    db.exec("COMMIT; PRAGMA foreign_keys=ON");
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function openReadIndex(path: string): DatabaseSync {
  const db = connect(path, true);
  let version: number;
  try {
    db.exec("PRAGMA busy_timeout=3000");
    version = Number(
      db
        .prepare("SELECT coalesce(max(version),0) AS v FROM schema_version")
        .get()?.v,
    );
    if (version > migrations.length)
      throw new Error("Index requires a newer Kuleshov version.");
  } catch (error) {
    db.close();
    throw error;
  }
  if (version === migrations.length) return db;
  db.close();
  openIndex(path).close();
  return openReadIndex(path);
}

export function hasFts5(): boolean {
  const db = connect(":memory:");
  try {
    return !!db
      .prepare("SELECT 1 FROM pragma_module_list WHERE name = 'fts5'")
      .get();
  } finally {
    db.close();
  }
}
