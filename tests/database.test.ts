import { it, expect } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect, openIndex } from "../src/project/database.js";

it("retains job IDs, artifact links and enqueue triggers when upgrading the job status constraint", () => {
  const dir = mkdtempSync(join(tmpdir(), "v6-"));
  try {
    const path = join(dir, "index.sqlite");
    const old = connect(path);
    try {
      old.exec(`CREATE TABLE schema_version(version INTEGER PRIMARY KEY);
        INSERT INTO schema_version VALUES(6);
        CREATE TABLE streams(id INTEGER PRIMARY KEY);
        CREATE TABLE shots(id INTEGER PRIMARY KEY, motion REAL);
        CREATE TABLE asset_versions(id INTEGER PRIMARY KEY, asset INTEGER);
        INSERT INTO asset_versions(id) VALUES(1),(2);
        CREATE TABLE jobs(id INTEGER PRIMARY KEY, asset_version INTEGER REFERENCES asset_versions, stage TEXT,
          status TEXT DEFAULT 'queued' CHECK(status IN ('queued','running','done','failed')),
          attempts INTEGER DEFAULT 0,error TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,started_at TEXT,finished_at TEXT,
          UNIQUE(asset_version,stage));
        CREATE TRIGGER enqueue_proxy AFTER INSERT ON jobs WHEN NEW.stage='probe' BEGIN
          INSERT INTO jobs(asset_version,stage) VALUES(NEW.asset_version,'proxy'); END;
        INSERT INTO jobs(id,asset_version,stage,status,attempts) VALUES(22,1,'proxy','done',1);
        CREATE TABLE artifacts(job INTEGER REFERENCES jobs);
        INSERT INTO artifacts VALUES(22);`);
    } finally {
      old.close();
    }
    const db = openIndex(path);
    try {
      expect(
        db
          .prepare(
            "SELECT status,attempts FROM artifacts JOIN jobs ON jobs.id=artifacts.job",
          )
          .get(),
      ).toEqual({ status: "done", attempts: 1 });
      expect(
        db
          .prepare("SELECT count(*) AS n FROM jobs WHERE stage='transcribe'")
          .get()?.n,
      ).toBe(2);
      db.exec(
        "INSERT INTO asset_versions(id) VALUES(3); INSERT INTO jobs(asset_version,stage) VALUES(3,'probe')",
      );
      expect(
        db
          .prepare(
            "SELECT stage FROM jobs WHERE asset_version=3 ORDER BY stage",
          )
          .all()
          .map((s) => s.stage),
      ).toEqual(["probe", "proxy", "score", "transcribe"]);
      expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("migrates an empty database and preserves existing rows on reopen", () => {
  const dir = mkdtempSync(join(tmpdir(), "index-"));
  try {
    const path = join(dir, "index.sqlite");
    const db = openIndex(path);
    try {
      expect(db.prepare("PRAGMA foreign_keys").get()?.foreign_keys).toBe(1);
      db.exec("INSERT INTO assets(path) VALUES ('one.mp4')");
    } finally {
      db.close();
    }
    const reopened = openIndex(path);
    try {
      expect(
        reopened
          .prepare("SELECT min(version) AS first FROM schema_version")
          .get()?.first,
      ).toBe(1);
      expect(reopened.prepare("SELECT path FROM assets").get()?.path).toBe(
        "one.mp4",
      );
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("upgrades a version 7 index and queues scoring for previously indexed shots", () => {
  const dir = mkdtempSync(join(tmpdir(), "v7-"));
  try {
    const path = join(dir, "index.sqlite");
    const old = connect(path);
    try {
      old.exec(`CREATE TABLE schema_version(version INTEGER PRIMARY KEY);
        INSERT INTO schema_version VALUES (7);
        CREATE TABLE streams(id INTEGER PRIMARY KEY);
        CREATE TABLE transcripts(id INTEGER PRIMARY KEY,text TEXT NOT NULL);
        CREATE TABLE asset_versions(id INTEGER PRIMARY KEY, asset INTEGER);
        INSERT INTO asset_versions VALUES (4,1);
        CREATE TABLE jobs(id INTEGER PRIMARY KEY, asset_version INTEGER, stage TEXT, status TEXT DEFAULT 'queued', started_at TEXT, finished_at TEXT);
        CREATE TABLE shots(id INTEGER PRIMARY KEY, asset_version INTEGER, motion REAL);
        INSERT INTO shots VALUES (2,4,3.5);`);
    } finally {
      old.close();
    }
    const db = openIndex(path);
    try {
      expect(
        db.prepare("SELECT max(version) AS version FROM schema_version").get(),
      ).toEqual({ version: 13 });
      expect(
        db
          .prepare("SELECT motion,motion_peak,score FROM shots WHERE id=2")
          .get(),
      ).toEqual({ motion: 3.5, motion_peak: null, score: null });
      expect(
        db.prepare("SELECT stage,status FROM jobs WHERE asset_version=4").all(),
      ).toEqual([{ stage: "score", status: "queued" }]);
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("backfills version 8 transcripts into FTS5 and indexes new segments", () => {
  const dir = mkdtempSync(join(tmpdir(), "v8-"));
  try {
    const path = join(dir, "index.sqlite"),
      old = connect(path);
    try {
      old.exec(`CREATE TABLE schema_version(version INTEGER PRIMARY KEY); INSERT INTO schema_version VALUES(8);
 CREATE TABLE streams(id INTEGER PRIMARY KEY);
 CREATE TABLE shots(id INTEGER PRIMARY KEY);
 CREATE TABLE jobs(stage TEXT,status TEXT,started_at TEXT,finished_at TEXT,asset_version INTEGER);
 CREATE TABLE asset_versions(id INTEGER PRIMARY KEY,asset INTEGER);
 CREATE TABLE transcripts(id INTEGER PRIMARY KEY,text TEXT NOT NULL); INSERT INTO transcripts VALUES(7,'existing words');`);
    } finally {
      old.close();
    }
    const db = openIndex(path);
    try {
      const hits = db.prepare(
        "SELECT rowid FROM transcript_fts WHERE transcript_fts MATCH ?",
      );
      expect(hits.all("existing")).toEqual([{ rowid: 7 }]);
      db.exec("INSERT INTO transcripts VALUES(9,'later words')");
      expect(hits.all("later")).toEqual([{ rowid: 9 }]);
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
