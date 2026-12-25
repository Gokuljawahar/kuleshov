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

it("exports both handoffs with the original source and the same nonlinear cut boundaries", async () => {
  const tool = registry.get("export");
  for (const format of ["otio", "fcpxml"]) {
    const input = tool.parseCliInput([], { revision: "1", format });
    expect(await tool.run(input, ctx)).toMatchObject({
      ok: true,
      cutCount: 2,
      mediaReferences: ["take.mp4"],
    });
    expect(await tool.run(input, ctx)).toMatchObject({
      status: "confirmation_required",
    });
    const body = await readFile(
      join(root, "exports", "plan-1." + format),
      "utf8",
    );
    if (format === "otio") {
      const cuts = JSON.parse(body).tracks.children[0].children;
      expect(cuts).toMatchObject([
        {
          source_range: {
            start_time: { value: 30, rate: 24 },
            duration: { value: 18 },
          },
          media_reference: { target_url: expect.stringContaining("take.mp4") },
        },
        { source_range: { start_time: { value: 0 }, duration: { value: 15 } } },
      ]);
    } else {
      expect(body).toContain(
        'offset="0/24s" start="1250000/1000000s" duration="18/24s"',
      );
      expect(body).toContain(
        'offset="18/24s" start="0/1000000s" duration="15/24s"',
      );
      expect(body).toContain('duration="33/24s"');
    }
  }
});
it("estimates before encoding and preserves existing exports", async () => {
  const dir = join(root, "exports");
  await mkdir(dir, { recursive: true });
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
}, 30000);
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
it("persists clip finishing and renders its grade, lower third and audio level into preview and master", async () => {
  const plan = registry.get("plan");
  const clip = {
    shot: 1,
    inUs: 0,
    outUs: 1000000,
    finishing: {
      grade: { saturation: 0 },
      title: {
        text: "West: 100% [gate] 'A'",
        color: "#ff0000",
        position: "lower-third",
      },
      gainDb: -12,
    },
  };
  const saved = await plan.runForJson(
    {
      title: "Finish",
      beats: [{ label: "Gate", clips: [clip] }],
      confirm: true,
    },
    ctx,
  );
  expect(saved.ok).toBe(true);
  const version = Number(saved.value.version);
  const source = join(root, "take.mp4");
  async function rms(path: string): Promise<number> {
    const raw = Buffer.from(
      await runFfmpeg(
        [
          "-v",
          "error",
          "-ss",
          "0.2",
          "-i",
          path,
          "-t",
          "0.4",
          "-vn",
          "-ac",
              "2",
          "-ar",
          "16000",
          "-f",
          "s16le",
          "-",
        ],
        { stdoutEncoding: "latin1" },
      ),
      "latin1",
    );
    let energy = 0;
    for (let i = 0; i < raw.length; i += 2) energy += raw.readInt16LE(i) ** 2;
    return Math.sqrt((2 * energy) / raw.length);
  }
  const sourceLevel = await rms(source);
  for (const mode of [{ preview: true }, { final: true, height: 720 }]) {
    const result = await render.runForJson(
      { ...mode, version, confirm: true },
      ctx,
    );
    expect(result.value, String(result.value.error)).toMatchObject({ ok: true });
    const file = join(root, String(result.value.path));
    const frame = Buffer.from(
      await runFfmpeg(
        [
          "-v",
          "error",
          "-ss",
          "0.3",
          "-i",
          file,
          "-frames:v",
          "1",
          "-vf",
          "scale=320:180",
          "-pix_fmt",
          "rgb24",
          "-f",
          "rawvideo",
          "-",
        ],
        { stdoutEncoding: "latin1" },
      ),
      "latin1",
    );
    let titlePixels = 0,
      upperPixels = 0;
    for (let i = 0; i < frame.length; i += 3) {
      if (frame[i]! - frame[i + 1]! > 35) {
        if (i < 320 * 125 * 3) upperPixels++;
        else titlePixels++;
      }
    }
    expect(upperPixels).toBe(0);
    expect(titlePixels).toBeGreaterThan(25);
    expect(20 * Math.log10((await rms(file)) / sourceLevel)).toBeCloseTo(
      -12,
      0,
    );
  }
}, 60000);
