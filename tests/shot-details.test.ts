import { it, expect } from "vitest";
import { mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openIndex } from "../src/project/database.js";
import { createToolRegistry } from "../src/commands/register-tools.js";
import { loadProjectContext } from "../src/project/context.js";
import { runFfmpeg } from "../src/ffmpeg/runner.js";

it("describes stored evidence, reuses cached frames and repairs a missing still from the recorded proxy", async () => {
  const root = await mkdtemp(join(tmpdir(), "shot-details-"));
  try {
    await runFfmpeg([
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=96x64:r=8:d=1",
      "-c:v",
      "libx264",
      join(root, "clip.mp4"),
    ]);
    const ctx = await loadProjectContext(root),
      registry = createToolRegistry();
    expect(
      await registry.get("init").run({ privacy: "local" }, ctx),
    ).toMatchObject({ ok: true });
    expect(await registry.get("index").run({}, ctx)).toMatchObject({
      ok: true,
      failed: 0,
    });
    const db = openIndex(join(ctx.metadataDirectory, "index.sqlite"));
    try {
      const shot = db.prepare("SELECT * FROM shots").get()!;
      const id = Number(shot.id),
        args = { shot: id },
        version = Number(shot.asset_version);
      const frame = db
        .prepare(
          "SELECT a.id,a.path FROM artifacts a JOIN keyframes k ON k.artifact=a.id WHERE k.shot=?",
        )
        .get(id)!;
      const paths = [String(frame.path)];
      db.prepare(
        "INSERT INTO transcripts(asset_version,start_us,end_us,text,language,model) VALUES(?,0,500000,'found moment','en','test')",
      ).run(version);
      db.prepare("INSERT INTO director_tags VALUES(?,'keep')").run(id);
      await expect(
        registry.get("search").run({ query: "moment" }, ctx),
      ).resolves.toMatchObject({ shots: [{ shot: id }] });
      const describe = registry.get("describe"),
        frames = registry.get("keyframes");
      expect(describe.parseCliInput([], { shot: String(id) })).toEqual(args);
      await expect(describe.run(args, ctx)).resolves.toMatchObject({
        ok: true,
        shot: id,
        file: "clip.mp4",
        startUs: 0,
        endUs: 1000000,
        score: shot.score,
        factors: Object.fromEntries(
          Object.entries(JSON.parse(String(shot.factor_json))).map(
            ([name, value]) => [
              name,
              {
                value,
                contribution: JSON.parse(String(shot.contribution_json))[name],
              },
            ],
          ),
        ),
        unavailable: JSON.parse(String(shot.unavailable_json)),
        tags: ["keep"],
        transcript: [{ startUs: 0, endUs: 500000, text: "found moment" }],
        audioEvents: [{ kind: "no_audio" }],
        keyframes: paths,
      });
      const proxy = String(
        db.prepare("SELECT path FROM artifacts WHERE kind='proxy'").get()?.path,
      );
      await rename(join(root, proxy), join(root, "moved.mp4"));
      await expect(frames.run(args, ctx)).resolves.toEqual({
        ok: true,
        shot: id,
        keyframes: paths,
      });
      await rm(join(root, paths[0]!));
      await expect(frames.run(args, ctx)).resolves.toMatchObject({ ok: false });
      db.exec("UPDATE artifacts SET path='moved.mp4' WHERE kind='proxy'");
      await expect(frames.run(args, ctx)).resolves.toEqual({
        ok: true,
        shot: id,
        keyframes: paths,
      });
      expect((await readFile(join(root, paths[0]!))).readUInt16BE(0)).toBe(
        0xffd8,
      );
      expect(
        db
          .prepare(
            "SELECT k.time_us,a.path FROM artifacts a JOIN keyframes k ON a.id=k.artifact WHERE k.shot=?",
          )
          .all(id),
      ).toEqual([{ time_us: 500000, path: paths[0] }]);
      db.prepare("UPDATE shots SET end_us=120000000 WHERE id=?").run(id);
      const line = db.prepare(
        "INSERT INTO transcripts(asset_version,start_us,end_us,text,language,model) VALUES(?,?,?,?,?,?)",
      );
      for (let i = 1; i <= 25; i++)
        line.run(
          version,
          600_000 + i,
          800_000 + i,
          "x".repeat(500),
          "ta",
          "test",
        );
      line.run(version, 25_000_000, 25_500_000, "later line", "en", "test");
      const firstPage = await describe.runForJson(args, ctx);
      expect(firstPage.value).toMatchObject({
        evidenceWindow: {
          startUs: 0,
          endUs: 20_000_000,
          nextStartUs: 20_000_000,
          transcriptCapped: true,
        },
      });
      expect(firstPage.value.transcript).toHaveLength(20);
      expect(firstPage.value.transcript).toContainEqual(
        expect.objectContaining({ text: "x".repeat(320) }),
      );
      await expect(
        describe.run({ shot: id, atUs: 25_000_000, seconds: 2 }, ctx),
      ).resolves.toMatchObject({
        transcript: [{ text: "later line" }],
        evidenceWindow: { startUs: 25_000_000, endUs: 27_000_000 },
      });
      for (const tool of [describe, frames])
        await expect(tool.run({ shot: 999 }, ctx)).resolves.toMatchObject({
          ok: false,
          error: "Unknown shot ID: 999",
        });
    } finally {
      db.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 30000);
