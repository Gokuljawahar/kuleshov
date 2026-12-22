import { mkdtemp, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { runFfmpeg } from "../src/ffmpeg/runner.js";
import { createToolRegistry } from "../src/commands/register-tools.js";
import { loadProjectContext } from "../src/project/context.js";
import { openIndex } from "../src/project/database.js";

it("rejects conflicting tags and recomputes only the selected shot", async () => {
  const root = await mkdtemp(join(tmpdir(), "tags-"));
  try {
    await runFfmpeg([
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=black:s=96x64:r=8:d=1",
      "-c:v",
      "libx264",
      join(root, "a.mp4"),
    ]);
    const context = await loadProjectContext(root),
      registry = createToolRegistry();
    await registry.get("init").run({}, context);
    await registry.get("index").run({}, context);
    const db = openIndex(join(context.metadataDirectory, "index.sqlite"));
    try {
      const shot = Number(db.prepare("SELECT id FROM shots").get()?.id);
      db.prepare("UPDATE shots SET score=0 WHERE id=?").run(shot);
      const original = String(
        db.prepare("SELECT path FROM artifacts WHERE kind='proxy'").get()?.path,
      );
      await rename(join(root, original), join(root, "relocated.mp4"));
      db.prepare(
        "UPDATE artifacts SET path='relocated.mp4' WHERE kind='proxy'",
      ).run();
      db.exec(
        "INSERT INTO shots(asset_version,start_us,end_us,confidence,threshold,detector_version,score) VALUES(1,1000000,2000000,1,10,'fixture',81)",
      );
      const tag = registry.get("tag");
      expect(
        tag.parseCliInput([], {
          shot: String(shot),
          tag: "favorite",
          action: "add",
        }),
      ).toEqual({ shot, tag: "favorite", action: "add" });
      const added = await tag.run(
        { shot, tag: "favorite", action: "add" },
        context,
      );
      expect(added, JSON.stringify(added)).toMatchObject({
        ok: true,
        score: 33,
      });
      await tag.run({ shot, tag: "keep", action: "add" }, context);
      await expect(
        tag.run({ shot, tag: "avoid", action: "add" }, context),
      ).resolves.toMatchObject({
        ok: false,
        error: expect.stringContaining("both keep and avoid"),
      });
      await tag.run({ shot, tag: "favorite", action: "remove" }, context);
      expect(
        db
          .prepare("SELECT director_factor,score FROM shots WHERE id=?")
          .get(shot),
      ).toEqual({ director_factor: 0, score: 13 });
      expect(
        db.prepare("SELECT score FROM shots WHERE id!=?").get(shot)?.score,
      ).toBe(81);
      await rm(join(root, "relocated.mp4"));
      expect(
        await tag.run({ shot, tag: "favorite", action: "add" }, context),
      ).toMatchObject({ ok: true, score: 25 });
      expect(
        JSON.parse(
          String(
            db
              .prepare("SELECT unavailable_json FROM shots WHERE id=?")
              .get(shot)?.unavailable_json,
          ),
        ),
      ).toContain("variety");
    } finally {
      db.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 30000);

it("scores a loud, moving, speech-like shot above silent static footage", async () => {
  const root = await mkdtemp(join(tmpdir(), "score-integration-"));
  try {
    await runFfmpeg([
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=160x90:r=20:d=4",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=880:r=48000:d=4",
      "-map",
      "0:v",
      "-map",
      "1:a",
      "-c:v",
      "libx264",
      "-c:a",
      "aac",
      "-shortest",
      join(root, "active.mp4"),
    ]);
    const context = await loadProjectContext(root),
      registry = createToolRegistry();
    await registry.get("init").run({}, context);
    await registry.get("index").run({}, context);
    const db = openIndex(join(context.metadataDirectory, "index.sqlite"));
    try {
      const v = Number(
        db.prepare("SELECT id FROM asset_versions WHERE asset=1").get()?.id,
      );
      const shot = Number(
        db.prepare("SELECT id FROM shots WHERE asset_version=?").get(v)?.id,
      );
      db.prepare(
        "INSERT INTO transcripts(asset_version,start_us,end_us,text,language,model) VALUES(?,0,4000000,'spoken words','en','fixture')",
      ).run(v);
      db.prepare(
        "INSERT INTO audio_events(asset_version,kind,start_us,end_us,level_db) VALUES(?, 'loudness',0,500000,-12)",
      ).run(v);
      db.prepare(
        "INSERT INTO audio_events(asset_version,kind,start_us,end_us,level_db) VALUES(?, 'loudness',500000,1000000,-60)",
      ).run(v);
      db.exec("UPDATE jobs SET status='queued' WHERE stage='score'");
      await registry.get("index").run({ resume: true }, context);
      const active = db.prepare("SELECT score FROM shots WHERE id=?").get(shot)
        ?.score as number;
      db.prepare("INSERT INTO assets(path) VALUES('silent.mp4')").run();
      db.prepare(
        "INSERT INTO asset_versions(asset,fingerprint,size,mtime,duration) VALUES((SELECT max(id) FROM assets),'x',1,0,4)",
      ).run();
      const version = Number(
        db.prepare("SELECT max(id) AS id FROM asset_versions").get()?.id,
      );
      db.prepare(
        "INSERT INTO shots(asset_version,start_us,end_us,confidence,threshold,detector_version,motion,motion_peak) VALUES(?,0,4000000,1,10,'fixture',0,0)",
      ).run(version);
      const silent = Number(
        db.prepare("SELECT id FROM shots WHERE asset_version=?").get(version)
          ?.id,
      );
      db.prepare(
        "INSERT INTO audio_events(asset_version,kind,start_us,end_us,level_db) VALUES(?,'no_audio',0,4000000,NULL)",
      ).run(version);
      await (
        await import("../src/analysis/score.js")
      ).recomputeShot(db, root, silent);
      expect(active).toBeGreaterThan(
        Number(
          db.prepare("SELECT score FROM shots WHERE id=?").get(silent)?.score,
        ),
      );
    } finally {
      db.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 30000);
