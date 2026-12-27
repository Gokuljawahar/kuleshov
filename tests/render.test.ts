import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createToolRegistry } from "../src/commands/register-tools.js";
import { loadProjectContext } from "../src/project/context.js";
import { connect } from "../src/project/database.js";
import { FfmpegEngine } from "../src/ffmpeg/engine.js";
import { inspectEditMedia } from "../src/ffmpeg/edit-probe.js";
import { runFfmpeg } from "../src/ffmpeg/runner.js";

it("reports a missing current plan before encoding", async () => {
  const root = await mkdtemp(join(tmpdir(), "render-empty-"));
  try {
    const engine = new FfmpegEngine(),
      encode = vi
        .spyOn(engine, "preview")
        .mockRejectedValue(new Error("Unexpected encode"));
    const render = createToolRegistry(engine).get("render");
    expect(
      await render.run({ preview: true }, await loadProjectContext(root)),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining("No current plan"),
    });
    expect(encode).not.toHaveBeenCalled();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("renders nonlinear clips in order, falls back to source, reuses the preview and enables undo", async () => {
  const root = await mkdtemp(join(tmpdir(), "preview-plan-"));
  try {
    const engine = new FfmpegEngine(),
      encode = vi.spyOn(engine, "preview"),
      registry = createToolRegistry(engine);
    const ctx = await loadProjectContext(root);
    await runFfmpeg([
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=red:s=160x90:r=24:d=2",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=400:duration=2",
      "-c:v",
      "libx264",
      "-c:a",
      "aac",
      join(root, "red.mp4"),
    ]);
    await runFfmpeg([
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=blue:s=128x96:r=12:d=2",
      "-c:v",
      "libx264",
      join(root, "blue.mp4"),
    ]);
    expect(
      await registry.get("init").run({ privacy: "local" }, ctx),
    ).toMatchObject({ ok: true });
    expect(await registry.get("index").run({}, ctx)).toMatchObject({
      ok: true,
      failed: 0,
    });
    const db = connect(join(ctx.metadataDirectory, "index.sqlite"), true);
    const lookup = db.prepare(
      `SELECT s.id,f.path FROM shots s JOIN asset_versions v ON v.id=s.asset_version JOIN assets a ON a.id=v.asset JOIN jobs j ON j.asset_version=v.id JOIN artifacts f ON f.job=j.id WHERE f.kind='proxy' AND a.path=?`,
    );
    const red = lookup.get("red.mp4")!,
      blue = lookup.get("blue.mp4")!;
    db.close();
    await rm(join(root, String(red.path)));
    await rm(join(root, "blue.mp4"));
    const plan = registry.get("plan"),
      render = registry.get("render"),
      undo = registry.get("undo");
    const clips = [
      { shot: blue.id, inUs: 1030000, outUs: 1640000 },
      { shot: red.id, inUs: 350000, outUs: 1090000 },
      { shot: blue.id, inUs: 0, outUs: 570000 },
    ];
    const draft = {
      title: "Return to blue",
      beats: [{ label: "turn", clips }],
    };
    expect(await plan.run(draft, ctx)).toMatchObject({ ok: true, version: 1 });
    expect(await plan.run({ ...draft, confirm: true }, ctx)).toMatchObject({
      ok: true,
      version: 2,
    });
    const args = render.parseCliInput([], { preview: true });
    const estimate = await render.run(args, ctx);
    expect(estimate).toMatchObject({
      ok: false,
      status: "confirmation_required",
      estimate: { sourceMinutes: 1.92 / 60, outputBytes: expect.any(Number) },
    });
    expect(await readdir(ctx.metadataDirectory)).not.toContain("previews");
    expect(encode).not.toHaveBeenCalled();
    const result = await render.runForJson(
      { preview: true, confirm: true },
      ctx,
    );
    expect(result.value, String(result.value.error ?? "")).toMatchObject({
      ok: true,
      version: 2,
      reused: false,
      path: ".kuleshov/previews/plan-2.mp4",
      elapsedSeconds: expect.any(Number),
    });
    const file = join(root, String(result.value.path));
    const info = await inspectEditMedia(file);
    expect(info.video).toMatchObject({
      codec_name: "h264",
      height: 540,
      r_frame_rate: "30/1",
    });
    expect(info.audio).toMatchObject({
      codec_name: "aac",
      sample_rate: "48000",
      channels: 2,
    });
    expect(Math.abs(info.durationSeconds - 1.92)).toBeLessThan(0.1);
    expect(result.value.durationSeconds).toBe(info.durationSeconds);
    for (const [time, channel] of [
      [0.2, 2],
      [0.9, 0],
      [1.6, 2],
    ] as const) {
      const pixel = await runFfmpeg(
        [
          "-v",
          "error",
          "-ss",
          String(time),
          "-i",
          file,
          "-map",
          "0:v:0",
          "-frames:v",
          "1",
          "-vf",
          "crop=2:2,scale=1:1,format=rgb24",
          "-f",
          "rawvideo",
          "-",
        ],
        { stdoutEncoding: "latin1" },
      );
      expect(pixel.charCodeAt(channel)).toBeGreaterThan(200);
    }
    const history = join(ctx.metadataDirectory, "history.jsonl"),
      before = await readFile(history, "utf8");
    expect(await undo.run({}, ctx)).toEqual({
      ok: true,
      previous: 2,
      version: 1,
    });
    expect(
      await render.run(
        render.parseCliInput([], { preview: true, version: "2" }),
        ctx,
      ),
    ).toMatchObject({ ok: true, version: 2, reused: true });
    expect(encode).toHaveBeenCalledTimes(1);
    expect(
      before
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
        .at(-1),
    ).toMatchObject({
      tool: "render",
      input: { version: 2 },
      output: ".kuleshov/previews/plan-2.mp4",
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 30000);
