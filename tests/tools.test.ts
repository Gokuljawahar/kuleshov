import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createToolRegistry } from "../src/commands/register-tools.js";
import {
  FileProbeError,
  MediaCancelledError,
  type MediaEngine,
  type VideoMetadata,
} from "../src/media/media-engine.js";
import { loadProjectContext } from "../src/project/context.js";

const metadata: VideoMetadata = {
  durationSeconds: 2,
  resolution: { width: 160, height: 120 },
  codec: "h264",
};

describe("registered tools using an injected media engine", () => {
  let directory: string;
  const engine = {
    checkAvailability: vi.fn<MediaEngine["checkAvailability"]>(),
    probeVideo: vi.fn<MediaEngine["probeVideo"]>(),
    trim: vi.fn<MediaEngine["trim"]>(),
    concat: vi.fn<MediaEngine["concat"]>(),
  };

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "agentcut-tools-"));
    engine.checkAvailability.mockReset();
    engine.probeVideo.mockReset().mockResolvedValue(metadata);
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("checks engine availability even when the project manifest is invalid", async () => {
    const projectFile = join(directory, ".agentcut", "project.json");
    await mkdir(join(directory, ".agentcut"));
    await writeFile(projectFile, "invalid JSON");
    const context = await loadProjectContext(directory);
    expect(context.manifest.status).toBe("unavailable");

    const components = {
      ffmpeg: { available: true, version: "ffmpeg version test" } as const,
      ffprobe: { available: true, version: "ffprobe version test" } as const,
    };
    engine.checkAvailability.mockResolvedValue({ ok: true, components });
    const registry = createToolRegistry(engine);
    expect(registry.list().map((tool) => tool.name)).toEqual([
      "doctor",
      "init",
      "trim",
      "concat",
    ]);
    const tool = registry.get("doctor");

    await expect(tool.run({}, context)).resolves.toEqual({
      ok: true,
      components,
    });
    const result = await tool.runForCli({}, context, true);
    expect(result.exitCode).toBe(0);
    expect(result.lines).toEqual([
      { stream: "stdout", text: JSON.stringify({ ok: true, ...components }) },
    ]);
    expect(await readFile(projectFile, "utf8")).toBe("invalid JSON");
  });

  it("can report components from a different media engine", async () => {
    const context = await loadProjectContext(directory);
    const components = {
      decoder: { available: true, version: "decoder version test" } as const,
    };
    engine.checkAvailability.mockResolvedValue({ ok: true, components });

    const result = await createToolRegistry(engine)
      .get("doctor")
      .runForCli({}, context, true);
    expect(result).toEqual({
      exitCode: 0,
      lines: [
        {
          stream: "stdout",
          text: JSON.stringify({ ok: true, ...components }),
        },
      ],
    });
  });

  it("preserves doctor failure output and exit code", async () => {
    const context = await loadProjectContext(directory);
    const components = {
      ffmpeg: {
        available: false,
        error: "ffmpeg was not found on PATH.",
      } as const,
      ffprobe: { available: true, version: "ffprobe version test" } as const,
    };
    engine.checkAvailability.mockResolvedValue({
      ok: false,
      components,
      installHint: "Install FFmpeg.",
    });
    const tool = createToolRegistry(engine).get("doctor");

    await expect(tool.runForCli({}, context, false)).resolves.toEqual({
      exitCode: 1,
      lines: [
        { stream: "stderr", text: components.ffmpeg.error },
        { stream: "stdout", text: components.ffprobe.version },
        { stream: "stderr", text: "Install FFmpeg." },
      ],
    });
    await expect(tool.runForCli({}, context, true)).resolves.toEqual({
      exitCode: 1,
      lines: [
        {
          stream: "stdout",
          text: JSON.stringify({
            ok: false,
            ...components,
            installHint: "Install FFmpeg.",
          }),
        },
      ],
    });
  });

  it("indexes footage using the context and publishes the new manifest to it", async () => {
    const metadataDirectory = join(directory, ".agentcut");
    const projectFile = join(metadataDirectory, "project.json");
    await mkdir(metadataDirectory);
    const identity = {
      name: "Original project",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    // Old video entries need not be valid because init rescans them.
    await writeFile(
      projectFile,
      JSON.stringify({ ...identity, videos: [null] }),
    );
    await writeFile(join(directory, "corrupt.mp4"), "");
    await writeFile(join(directory, "valid.mp4"), "");
    engine.probeVideo.mockRejectedValueOnce(new FileProbeError("Invalid data"));
    const context = await loadProjectContext(directory);
    expect(context).toMatchObject({
      root: directory,
      metadataDirectory,
      projectFile,
    });
    expect(context.manifest).toEqual({
      status: "loaded",
      project: { ...identity, videos: [null] },
    });

    const tool = createToolRegistry(engine).get("init");
    const project = {
      ...identity,
      videos: [{ path: "valid.mp4", ...metadata }],
    };
    await expect(tool.run({}, context)).resolves.toEqual({
      ok: true,
      projectFile,
      project,
      skipped: [{ path: "corrupt.mp4", reason: "Invalid data" }],
    });
    expect(engine.probeVideo.mock.calls).toEqual([
      [join(directory, "corrupt.mp4")],
      [join(directory, "valid.mp4")],
    ]);
    expect(context.manifest).toEqual({ status: "loaded", project });
    expect(JSON.parse(await readFile(projectFile, "utf8"))).toEqual(project);
  });

  it("returns a typed failure without replacing the manifest after an unexpected engine error", async () => {
    await writeFile(join(directory, "clip.mp4"), "");
    const registry = createToolRegistry(engine);
    const context = await loadProjectContext(directory);
    expect(context.manifest.status).toBe("missing");
    const tool = registry.get("init");
    await expect(tool.run({}, context)).resolves.toMatchObject({ ok: true });
    const manifest = await readFile(context.projectFile, "utf8");
    const loadedManifest = context.manifest;
    engine.probeVideo.mockRejectedValue(new Error("Engine unavailable"));

    await expect(tool.run({}, context)).resolves.toEqual({
      ok: false,
      error: "Engine unavailable",
    });
    expect(context.manifest).toBe(loadedManifest);
    expect(await readFile(context.projectFile, "utf8")).toBe(manifest);
  });

  it("forwards cancellation to probes and preserves the previous manifest", async () => {
    await writeFile(join(directory, "clip.mp4"), "");
    const registry = createToolRegistry(engine);
    const tool = registry.get("init");
    const initial = await loadProjectContext(directory);
    await expect(tool.run({}, initial)).resolves.toMatchObject({ ok: true });
    const original = await readFile(initial.projectFile, "utf8");
    const controller = new AbortController();
    const context = await loadProjectContext(directory, {
      signal: controller.signal,
    });
    engine.probeVideo.mockImplementationOnce(async (_filename, options) => {
      expect(options?.signal).toBe(controller.signal);
      controller.abort();
      throw new MediaCancelledError(controller.signal.reason);
    });
    await expect(tool.run({}, context)).resolves.toEqual({
      ok: false,
      error: "Media operation cancelled.",
    });
    expect(await readFile(context.projectFile, "utf8")).toBe(original);
  });

  it("rejects unknown input fields to both existing tools", async () => {
    const context = await loadProjectContext(directory);
    const registry = createToolRegistry(engine);
    await expect(
      registry.get("doctor").run({ unexpected: true }, context),
    ).rejects.toThrow();
    await expect(
      registry.get("init").run({ unexpected: true }, context),
    ).rejects.toThrow();
    expect(engine.checkAvailability).not.toHaveBeenCalled();
    expect(engine.probeVideo).not.toHaveBeenCalled();
  });
});
