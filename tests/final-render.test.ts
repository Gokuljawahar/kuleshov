import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { runFfmpeg } from "../src/ffmpeg/runner.js";
import { inspectEditMedia } from "../src/ffmpeg/edit-probe.js";
import { createToolRegistry } from "../src/commands/register-tools.js";
import {
  loadProjectContext,
  type ProjectContext,
} from "../src/project/context.js";
import { connect, openIndex } from "../src/project/database.js";
import { sample } from "../src/project/assets.js";
import { looks, type Look } from "../src/media/looks.js";

let root: string, ctx: ProjectContext;
const registry = createToolRegistry(),
  render = registry.get("render");
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "final render "));
  ctx = await loadProjectContext(root);
  await mkdir(ctx.metadataDirectory);
  const source = join(root, "take.mp4");
  await runFfmpeg([
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=s=160x90:r=24:d=2",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=500:duration=2",
    "-c:v",
    "libx264",
    "-c:a",
    "aac",
    source,
  ]);
  const db = openIndex(join(ctx.metadataDirectory, "index.sqlite"));
  try {
    db.exec("INSERT INTO assets(path) VALUES('take.mp4')");
    const { size, fingerprint } = await sample(source);
    db.prepare(
      "INSERT INTO asset_versions(asset,fingerprint,size,mtime,duration) VALUES(1,?,?,0,2)",
    ).run(fingerprint, size);
    db.exec(
      "INSERT INTO shots(asset_version,start_us,end_us,confidence,threshold,detector_version) VALUES(1,0,2000000,1,10,'fixture')",
    );
  } finally {
    db.close();
  }
  const draft = {
    title: "A / Bright Cut",
    beats: [
      {
        label: "Reverse time",
        clips: [
          { shot: 1, inUs: 1250000, outUs: 2000000 },
          { shot: 1, inUs: 0, outUs: 625000 },
        ],
      },
    ],
  };
  expect(await registry.get("plan").run(draft, ctx)).toMatchObject({
    ok: true,
    version: 1,
  });
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});
it("estimates before encoding and preserves existing exports", async () => {
  const dir = join(root, "exports");
  await mkdir(dir);
  const occupied = join(dir, "a-bright-cut-v1.mp4");
  await writeFile(occupied, "keep me");
  expect(
    await render.run(
      render.parseCliInput([], { final: true, height: "720" }),
      ctx,
    ),
  ).toMatchObject({
    status: "confirmation_required",
    estimate: { destination: "exports/a-bright-cut-v1-2.mp4" },
  });
  const result = await render.run(
    { final: true, height: 720, confirm: true },
    ctx,
  );
  expect(result).toMatchObject({
    ok: true,
    path: "exports/a-bright-cut-v1-2.mp4",
  });
  expect(await readFile(occupied, "utf8")).toBe("keep me");
});
it.each(Object.keys(looks) as Look[])(
  "renders the %s look from originals at the plan frame count",
  async (look) => {
    const result = await render.runForJson(
      { final: true, version: 1, look, height: 720, confirm: true },
      ctx,
    );
    expect(result.value).toMatchObject({ ok: true, version: 1 });
    const path = String(result.value.path),
      file = join(root, path);
    const media = await inspectEditMedia(file);
    expect(Math.abs(media.durationSeconds - 1.375)).toBeLessThanOrEqual(1 / 24);
    expect(media.video).toMatchObject({
      width: 1280,
      height: 720,
      avg_frame_rate: "24/1",
      codec_name: "h264",
    });
    expect(media.audio).toMatchObject({
      codec_name: "aac",
      sample_rate: "48000",
      channels: 2,
    });
    if (look === "noir") {
      const stats = await runFfmpeg([
        "-v",
        "error",
        "-i",
        file,
        "-an",
        "-vf",
        "signalstats,metadata=print:key=lavfi.signalstats.SATAVG:file=-",
        "-f",
        "null",
        "-",
      ]);
      const saturation = Array.from(stats.matchAll(/SATAVG=([\d.]+)/g), (m) =>
        Number(m[1]),
      );
      expect(saturation).toHaveLength(33);
      expect(Math.max(...saturation)).toBeLessThan(2);
    }
    const db = connect(join(ctx.metadataDirectory, "index.sqlite"), true);
    try {
      expect(
        db
          .prepare(
            "SELECT plan_version,look,subtitles FROM export_artifacts WHERE path=?",
          )
          .get(path),
      ).toEqual({ plan_version: 1, look, subtitles: "none" });
    } finally {
      db.close();
    }
    const history = (
      await readFile(join(ctx.metadataDirectory, "history.jsonl"), "utf8")
    )
      .trim()
      .split("\n");
    expect(JSON.parse(history.at(-1)!)).toMatchObject({
      tool: "render",
      output: path,
      input: { mode: "final", version: 1, look, subtitles: "none" },
    });
  },
  30000,
);
