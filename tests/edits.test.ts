import {
  access,
  link,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createToolRegistry } from "../src/commands/register-tools.js";
import { MediaEditError, type EditResult } from "../src/media/editing.js";
import type { MediaEngine } from "../src/media/media-engine.js";
import { loadProjectContext } from "../src/project/context.js";

const copied: EditResult = { mode: "copy", reason: "mock stream copy" };

describe("editing tools with a mocked media engine", () => {
  let directory: string;
  const engine = {
    checkAvailability: vi.fn<MediaEngine["checkAvailability"]>(),
    probeVideo: vi.fn<MediaEngine["probeVideo"]>(),
    trim: vi.fn<MediaEngine["trim"]>(),
    concat: vi.fn<MediaEngine["concat"]>(),
  };

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "kuleshov-edits-"));
    await writeFile(join(directory, "first clip.mp4"), "first source");
    await writeFile(join(directory, "second.mp4"), "second source");
    engine.trim.mockReset().mockImplementation(async ({ output }) => {
      await writeFile(output, "trim output");
      return copied;
    });
    engine.concat.mockReset().mockImplementation(async ({ output }) => {
      await writeFile(output, "concat output");
      return { mode: "normalize", reason: "mock normalization" };
    });
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("parses trim times, stages the output, and records the successful operation", async () => {
    const context = await loadProjectContext(directory);
    const tool = createToolRegistry(engine).get("trim");
    const result = await tool.run(
      { input: "first clip.mp4", start: "00:00:01.250", end: "2.5" },
      context,
    );
    const output = join(directory, "renders", "first clip-trim-1.25s-2.5s.mp4");
    expect(result).toEqual({ ok: true, ...copied, output });
    expect(engine.trim).toHaveBeenCalledWith(
      {
        input: join(directory, "first clip.mp4"),
        output: expect.stringMatching(
          /[\\/]\.kuleshov-[^\\/]+[\\/]render\.mp4$/,
        ),
        startSeconds: 1.25,
        endSeconds: 2.5,
      },
      undefined,
    );
    expect(await readFile(output, "utf8")).toBe("trim output");
    expect(await readFile(join(directory, "first clip.mp4"), "utf8")).toBe(
      "first source",
    );
    expect(await readdir(join(directory, "renders"))).toEqual([
      "first clip-trim-1.25s-2.5s.mp4",
    ]);
    const history = JSON.parse(
      (
        await readFile(join(directory, ".kuleshov", "history.jsonl"), "utf8")
      ).trim(),
    );
    expect(history).toEqual({
      timestamp: expect.any(String),
      tool: "trim",
      input: { path: "first clip.mp4", start: 1.25, end: 2.5 },
      output: "renders/first clip-trim-1.25s-2.5s.mp4",
    });
    expect(new Date(history.timestamp).toISOString()).toBe(history.timestamp);
  });

  it("keeps nested paths usable after moving a project with absolute CLI inputs and outputs", async () => {
    const root = join(directory, "original");
    const moved = join(directory, "moved");
    await mkdir(join(root, "raw"), { recursive: true });
    const input = join(root, "raw", "shot.mp4");
    await writeFile(input, "camera original");
    const output = join(root, "edits", "cut.mp4");
    await expect(
      createToolRegistry(engine)
        .get("trim")
        .run(
          { input, output, start: 0, end: 2 },
          await loadProjectContext(root),
        ),
    ).resolves.toMatchObject({ ok: true, output });
    await rename(root, moved);
    const history = await readFile(
      join(moved, ".kuleshov", "history.jsonl"),
      "utf8",
    );
    const entry = JSON.parse(history);
    expect(entry).toMatchObject({
      input: { path: "raw/shot.mp4" },
      output: "edits/cut.mp4",
    });
    expect(await readFile(join(moved, entry.input.path), "utf8")).toBe(
      "camera original",
    );
    expect(await readFile(join(moved, entry.output), "utf8")).toBe(
      "trim output",
    );
  });

  it.each([
    { start: "00:99:00", end: 2 },
    { start: 2, end: 1 },
    { start: -1, end: 1 },
    { start: 2, end: 2 },
  ])(
    "rejects invalid trim ranges %j before invoking FFmpeg",
    async ({ start, end }) => {
      const context = await loadProjectContext(directory);
      await expect(
        createToolRegistry(engine)
          .get("trim")
          .run({ input: "first clip.mp4", start, end }, context),
      ).rejects.toThrow();
      expect(engine.trim).not.toHaveBeenCalled();
    },
  );

  it("reports missing inputs and out-of-duration engine errors without publishing history", async () => {
    const context = await loadProjectContext(directory);
    const tool = createToolRegistry(engine).get("trim");
    await expect(
      tool.run({ input: "missing.mp4", start: 0, end: 1 }, context),
    ).resolves.toEqual({
      ok: false,
      error: "Input file not found: missing.mp4",
    });
    expect(engine.trim).not.toHaveBeenCalled();
    engine.trim.mockRejectedValueOnce(
      new MediaEditError("Trim end exceeds input duration."),
    );
    await expect(
      tool.run({ input: "first clip.mp4", start: 0, end: 100 }, context),
    ).resolves.toEqual({
      ok: false,
      error: "Trim end exceeds input duration.",
    });
    await expect(
      access(join(directory, ".kuleshov", "history.jsonl")),
    ).rejects.toThrow();
    expect(await readdir(join(directory, "renders"))).toEqual([]);
  });

  it("protects source aliases and refuses existing output unless forced", async () => {
    const context = await loadProjectContext(directory);
    const tool = createToolRegistry(engine).get("trim");
    const input = { input: "first clip.mp4", start: 0, end: 1 };
    await link(join(directory, "first clip.mp4"), join(directory, "alias.mp4"));
    for (const path of ["./first clip.mp4", "alias.mp4"]) {
      await expect(
        tool.run({ ...input, output: path, force: true }, context),
      ).resolves.toMatchObject({
        ok: false,
        error: expect.stringContaining("overwrite source footage"),
      });
    }
    const output = join(directory, "custom.mp4");
    await writeFile(output, "previous output");
    await expect(
      tool.run({ ...input, output }, context),
    ).resolves.toMatchObject({
      ok: false,
      error: expect.stringContaining("--force"),
    });
    expect(engine.trim).not.toHaveBeenCalled();
    expect(await readFile(output, "utf8")).toBe("previous output");
    await expect(
      tool.run({ ...input, output, force: true }, context),
    ).resolves.toMatchObject({
      ok: true,
      output,
    });
    expect(await readFile(output, "utf8")).toBe("trim output");
    expect(await readFile(join(directory, "first clip.mp4"), "utf8")).toBe(
      "first source",
    );
    expect(await readFile(join(directory, "alias.mp4"), "utf8")).toBe(
      "first source",
    );
  });

  it("protects indexed footage even when it is not selected for this edit", async () => {
    await mkdir(join(directory, ".kuleshov"));
    await writeFile(
      join(directory, ".kuleshov", "project.json"),
      JSON.stringify({
        name: "project",
        createdAt: "2026-01-01T00:00:00.000Z",
        videos: [{ path: "second.mp4" }],
      }),
    );
    const context = await loadProjectContext(directory);
    const result = await createToolRegistry(engine).get("trim").run(
      {
        input: "first clip.mp4",
        start: 0,
        end: 1,
        output: "second.mp4",
        force: true,
      },
      context,
    );
    expect(result).toMatchObject({
      ok: false,
      error: expect.stringContaining("overwrite source footage"),
    });
    expect(engine.trim).not.toHaveBeenCalled();
    expect(await readFile(join(directory, "second.mp4"), "utf8")).toBe(
      "second source",
    );
  });

  it("joins ordered inputs and appends a second operation to history", async () => {
    const context = await loadProjectContext(directory);
    const registry = createToolRegistry(engine);
    await expect(
      registry
        .get("trim")
        .run({ input: "first clip.mp4", start: 0, end: 1 }, context),
    ).resolves.toMatchObject({ ok: true });
    const output = join(directory, "renders", "concat-second-2-clips.mp4");
    const paths = [
      join(directory, "second.mp4"),
      join(directory, "first clip.mp4"),
    ];
    await expect(
      registry
        .get("concat")
        .run({ inputs: ["second.mp4", "first clip.mp4"] }, context),
    ).resolves.toEqual({
      ok: true,
      mode: "normalize",
      reason: "mock normalization",
      output,
    });
    expect(engine.concat).toHaveBeenCalledWith(
      {
        inputs: paths,
        output: expect.stringMatching(
          /[\\/]\.kuleshov-[^\\/]+[\\/]render\.mp4$/,
        ),
      },
      undefined,
    );
    expect(await readFile(output, "utf8")).toBe("concat output");
    const history = (
      await readFile(join(directory, ".kuleshov", "history.jsonl"), "utf8")
    )
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(history).toHaveLength(2);
    expect(history[1]).toEqual({
      timestamp: expect.any(String),
      tool: "concat",
      input: { paths: ["second.mp4", "first clip.mp4"] },
      output: "renders/concat-second-2-clips.mp4",
    });
  });

  it.each([
    { resolution: "0x720" },
    { resolution: "1279x720" },
    { resolution: "hd" },
    { fps: "0" },
    { fps: "24/0" },
    { fps: "25,scale=1:1" },
    { fps: -5 },
  ])(
    "rejects invalid concat settings %j before rendering",
    async (settings) => {
      const context = await loadProjectContext(directory);
      await expect(
        createToolRegistry(engine)
          .get("concat")
          .run(
            { inputs: ["first clip.mp4", "second.mp4"], ...settings },
            context,
          ),
      ).rejects.toThrow();
      expect(engine.concat).not.toHaveBeenCalled();
    },
  );

  it("rejects too few or missing concat inputs and leaves partial renders unpublished", async () => {
    const context = await loadProjectContext(directory);
    const tool = createToolRegistry(engine).get("concat");
    await expect(
      tool.run({ inputs: ["first clip.mp4"] }, context),
    ).rejects.toThrow("at least two");
    await expect(
      tool.run({ inputs: ["first clip.mp4", "missing.mp4"] }, context),
    ).resolves.toMatchObject({
      ok: false,
      error: "Input file not found: missing.mp4",
    });
    expect(engine.concat).not.toHaveBeenCalled();
    engine.concat.mockImplementationOnce(async ({ output }) => {
      await writeFile(output, "incomplete");
      throw new Error("FFmpeg failed");
    });
    await expect(
      tool.run({ inputs: ["first clip.mp4", "second.mp4"] }, context),
    ).resolves.toEqual({ ok: false, error: "FFmpeg failed" });
    expect(await readdir(join(directory, "renders"))).toEqual([]);
    await expect(
      access(join(directory, ".kuleshov", "history.jsonl")),
    ).rejects.toThrow();
  });

  it("keeps the prior forced output when history cannot be recorded", async () => {
    const output = join(directory, "existing.mp4");
    await writeFile(output, "prior output");
    await mkdir(join(directory, ".kuleshov", "history.jsonl"), {
      recursive: true,
    });
    const context = await loadProjectContext(directory);
    const tool = createToolRegistry(engine).get("concat");
    await expect(
      tool.run(
        { inputs: ["first clip.mp4", "second.mp4"], output, force: true },
        context,
      ),
    ).resolves.toMatchObject({
      ok: false,
      error: expect.stringContaining("History must be a regular file"),
    });
    expect(await readFile(output, "utf8")).toBe("prior output");
    expect(
      (await readdir(directory)).filter((name) =>
        name.startsWith(".kuleshov-"),
      ),
    ).toEqual([]);
  });

  it("allows only one non-forced concurrent publication to the same output", async () => {
    const context = await loadProjectContext(directory);
    const tool = createToolRegistry(engine).get("trim");
    const input = { input: "first clip.mp4", start: 0, end: 1 };
    const results = await Promise.all([
      tool.run(input, context),
      tool.run(input, context),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.find((result) => !result.ok)).toMatchObject({
      error: expect.stringContaining("--force"),
    });
    expect(
      (await readFile(join(directory, ".kuleshov", "history.jsonl"), "utf8"))
        .trim()
        .split("\n"),
    ).toHaveLength(1);
  });
});
