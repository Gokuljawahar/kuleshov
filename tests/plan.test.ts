import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, afterEach, expect, it } from "vitest";
import { createToolRegistry } from "../src/commands/register-tools.js";
import {
  loadProjectContext,
  type ProjectContext,
} from "../src/project/context.js";
import { openIndex } from "../src/project/database.js";

let root: string, ctx: ProjectContext;
const tool = createToolRegistry().get("plan");
function draft(shots: number[]) {
  return {
    title: "Flashback",
    brief: "Return to the beginning",
    beats: shots.map((shot) => ({
      label: "Shot " + shot,
      clips: [
        {
          shot,
          inUs: (shot - 1) * 2e6,
          outUs: (shot - 1) * 2e6 + 1e6,
          note: "hold",
        },
      ],
    })),
  };
}
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "edit-plan-"));
  ctx = await loadProjectContext(root);
  await mkdir(ctx.metadataDirectory);
  const db = openIndex(join(ctx.metadataDirectory, "index.sqlite"));
  try {
    db.exec(`INSERT INTO assets(path) VALUES('one.mp4');
 INSERT INTO asset_versions(asset,fingerprint,size,mtime) VALUES(1,'test',1,0);
 INSERT INTO shots(asset_version,start_us,end_us,confidence,threshold,detector_version,score,strongest_event_us)
 VALUES(1,0,2000000,1,1,'x',98,200000),(1,2000000,4000000,1,1,'x',99,NULL),
 (1,4000000,6000000,1,1,'x',5,5000000),(1,6000000,8000000,1,1,'x',80,NULL);
 INSERT INTO director_tags VALUES(2,'avoid'),(3,'keep');`);
  } finally {
    db.close();
  }
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});
it.each([
  [99, 0, 1e6, "Unknown"],
  [1, 1e6, 1e6, "less than"],
  [1, 0, 3e6, "outside"],
  [1, 0, 499999, "0.5 seconds"],
])("rejects invalid range %s %s %s", async (shot, inUs, outUs, error) => {
  const result = await tool.run(
    {
      title: "bad",
      beats: [{ label: "one", clips: [{ shot, inUs, outUs, note: "" }] }],
    },
    ctx,
  );
  expect(result).toMatchObject({
    ok: false,
    error: expect.stringContaining(String(error)),
  });
  expect(await readdir(ctx.metadataDirectory)).not.toContain("plans");
});
it("saves nonlinear clips unchanged and reports durations, scores and director warnings", async () => {
  const plan = draft([2, 1]),
    file = join(root, "draft.json");
  await writeFile(file, JSON.stringify(plan));
  const input = tool.parseCliInput([], { file });
  expect(await tool.run(input, ctx)).toEqual({
    ok: true,
    version: 1,
    totalDurationUs: 2e6,
    beatDurations: [
      { label: "Shot 2", durationUs: 1e6 },
      { label: "Shot 1", durationUs: 1e6 },
    ],
    averageScore: 98.5,
    warnings: ["Shot 2 is tagged avoid.", "Keep-tagged shot 3 is omitted."],
  });
  const first = join(ctx.metadataDirectory, "plans", "1.json"),
    original = await readFile(first, "utf8");
  expect(JSON.parse(original)).toEqual({ ...plan, version: 1, parent: null });
  const update = draft([3]);
  expect(await tool.run(update, ctx)).toMatchObject({
    ok: false,
    status: "confirmation_required",
  });
  expect(await readdir(join(ctx.metadataDirectory, "plans"))).toEqual([
    "1.json",
  ]);
  expect(
    await tool.run({ ...update, confirm: true, parent: 1 }, ctx),
  ).toMatchObject({ ok: true, version: 2, warnings: [] });
  expect(await readFile(first, "utf8")).toBe(original);
  expect(
    await tool.run({ ...plan, confirm: true, parent: 1 }, ctx),
  ).toMatchObject({ ok: false, error: expect.stringContaining("Stale") });
});
it("prioritizes keep shots, excludes avoid, trims near the event and returns the draft in source order", async () => {
  const result = await tool.run(
    tool.parseCliInput([], { suggest: true, seconds: "2.7" }),
    ctx,
  );
  expect(result).toMatchObject({
    ok: true,
    totalDurationUs: 2700000,
    draft: {
      beats: [
        {
          clips: [
            { shot: 1, inUs: 0, outUs: 700000 },
            { shot: 3, inUs: 4000000, outUs: 6000000 },
          ],
        },
      ],
    },
  });
  expect(await tool.run({ suggest: true, seconds: 0.5 }, ctx)).toMatchObject({
    draft: { beats: [{ clips: [{ shot: 3, inUs: 4750000, outUs: 5250000 }] }] },
  });
  expect(await readdir(ctx.metadataDirectory)).not.toContain("plans");
  expect(await readdir(ctx.metadataDirectory)).not.toContain("history.jsonl");
});

it("saves an omitted clip note as an empty string", async () => {
  const clip = { shot: 1, inUs: 0, outUs: 500000 };
  const plan = {
    title: "Quiet opening",
    beats: [{ label: "Opening", clips: [clip] }],
  };
  expect(await tool.run(plan, ctx)).toMatchObject({ ok: true, version: 1 });
  const stored = JSON.parse(
    await readFile(join(ctx.metadataDirectory, "plans", "1.json"), "utf8"),
  );
  expect(stored.beats[0].clips).toEqual([{ ...clip, note: "" }]);
});
