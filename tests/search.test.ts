import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect } from "vitest";
import { loadProjectContext } from "../src/project/context.js";
import { openIndex } from "../src/project/database.js";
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
 VALUES(1,0,10,1,1,'x',45),(1,10,20,1,1,'x',80),(1,20,30,1,1,'x',95);
 INSERT INTO director_tags VALUES(1,'keep'),(2,'favorite');
 INSERT INTO transcripts(asset_version,start_us,end_us,text,language,model) VALUES(1,5,15,'hello world','en','x'),(1,12,15,'hello again','en','x');`);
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
          startUs: 10,
          endUs: 20,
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
    await expect(tool.run({ limit: 1 }, ctx)).resolves.toMatchObject({
      shots: [{ shot: 3, snippet: null }],
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
