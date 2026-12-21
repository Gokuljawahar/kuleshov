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
    directory = await mkdtemp(join(tmpdir(), "agentcut-context-"));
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
      metadataDirectory: join(directory, ".agentcut"),
      projectFile: join(directory, ".agentcut", "project.json"),
      execution,
      manifest: { status: "missing" },
    });
    await expect(access(context.metadataDirectory)).rejects.toThrow();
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
    await mkdir(join(directory, ".agentcut"));
    await writeFile(
      join(directory, ".agentcut", "project.json"),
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
