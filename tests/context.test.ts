import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  InvalidManifestError,
  loadProjectContext,
  writeProjectManifest,
} from "../src/project/context.js";

describe("ProjectContext", () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "kuleshov-context-"));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("resolves paths and carries execution options without creating a missing manifest", async () => {
    const execution = {
      signal: new AbortController().signal,
      onProgress: vi.fn(),
    };
    const context = await loadProjectContext(join(directory, "."), execution);
    expect(context).toEqual({
      root: directory,
      metadataDirectory: join(directory, ".kuleshov"),
      projectFile: join(directory, ".kuleshov", "project.json"),
      execution,
      manifest: { status: "missing" },
    });
    await expect(access(context.metadataDirectory)).rejects.toThrow();
  });

  it("migrates the whole legacy directory once before reading the manifest", async () => {
    const legacy = join(directory, ".agentcut");
    await mkdir(legacy);
    const project = { name: "Existing", createdAt: "2026-01-01", videos: [] };
    await writeFile(join(legacy, "project.json"), JSON.stringify(project));
    await writeFile(join(legacy, "history.jsonl"), "original history");
    const context = await loadProjectContext(directory);
    expect(context.manifest).toEqual({ status: "loaded", project });
    await expect(access(legacy)).rejects.toMatchObject({ code: "ENOENT" });
    await loadProjectContext(directory);
    expect(
      await readFile(join(directory, ".kuleshov", "history.jsonl"), "utf8"),
    ).toBe("original history");
  });

  it("converts legacy trim and concat paths while retaining extra fields and incomplete lines", async () => {
    const legacy = join(directory, ".agentcut");
    await mkdir(legacy);
    const shot = join(directory, "raw", "shot.mp4");
    const trim = {
      tool: "trim",
      timestamp: "2026-12-21",
      input: { path: shot, start: 0, end: 1 },
      output: join(directory, "cut.mp4"),
    };
    const concat = {
      tool: "concat",
      input: { paths: [shot, trim.output] },
      output: join(directory, "renders", "out.mp4"),
    };
    await writeFile(
      join(legacy, "history.jsonl"),
      [JSON.stringify(trim), JSON.stringify(concat), "partial"].join("\n"),
    );
    const context = await loadProjectContext(directory);
    const lines = (
      await readFile(join(context.metadataDirectory, "history.jsonl"), "utf8")
    ).split("\n");
    expect(JSON.parse(lines[0] ?? "")).toEqual({
      ...trim,
      input: { ...trim.input, path: "raw/shot.mp4" },
      output: "cut.mp4",
    });
    expect(JSON.parse(lines[1] ?? "")).toEqual({
      tool: "concat",
      input: { paths: ["raw/shot.mp4", "cut.mp4"] },
      output: "renders/out.mp4",
    });
    expect(lines[2]).toBe("partial");
  });

  it("leaves both project directories intact on a migration conflict", async () => {
    for (const folder of [".agentcut", ".kuleshov"]) {
      await mkdir(join(directory, folder));
      await writeFile(join(directory, folder, "history.jsonl"), folder);
    }
    await expect(loadProjectContext(directory)).rejects.toThrow(/reconcile/);
    for (const folder of [".agentcut", ".kuleshov"]) {
      expect(
        await readFile(join(directory, folder, "history.jsonl"), "utf8"),
      ).toBe(folder);
    }
  });

  it("updates the manifest in the context and leaves no temporary files after writing", async () => {
    const project = {
      name: "project",
      createdAt: "2026-12-21T00:00:00.000Z",
      videos: [],
    };
    const context = await loadProjectContext(directory);
    await writeProjectManifest(context, project);
    expect(context.manifest).toEqual({ status: "loaded", project });
    expect(JSON.parse(await readFile(context.projectFile, "utf8"))).toEqual(
      project,
    );
    expect(await readdir(context.metadataDirectory)).toEqual(["project.json"]);
    expect((await loadProjectContext(directory)).manifest).toEqual(
      context.manifest,
    );
  });

  it("retains an actionable manifest error for project tools while allowing the context to load", async () => {
    await mkdir(join(directory, ".kuleshov"));
    await writeFile(
      join(directory, ".kuleshov", "project.json"),
      JSON.stringify({ name: "project", createdAt: "invalid", videos: [] }),
    );
    const context = await loadProjectContext(directory);
    expect(context.manifest).toMatchObject({
      status: "unavailable",
      error: expect.any(InvalidManifestError),
    });
    expect(await readFile(context.projectFile, "utf8")).toContain("invalid");
  });
});
