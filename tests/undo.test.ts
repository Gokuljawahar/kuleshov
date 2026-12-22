import { mkdtemp, readFile, readdir, rm, appendFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { loadProjectContext } from "../src/project/context.js";
import { createToolRegistry } from "../src/commands/register-tools.js";
import { runFfmpeg } from "../src/ffmpeg/runner.js";
it("walks the parent chain, preserves revision files and records confirmed changes after a branch", async () => {
  const root = await mkdtemp(join(tmpdir(), "plan-undo-"));
  try {
    const ctx = await loadProjectContext(root),
      registry = createToolRegistry(),
      plan = registry.get("plan"),
      undo = registry.get("undo");
    expect(await undo.run({}, ctx)).toMatchObject({
      ok: false,
      error: expect.stringContaining("No current plan"),
    });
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
    expect(
      await registry.get("init").run({ privacy: "local" }, ctx),
    ).toMatchObject({ ok: true });
    expect(await registry.get("index").run({}, ctx)).toMatchObject({
      ok: true,
      failed: 0,
    });
    const draft = {
      beats: [
        {
          label: "opening",
          clips: [{ shot: 1, inUs: 0, outUs: 500000, note: "hold" }],
        },
      ],
    };
    for (const version of [1, 2, 3]) {
      expect(
        await plan.run(
          { ...draft, title: "Cut " + version, confirm: version > 1 },
          ctx,
        ),
      ).toMatchObject({ ok: true, version });
    }
    const dir = join(ctx.metadataDirectory, "plans"),
      history = join(ctx.metadataDirectory, "history.jsonl");
    const versions = async () =>
      Promise.all(
        [1, 2, 3].map((v) => readFile(join(dir, v + ".json"), "utf8")),
      );
    const originals = await versions(),
      before = await readFile(history, "utf8");
    expect(await undo.run({}, ctx)).toMatchObject({
      ok: false,
      status: "confirmation_required",
      estimate: { destination: ".kuleshov/plans/2.json" },
    });
    expect(await readFile(history, "utf8")).toBe(before);
    const confirm = undo.parseCliInput([], { confirm: true });
    expect(await undo.run(confirm, ctx)).toEqual({
      ok: true,
      previous: 3,
      version: 2,
    });
    expect(await undo.run(confirm, ctx)).toEqual({
      ok: true,
      previous: 2,
      version: 1,
    });
    const atFirst = await readFile(history, "utf8");
    expect(await undo.run({}, ctx)).toMatchObject({
      ok: false,
      error: expect.stringContaining("no earlier version"),
    });
    expect(await readFile(history, "utf8")).toBe(atFirst);
    expect(
      await plan.run(
        { ...draft, title: "New branch", confirm: true, parent: 1 },
        ctx,
      ),
    ).toMatchObject({ ok: true, version: 4 });
    expect(JSON.parse(await readFile(join(dir, "4.json"), "utf8")).parent).toBe(
      1,
    );
    // A completed render of the selected version clears the unrendered-change warning.
    await appendFile(
      history,
      JSON.stringify({
        tool: "render",
        input: { version: 4 },
        output: "renders/preview.mp4",
      }) + "\n",
    );
    expect(await undo.run({}, ctx)).toEqual({
      ok: true,
      previous: 4,
      version: 1,
    });
    expect(await versions()).toEqual(originals);
    expect((await readdir(dir)).sort()).toEqual([
      "1.json",
      "2.json",
      "3.json",
      "4.json",
    ]);
    const events = (await readFile(history, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line))
      .filter((e) => e.tool === "undo");
    expect(
      events.map((e) => [e.input.previous, e.input.version, e.output]),
    ).toEqual([
      [3, 2, ".kuleshov/plans/2.json"],
      [2, 1, ".kuleshov/plans/1.json"],
      [4, 1, ".kuleshov/plans/1.json"],
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 30000);
