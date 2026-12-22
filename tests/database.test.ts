import { it, expect } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openIndex } from "../src/project/database.js";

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
