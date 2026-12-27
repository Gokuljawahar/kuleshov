import {
  copyFile,
  mkdtemp,
  mkdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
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
import { readPlanVersion } from "../src/project/plan-versions.js";
import { extractReviewFrame, previewFrameSource } from "../src/tui/review.js";
import { mltDocument } from "../src/project/mlt-interchange.js";
import { rec709Filter } from "../src/ffmpeg/color.js";
import { probeVideo } from "../src/ffmpeg/probe.js";
import { renderTimeline } from "../src/ffmpeg/timeline.js";
import type { MediaProgress } from "../src/media/media-engine.js";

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
    "-vf",
    "setparams=color_primaries=smpte170m:color_trc=smpte170m:colorspace=smpte170m:range=tv",
    "-c:a",
    "aac",
    source,
  ]);
  const db = openIndex(join(ctx.metadataDirectory, "index.sqlite"));
  try {
    const { color } = await probeVideo(source);
    expect(color).toMatchObject({
      color_primaries: "smpte170m",
      color_range: "tv",
    });
    db.exec("INSERT INTO assets(path) VALUES('take.mp4')");
    const { size, fingerprint } = await sample(source);
    db.prepare(
      "INSERT INTO asset_versions(asset,fingerprint,size,mtime,duration) VALUES(1,?,?,0,2)",
    ).run(fingerprint, size);
    db.prepare(
      "INSERT INTO streams(asset_version,codec,width,height,color_json) VALUES(1,'h264',160,90,?)",
    ).run(JSON.stringify(color));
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

it("encodes an MLT gap as an explicit black producer", () => {
  const xml = mltDocument([{ gapUs: 500_000 }]);
  expect(xml).toContain('<property name="resource">#000000</property>');
  expect(xml).toContain('<entry producer="gap" in="0" out="11"/>');
});

it("exports OTIO, FCPXML and MLT with the original source and nonlinear cut order", async () => {
  const tool = registry.get("export");
  for (const format of ["otio", "fcpxml", "mlt"]) {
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
    } else if (format === "fcpxml") {
      expect(body).toContain(
        'offset="0/24s" start="1250000/1000000s" duration="18/24s"',
      );
      expect(body).toContain(
        'offset="18/24s" start="0/1000000s" duration="15/24s"',
      );
      expect(body).toContain('duration="33/24s"');
    } else {
      expect(body).toContain('frame_rate_num="24"');
      expect(body).toContain("take.mp4");
      expect(body.match(/<entry [^>]+\/>/g)).toEqual([
        '<entry producer="source1" in="30" out="47"/>',
        '<entry producer="source1" in="0" out="14"/>',
      ]);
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
it("preserves Rec.709 output tags when warming an untagged original", async () => {
  const stage = await mkdtemp(join(root, "warm-untagged-"));
  const source = join(stage, "source.mp4");
  const output = join(stage, "master.mp4");
  await runFfmpeg([
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=red:s=160x90:r=2:d=1",
    "-c:v",
    "libx264",
    source,
  ]);
  expect((await probeVideo(source)).color?.color_primaries).toBeUndefined();
  await renderTimeline({
    clips: [{ path: source, inUs: 0, outUs: 1_000_000 }],
    height: 720,
    look: "warm",
    output,
  });
  expect((await probeVideo(output)).color).toEqual({
    color_primaries: "bt709",
    color_transfer: "bt709",
    color_space: "bt709",
    color_range: "tv",
  });
}, 30000);

it("tags a titled natural master from a VP9 source with incomplete color metadata", async () => {
  const stage = await mkdtemp(join(root, "natural-vp9-"));
  const source = join(stage, "source.webm");
  const output = join(stage, "master.mp4");
  await runFfmpeg([
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=s=160x90:r=60:d=1",
    "-c:v",
    "libvpx-vp9",
    "-color_range",
    "tv",
    source,
  ]);
  expect((await probeVideo(source)).color?.color_primaries).toBeUndefined();
  const progress: MediaProgress[] = [];
  await renderTimeline(
    {
      clips: [
        {
          path: source,
          inUs: 0,
          outUs: 1_000_000,
          finishing: { title: { text: "Field test", position: "lower-third" } },
        },
      ],
      height: 720,
      look: "natural",
      output,
    },
    { onProgress: (event) => progress.push(event) },
  );
  expect(progress[0]).toMatchObject({
    stage: "Preparing segment 1/1",
    percent: 0,
  });
  expect(progress).toContainEqual(
    expect.objectContaining({ stage: "Encoding master", stagePercent: 100 }),
  );
  expect(progress).toContainEqual(
    expect.objectContaining({ stage: "Verifying output" }),
  );
  expect(progress.at(-1)).toMatchObject({
    stage: "Render verified",
    percent: 100,
  });
  expect((await probeVideo(output)).color).toEqual({
    color_primaries: "bt709",
    color_transfer: "bt709",
    color_space: "bt709",
    color_range: "tv",
  });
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
      color_primaries: "bt709",
      color_transfer: "bt709",
      color_space: "bt709",
      color_range: "tv",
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
    expect(result.value, String(result.value.error)).toMatchObject({
      ok: true,
    });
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

it("composites a frame-accurate cutaway while independent audio continues", async () => {
  const time = (value: number) => ({
    value,
    numerator: 1,
    denominator: 1_000_000,
  });
  const saved = await registry.get("plan").runForJson(
    {
      schemaVersion: 2,
      title: "Audio mute",
      confirm: true,
      sequence: {
        width: 1920,
        height: 1080,
        frameRate: { numerator: 24, denominator: 1 },
        tracks: [
          {
            id: "audio",
            name: "Ambience",
            kind: "audio",
            items: [
              {
                id: "bed",
                kind: "clip",
                shot: 1,
                source: { start: time(0), duration: time(1_500_000) },
                timelineStart: time(750_000),
                effects: [{ gainDb: -6 }],
                fadeInUs: 100_000,
                fadeOutUs: 100_000,
              },
            ],
          },
          {
            id: "video",
            name: "Picture",
            kind: "video",
            items: [false, null, true].map((linkedAudio, index) =>
              linkedAudio === null
                ? {
                    id: "gap",
                    kind: "gap",
                    timelineStart: time(1_000_000),
                    duration: time(1_000_000),
                  }
                : {
                    id: String(index),
                    kind: "clip",
                    shot: 1,
                    source: { start: time(0), duration: time(1_000_000) },
                    timelineStart: time(index * 1_000_000),
                    linkedAudio,
                  },
            ),
          },
          {
            id: "cutaways",
            name: "Cutaways",
            kind: "video",
            items: [
              {
                id: "insert",
                kind: "clip",
                shot: 1,
                source: { start: time(0), duration: time(500_000) },
                timelineStart: time(1_250_000),
                linkedAudio: false,
              },
            ],
          },
        ],
      },
    },
    ctx,
  );
  expect(saved.value).toMatchObject({ ok: true, totalDurationUs: 3_000_000 });
  const version = Number(saved.value.version);
  for (const mode of [{ preview: true }, { final: true, height: 720 }]) {
    const result = await render.runForJson(
      { ...mode, version, confirm: true },
      ctx,
    );
    expect(result.value, String(result.value.error)).toMatchObject({
      ok: true,
    });
    expect(Number(result.value.durationSeconds)).toBeCloseTo(3, 1);
    const file = join(root, String(result.value.path));
    for (const [start, silent] of [
      ["0.25", true],
      ["1.25", false],
      ["2.25", false],
    ] as const) {
      const samples = await runFfmpeg(
        [
          "-v",
          "error",
          "-ss",
          start,
          "-i",
          file,
          "-t",
          "0.25",
          "-vn",
          "-f",
          "s16le",
          "-",
        ],
        { stdoutEncoding: "latin1" },
      );
      expect(samples.length).toBeGreaterThan(0);
      expect(/^\0+$/.test(samples)).toBe(silent);
    }
    for (const [frame, black] of [
      [mode.preview ? 37 : 29, true],
      [mode.preview ? 38 : 30, false],
      [mode.preview ? 52 : 41, false],
      [mode.preview ? 53 : 42, true],
      [mode.preview ? 59 : 47, true],
      [mode.preview ? 60 : 48, false],
    ] as const) {
      const pixels = await runFfmpeg(
        [
          "-v",
          "error",
          "-i",
          file,
          "-vf",
          `select=eq(n\\,${frame}),scale=32:18`,
          "-frames:v",
          "1",
          "-pix_fmt",
          "rgb24",
          "-f",
          "rawvideo",
          "-",
        ],
        { stdoutEncoding: "latin1" },
      );
      expect(pixels.length).toBe(32 * 18 * 3);
      expect(/^\0+$/.test(pixels)).toBe(black);
    }
  }
}, 60000);

it("dissolves into an incoming clip using its source handle before the cut", async () => {
  const time = (value: number) => ({
    value,
    numerator: 1,
    denominator: 1_000_000,
  });
  const saved = await registry.get("plan").runForJson(
    {
      schemaVersion: 2,
      title: "Picture dissolve",
      confirm: true,
      sequence: {
        width: 1920,
        height: 1080,
        frameRate: { numerator: 24, denominator: 1 },
        tracks: [
          {
            id: "base",
            name: "Picture",
            kind: "video",
            items: [
              {
                id: "out",
                kind: "clip",
                shot: 1,
                source: { start: time(0), duration: time(1_000_000) },
                timelineStart: time(0),
              },
              {
                id: "blend",
                kind: "transition",
                from: "out",
                to: "in",
                duration: time(500_000),
                effect: "dissolve",
              },
              {
                id: "in",
                kind: "clip",
                shot: 1,
                source: { start: time(500_000), duration: time(1_000_000) },
                timelineStart: time(1_000_000),
                effects: [{ grade: { brightness: -1 } }],
              },
            ],
          },
        ],
      },
    },
    ctx,
  );
  expect(saved.value).toMatchObject({ ok: true, totalDurationUs: 2_000_000 });
  const version = Number(saved.value.version);
  for (const mode of [{ preview: true }, { final: true, height: 720 }]) {
    const result = await render.runForJson(
      { ...mode, version, confirm: true },
      ctx,
    );
    expect(result.value, String(result.value.error)).toMatchObject({
      ok: true,
    });
    expect(Number(result.value.durationSeconds)).toBeCloseTo(2, 1);
    const file = join(root, String(result.value.path));
    const brightness: number[] = [];
    const fps = mode.preview ? 30 : 24;
    if (mode.preview) {
      const plan = await readPlanVersion(ctx, version);
      expect(previewFrameSource(plan, 23)).toContain("dissolve into in");
      expect(previewFrameSource(plan, 30)).toContain(
        "planned source time 0.500 s",
      );
      const image = join(root, "review-frame.png");
      await extractReviewFrame(file, 30, image);
      const bytes = await readFile(image);
      expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
      for (const scope of ["waveform", "vectorscope"] as const) {
        const output = join(root, scope + ".png");
        await extractReviewFrame(file, 30, output, scope);
        expect((await readFile(output)).length).toBeGreaterThan(100);
      }
      await expect(
        extractReviewFrame(file, 60, join(root, "missing-frame.png")),
      ).rejects.toThrow("outside");
    }
    for (const frame of [fps / 2 - 1, Math.round(fps * 0.75), fps]) {
      const pixels = await runFfmpeg(
        [
          "-v",
          "error",
          "-i",
          file,
          "-vf",
          `select=eq(n\\,${frame}),scale=32:18,format=gray`,
          "-frames:v",
          "1",
          "-f",
          "rawvideo",
          "-",
        ],
        { stdoutEncoding: "latin1" },
      );
      expect(pixels.length).toBe(32 * 18);
      brightness.push(
        Buffer.from(pixels, "latin1").reduce((sum, pixel) => sum + pixel, 0) /
          pixels.length,
      );
    }
    expect(brightness[1]!).toBeLessThan(brightness[0]! * 0.8);
    expect(brightness[1]!).toBeGreaterThan(brightness[0]! * 0.2);
    expect(brightness[2]!).toBeLessThan(brightness[1]! * 0.65);
  }
}, 60000);

it("converts overridden full-range SDR luma into limited-range Rec.709", async () => {
  const output = await runFfmpeg(
    [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "nullsrc=s=16x16,geq=lum=64:cb=128:cr=128",
      "-vf",
      rec709Filter({}, { range: "pc" }).join(","),
      "-frames:v",
      "1",
      "-pix_fmt",
      "yuv420p",
      "-f",
      "rawvideo",
      "-",
    ],
    { stdoutEncoding: "latin1" },
  );
  expect(output.length).toBe(384);
  expect(Math.abs(output.charCodeAt(0) - 71)).toBeLessThanOrEqual(1);
}, 15000);

it("renders one asset range spanning a detected cut and exports the continuous source range", async () => {
  const db = openIndex(join(ctx.metadataDirectory, "index.sqlite"));
  try {
    db.exec(`UPDATE shots SET end_us=1000000 WHERE id=1;
      INSERT INTO shots(asset_version,start_us,end_us,confidence,threshold,detector_version)
      VALUES(1,1000000,2000000,1,10,'fixture');`);
  } finally {
    db.close();
  }
  const saved = await registry.get("plan").runForJson(
    {
      title: "Continuous asset range",
      draftOnly: true,
      beats: [
        {
          label: "Across the detector cut",
          clips: [{ assetVersion: 1, inUs: 500000, outUs: 1500000 }],
        },
      ],
    },
    ctx,
  );
  expect(saved.value).toMatchObject({ ok: true, totalDurationUs: 1000000 });
  const version = Number(saved.value.version);
  expect(
    await render.run({ preview: true, version, confirm: true }, ctx),
  ).toMatchObject({ ok: true, durationSeconds: 1 });
  expect(
    await registry
      .get("export")
      .run({ revision: version, format: "otio" }, ctx),
  ).toMatchObject({ ok: true, cutCount: 1, mediaReferences: ["take.mp4"] });
}, 30000);

it("retries assembly using a completed segment after cancellation", async () => {
  const first = await mkdtemp(join(root, "interrupted-"));
  const second = await mkdtemp(join(root, "retried-"));
  const source = join(root, "take.mp4");
  const cache = join(root, "checkpoint-segments");
  const clips = [
    { path: source, inUs: 0, outUs: 800000 },
    { path: source, inUs: 1000000, outUs: 1800000 },
  ];
  const stop = new AbortController();
  await expect(
    renderTimeline(
      { clips, output: join(first, "cut.mp4") },
      {
        renderCheckpointDirectory: cache,
        signal: stop.signal,
        onProgress: (event) => {
          if (event.stage === "Preparing segment 2/2") stop.abort();
        },
      },
    ),
  ).rejects.toThrow(/cancelled/);
  const seen: string[] = [];
  expect(
    await renderTimeline(
      { clips, output: join(second, "cut.mp4") },
      {
        renderCheckpointDirectory: cache,
        onProgress: (event) => seen.push(event.stage ?? ""),
      },
    ),
  ).toBeCloseTo(1.6);
  expect(seen).toContain("Reused segment 1/2");
  expect(seen).not.toContain("Reused segment 2/2");
}, 30000);

it("blocks a changed asset original even when it has an existing preview proxy", async () => {
  const db = openIndex(join(ctx.metadataDirectory, "index.sqlite"));
  const source = join(root, "take.mp4");
  const proxy = join(root, "saved-proxy.mp4");
  try {
    await copyFile(source, proxy);
    db.exec(`INSERT INTO jobs(asset_version,stage,status) VALUES(1,'probe','done');
      UPDATE jobs SET status='done' WHERE asset_version=1 AND stage='proxy';
      INSERT INTO artifacts(job,kind,path,checksum)
      SELECT id,'proxy','saved-proxy.mp4','fixture' FROM jobs WHERE asset_version=1 AND stage='proxy';`);
  } finally {
    db.close();
  }
  const saved = await registry.get("plan").runForJson(
    {
      title: "Verify the indexed original",
      draftOnly: true,
      beats: [
        {
          label: "Asset range",
          clips: [{ assetVersion: 1, inUs: 500000, outUs: 1500000 }],
        },
      ],
    },
    ctx,
  );
  expect(saved.value).toMatchObject({ ok: true });
  const original = await readFile(source);
  try {
    await writeFile(source, Buffer.concat([original, Buffer.from("changed")]));
    expect(
      await render.run(
        { preview: true, version: Number(saved.value.version), confirm: true },
        ctx,
      ),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining(
        "Original footage has changed for asset version",
      ),
    });
  } finally {
    await writeFile(source, original);
  }
}, 30000);
