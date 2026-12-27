import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect } from "vitest";
import { loadProjectContext } from "../src/project/context.js";
import { connect, openIndex } from "../src/project/database.js";
import { createToolRegistry } from "../src/commands/register-tools.js";

it("matches overlapping shots once, filters tags and scores, and lists by score without text", async () => {
  const root = await mkdtemp(join(tmpdir(), "search-"));
  try {
    const dir = join(root, ".kuleshov");
    await mkdir(dir);
    await writeFile(
      join(dir, "project.json"),
      JSON.stringify({
        name: "test",
        createdAt: new Date().toISOString(),
        videos: [],
        privacy: "local",
      }),
    );
    const ctx = await loadProjectContext(root),
      tool = createToolRegistry().get("search"),
      db = openIndex(join(dir, "index.sqlite"));
    try {
      db.exec(`INSERT INTO assets(path) VALUES('take.mp4');
 INSERT INTO asset_versions(asset,fingerprint,size,mtime) VALUES(1,'x',1,0);
 INSERT INTO shots(asset_version,start_us,end_us,confidence,threshold,detector_version,score)
 VALUES(1,0,10000000,1,1,'x',45),(1,10000000,20000000,1,1,'x',80),(1,20000000,30000000,1,1,'x',95);
 INSERT INTO director_tags VALUES(1,'keep'),(2,'favorite');
 INSERT INTO motion_windows VALUES(2,10000000,13000000,4),(3,20000000,26000000,9);
 INSERT INTO audio_events(asset_version,kind,start_us,end_us,level_db)
 VALUES(1,'loudness',11000000,13000000,-25),(1,'loudness',14000000,16000000,-14),(1,'loudness',21000000,25000000,-22);
 INSERT INTO transcripts(asset_version,start_us,end_us,text,language,model) VALUES(1,5000000,15000000,'hello world','en','x'),(1,12000000,15000000,'hello again','en','x'),(1,22300000,23900000,'\u0bb5\u0ba3\u0b95\u0bcd\u0b95\u0bae\u0bcd','ta','x');`);
    } finally {
      db.close();
    }
    const args = tool.parseCliInput(["hello"], {
      "min-score": "50",
      tag: "favorite",
      limit: "2",
    });
    await expect(tool.run(args, ctx)).resolves.toEqual({
      ok: true,
      shots: [
        {
          shot: 2,
          file: "take.mp4",
          startUs: 10_000_000,
          endUs: 20_000_000,
          score: 80,
          tags: ["favorite"],
          snippet: "hello world",
        },
      ],
    });
    await expect(
      tool.run({ query: "hello", minScore: 50, tag: "keep" }, ctx),
    ).resolves.toEqual({ ok: true, shots: [] });
    await expect(tool.run({ query: "world" }, ctx)).resolves.toMatchObject({
      shots: [{ shot: 2 }, { shot: 1 }],
    });
    await expect(
      tool.run(
        tool.parseCliInput(["hello"], { moments: true, tag: "favorite" }),
        ctx,
      ),
    ).resolves.toMatchObject({
      moments: [
        {
          shot: 2,
          startUs: 10_000_000,
          endUs: 15_000_000,
          signal: "transcript",
        },
        {
          shot: 2,
          startUs: 12_000_000,
          endUs: 15_000_000,
          signal: "transcript",
        },
      ],
    });
    await expect(
      tool.run({ moments: true, limit: 1 }, ctx),
    ).resolves.toMatchObject({
      moments: [
        {
          shot: 3,
          startUs: 20_000_000,
          endUs: 28_000_000,
          cueUs: 26_000_000,
          signal: "motion",
          measuredValue: 9,
        },
      ],
    });
    await expect(
      tool.run({ moments: true, signal: "audio" }, ctx),
    ).resolves.toMatchObject({
      moments: [
        {
          shot: 2,
          startUs: 10_000_000,
          endUs: 18_000_000,
          cueUs: 14_000_000,
          signal: "audio",
          measuredValue: -14,
        },
        {
          shot: 3,
          startUs: 20_000_000,
          endUs: 28_000_000,
          cueUs: 21_000_000,
          signal: "audio",
          measuredValue: -22,
        },
      ],
    });
    const tamil = "\u0bb5\u0ba3\u0b95\u0bcd\u0b95\u0bae\u0bcd";
    const window = {
      file: "take.mp4",
      startUs: 22_000_000,
      endUs: 23_000_000,
      moments: true,
    };
    await expect(
      tool.run({ ...window, query: tamil }, ctx),
    ).resolves.toMatchObject({
      moments: [
        { shot: 3, startUs: 22_300_000, endUs: 23_000_000, snippet: tamil },
      ],
    });
    await expect(
      tool.run({ ...window, signal: "speech" }, ctx),
    ).resolves.toMatchObject({
      moments: [{ signal: "speech", snippet: tamil }],
    });
    await expect(
      tool.run({ ...window, query: tamil, file: "other.mp4" }, ctx),
    ).resolves.toEqual({ ok: true, moments: [] });
    await expect(
      tool.run({ moments: true, limit: 101 }, ctx),
    ).rejects.toThrow();
    const indexWriter = connect(join(dir, "index.sqlite"));
    try {
      indexWriter.exec("BEGIN IMMEDIATE");
      await expect(tool.run({ limit: 1 }, ctx)).resolves.toMatchObject({
        shots: [{ shot: 3, snippet: null }],
      });
    } finally {
      indexWriter.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
