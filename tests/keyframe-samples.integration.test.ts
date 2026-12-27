import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, it, vi } from "vitest";
import { createToolRegistry } from "../src/commands/register-tools.js";
import { runExecutable } from "../src/ffmpeg/process.js";
import * as ffmpeg from "../src/ffmpeg/runner.js";
import { loadProjectContext } from "../src/project/context.js";
import { openIndex } from "../src/project/database.js";

it("samples real VFR timestamps with an unlocked, concurrent and recoverable file cache", async () => {
  const root = await mkdtemp(join(tmpdir(), "keyframe-samples-"));
  try {
    const clip = join(root, "vfr.mp4");
    const execute = ffmpeg.runFfmpeg;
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
    const original = await readFile(clip);
    const context = await loadProjectContext(root);
    const registry = createToolRegistry();
    expect(
      await registry.get("init").run({ privacy: "local" }, context),
    ).toMatchObject({ ok: true });
    expect(
      await registry.get("index").run({ momentPass: true }, context),
    ).toMatchObject({ ok: true, failed: 0 });
    const writer = openIndex(join(context.metadataDirectory, "index.sqlite"));
    try {
      const shot = Number(
        writer.prepare("SELECT id FROM shots ORDER BY id LIMIT 1").get()?.id,
      );
      const proxyPath = join(
        root,
        String(
          writer.prepare("SELECT path FROM artifacts WHERE kind='proxy'").get()
            ?.path,
        ),
      );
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
      if (!sourceProbe || !proxyProbe)
        throw new Error("Missing fixture probes.");
      expect(sourceProbe.start).toBe(3);
      expect(
        new Set(
          proxyProbe.points.slice(1).map((n, i) => n - proxyProbe.points[i]!),
        ).size,
      ).toBeGreaterThan(1);
      const frames = registry.get("keyframes");
      const abort = new AbortController();
      let extractions = 0;
      let cancelNext = false;
      let failNext = false;
      const spy = vi
        .spyOn(ffmpeg, "runFfmpeg")
        .mockImplementation(async (args, options) => {
          writer.exec(
            "BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS writer_probe (x INTEGER); INSERT INTO writer_probe VALUES(1); COMMIT",
          );
          if (args.includes("-copyts")) {
            extractions++;
            if (cancelNext) abort.abort();
            if (failNext) {
              await writeFile(args.at(-1)!, "partial");
              throw new Error("Injected extraction failure");
            }
          }
          return execute(args, options);
        });
      try {
        const legacy = await frames.run({ shot }, context);
        expect(legacy).toMatchObject({
          ok: true,
          shot,
          keyframes: [expect.any(String)],
        });
        const args = frames.parseCliInput([], {
          file: "vfr.mp4",
          count: "12",
          "start-us": "0",
          "end-us": "7000000",
        });
        const [one, two] = await Promise.all([
          frames.runForJson(args, context),
          frames.runForJson(args, context),
        ]);
        expect(one.value, JSON.stringify(one.value)).toMatchObject({
          ok: true,
          file: "vfr.mp4",
        });
        expect(two.value).toEqual(one.value);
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
        expect(
          Number(
            writer.prepare("SELECT count(*) AS n FROM writer_probe").get()?.n,
          ),
        ).toBeGreaterThan(1);
        const after = extractions;
        expect((await frames.runForJson(args, context)).value).toEqual(
          one.value,
        );
        expect(extractions).toBe(after);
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
          frames.run(
            { file: "vfr.mp4", startUs: 0, endUs: 100_000_000 },
            context,
          ),
        ).resolves.toMatchObject({
          ok: false,
          error: expect.stringContaining("inside"),
        });
        const cache = dirname(dirname(join(root, stills[0]!.path)));
        await rm(join(root, stills[0]!.path));
        expect((await frames.runForJson(args, context)).value).toEqual(
          one.value,
        );
        expect(extractions).toBeGreaterThan(after);
        failNext = true;
        const fresh = {
          file: "vfr.mp4",
          count: 3,
          startUs: 0,
          endUs: 6_000_000,
        };
        await expect(frames.run(fresh, context)).resolves.toMatchObject({
          ok: false,
          error: "Injected extraction failure",
        });
        failNext = false;
        cancelNext = true;
        await expect(
          frames.run(fresh, {
            ...context,
            execution: { signal: abort.signal },
          }),
        ).resolves.toMatchObject({ ok: false });
        cancelNext = false;
        expect(
          (await readdir(cache)).some((name) => name.startsWith(".tmp-")),
        ).toBe(false);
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
      } finally {
        spy.mockRestore();
      }
    } finally {
      writer.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 45000);
