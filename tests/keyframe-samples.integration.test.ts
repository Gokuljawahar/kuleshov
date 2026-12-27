import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createToolRegistry } from "../src/commands/register-tools.js";
import { runExecutable } from "../src/ffmpeg/process.js";
import * as ffmpeg from "../src/ffmpeg/runner.js";
import { loadProjectContext } from "../src/project/context.js";
import { openIndex } from "../src/project/database.js";

const execute = ffmpeg.runFfmpeg;
let root: string;
let clip: string;
let proxyPath: string;
let shot: number;
let context: Awaited<ReturnType<typeof loadProjectContext>>;
let registry: ReturnType<typeof createToolRegistry>;
let writer: ReturnType<typeof openIndex> | undefined;
let args: ReturnType<ReturnType<typeof keyframes>["parseCliInput"]>;

function keyframes() {
  return registry.get("keyframes");
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "keyframe-samples-"));
  clip = join(root, "vfr.mp4");
  await execute([
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=s=96x64:r=10:d=8",
    "-vf",
    "select=not(mod(n\\,13))+not(mod(n\\,19))",
    "-fps_mode",
    "vfr",
    "-c:v",
    "libx264",
    "-output_ts_offset",
    "3",
    clip,
  ]);
  context = await loadProjectContext(root);
  registry = createToolRegistry();
  expect(
    await registry.get("init").run({ privacy: "local" }, context),
  ).toMatchObject({ ok: true });
  expect(
    await registry.get("index").run({ momentPass: true }, context),
  ).toMatchObject({ ok: true, failed: 0 });
  writer = openIndex(join(context.metadataDirectory, "index.sqlite"));
  shot = Number(
    writer.prepare("SELECT id FROM shots ORDER BY id LIMIT 1").get()?.id,
  );
  proxyPath = join(
    root,
    String(
      writer.prepare("SELECT path FROM artifacts WHERE kind='proxy'").get()
        ?.path,
    ),
  );
  const frames = keyframes();
  args = frames.parseCliInput([], {
    file: "vfr.mp4",
    count: "12",
    "start-us": "0",
    "end-us": "7000000",
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  writer?.close();
  writer = undefined;
  await rm(root, { recursive: true, force: true });
});

it("returns actual timestamps and matching JPEGs for irregular VFR frames", async () => {
  const [sourceProbe, proxyProbe] = await Promise.all(
    [clip, proxyPath].map(async (path) => {
      const output = await runExecutable("ffprobe", [
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_frames",
        "-show_entries",
        "format=start_time:frame=best_effort_timestamp_time",
        "-of",
        "json",
        path,
      ]);
      const parsed = JSON.parse(output) as {
        format: { start_time: string };
        frames: { best_effort_timestamp_time: string }[];
      };
      return {
        start: Number(parsed.format.start_time),
        points: parsed.frames.map((f) =>
          Math.round(
            (Number(f.best_effort_timestamp_time) -
              Number(parsed.format.start_time)) *
              1e6,
          ),
        ),
      };
    }),
  );
  if (!sourceProbe || !proxyProbe) throw new Error("Missing fixture probes.");
  expect(sourceProbe.start).toBe(3);
  expect(
    new Set(proxyProbe.points.slice(1).map((n, i) => n - proxyProbe.points[i]!))
      .size,
  ).toBeGreaterThan(1);

  const one = await keyframes().runForJson(args, context);
  expect(one.value, JSON.stringify(one.value)).toMatchObject({
    ok: true,
    file: "vfr.mp4",
  });
  const stills = one.value.samples as {
    requestedTimeUs: number;
    sourceTimeUs: number;
    path: string;
  }[];
  expect(stills.length).toBeGreaterThan(3);
  expect(stills.length).toBeLessThan(12);
  expect(new Set(stills.map((still) => still.sourceTimeUs)).size).toBe(
    stills.length,
  );
  for (const still of stills) {
    expect(still.sourceTimeUs).toBeLessThan(7_000_000);
    expect(
      proxyProbe.points.some(
        (time) => Math.abs(time - still.sourceTimeUs) <= 1,
      ),
    ).toBe(true);
    expect(
      sourceProbe.points.some(
        (time) => Math.abs(time - still.sourceTimeUs) <= 1,
      ),
    ).toBe(true);
    // Independently select the timestamped proxy frame and compare decoded pixels.
    const image = join(root, still.path);
    const raw = [
      "-v",
      "error",
      "-frames:v",
      "1",
      "-pix_fmt",
      "rgb24",
      "-f",
      "rawvideo",
      "-",
    ];
    const actual = await execute(["-i", image, ...raw], {
      stdoutEncoding: "latin1",
    });
    const found = proxyProbe.points.findIndex(
      (time) => Math.abs(time - still.sourceTimeUs) <= 1,
    );
    const expectedJpeg = join(root, "independent.jpg");
    await execute([
      "-v",
      "error",
      "-y",
      "-i",
      proxyPath,
      "-vf",
      `select=eq(n\\,${found})`,
      "-frames:v",
      "1",
      "-q:v",
      "2",
      expectedJpeg,
    ]);
    expect(actual).toBe(
      await execute(["-i", expectedJpeg, ...raw], {
        stdoutEncoding: "latin1",
      }),
    );
  }
}, 45000);

it("rejects invalid ranges and counts and handles a one-frame sample", async () => {
  const frames = keyframes();
  const narrow = await frames.runForJson(
    { file: "vfr.mp4", startUs: 0, endUs: 1, count: 12 },
    context,
  );
  expect(narrow.value, JSON.stringify(narrow.value)).toMatchObject({
    ok: true,
    samples: [{ requestedTimeUs: 0, sourceTimeUs: 0 }],
  });
  for (const invalid of [
    { file: "vfr.mp4", startUs: 0 },
    { file: "vfr.mp4", startUs: 2, endUs: 1 },
    { shot, count: 0 },
    { shot, count: 13 },
  ])
    await expect(frames.run(invalid, context)).rejects.toThrow();
  await expect(
    frames.run({ file: "vfr.mp4", startUs: 0, endUs: 100_000_000 }, context),
  ).resolves.toMatchObject({
    ok: false,
    error: expect.stringContaining("inside"),
  });
});

it("returns one complete consistent cache result to simultaneous identical requests", async () => {
  const frames = keyframes();
  const [one, two] = await Promise.all([
    frames.runForJson(args, context),
    frames.runForJson(args, context),
  ]);
  expect(one.value, JSON.stringify(one.value)).toMatchObject({
    ok: true,
    file: "vfr.mp4",
  });

  expect(two.value).toEqual(one.value);
}, 45000);

it("allows a second database connection to write while FFmpeg extracts legacy and sampled frames", async () => {
  if (!writer) throw new Error("Missing writer connection");
  const connection = writer;
  vi.spyOn(ffmpeg, "runFfmpeg").mockImplementation(async (command, options) => {
    connection.exec(
      "BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS writer_probe (x INTEGER); INSERT INTO writer_probe VALUES(1); COMMIT",
    );
    return execute(command, options);
  });
  const frames = keyframes();
  const legacy = await frames.run({ shot }, context);
  expect(legacy).toMatchObject({
    ok: true,
    shot,
    keyframes: [expect.any(String)],
  });

  const one = await frames.runForJson(
    { file: "vfr.mp4", count: 1, startUs: 0, endUs: 7_000_000 },
    context,
  );
  expect(one.value, JSON.stringify(one.value)).toMatchObject({
    ok: true,
    file: "vfr.mp4",
  });
  expect(
    Number(
      connection.prepare("SELECT count(*) AS n FROM writer_probe").get()?.n,
    ),
  ).toBeGreaterThan(1);
});

it("reuses cached results and repairs a missing cached JPEG", async () => {
  let extractions = 0;
  vi.spyOn(ffmpeg, "runFfmpeg").mockImplementation(async (command, options) => {
    if (command.includes("-copyts")) extractions++;
    return execute(command, options);
  });
  const frames = keyframes();
  const one = await frames.runForJson(args, context);
  expect(one.value, JSON.stringify(one.value)).toMatchObject({
    ok: true,
    file: "vfr.mp4",
  });

  const stills = one.value.samples as { path: string }[];
  const after = extractions;
  expect((await frames.runForJson(args, context)).value).toEqual(one.value);
  expect(extractions).toBe(after);
  await rm(join(root, stills[0]!.path));
  expect((await frames.runForJson(args, context)).value).toEqual(one.value);
  expect(extractions).toBeGreaterThan(after);
}, 45000);

it("cleans partial files after extraction failure and cancellation", async () => {
  const abort = new AbortController();
  let cancelNext = false;
  vi.spyOn(ffmpeg, "runFfmpeg").mockImplementation(async (command, options) => {
    if (cancelNext) {
      abort.abort();
      return execute(command, options);
    }
    await writeFile(command.at(-1)!, "partial");
    throw new Error("Injected extraction failure");
  });
  const frames = keyframes();
  const fresh = { file: "vfr.mp4", count: 3, startUs: 0, endUs: 6_000_000 };
  await expect(frames.run(fresh, context)).resolves.toMatchObject({
    ok: false,
    error: "Injected extraction failure",
  });
  cancelNext = true;
  await expect(
    frames.run(fresh, { ...context, execution: { signal: abort.signal } }),
  ).resolves.toMatchObject({ ok: false });
  const cache = join(context.metadataDirectory, "cache", "keyframe-samples");
  expect((await readdir(cache)).some((name) => name.startsWith(".tmp-"))).toBe(
    false,
  );
  expect(await readdir(cache)).toEqual([]);
});

it("verifies the original and proxy before serving cached stills", async () => {
  const original = await readFile(clip);
  const frames = keyframes();
  const one = await frames.runForJson(
    { file: "vfr.mp4", count: 1, startUs: 0, endUs: 7_000_000 },
    context,
  );
  expect(one.value, JSON.stringify(one.value)).toMatchObject({
    ok: true,
    file: "vfr.mp4",
  });
  expect(await readFile(clip)).toEqual(original);
  const beforeProxy = await stat(proxyPath);
  await rm(proxyPath);
  await expect(frames.run(args, context)).resolves.toMatchObject({
    ok: false,
    error: expect.stringContaining("Missing proxy"),
  });
  expect(beforeProxy.size).toBeGreaterThan(0);
  await writeFile(clip, "changed source");
  await expect(frames.run(args, context)).resolves.toMatchObject({
    ok: false,
    error: expect.stringContaining("Original footage changed"),
  });
});
