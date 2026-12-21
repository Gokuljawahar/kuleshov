import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initProject } from "../src/commands/init.js";
import type { VideoMetadata } from "../src/ffmpeg/probe.js";

const metadata: VideoMetadata = {
  durationSeconds: 2,
  resolution: { width: 160, height: 120 },
  codec: "h264",
};

describe("initProject", () => {
  let directory: string;
  const probe = vi.fn<(filename: string) => Promise<VideoMetadata>>();

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "agentcut-unit-"));
    probe.mockReset().mockResolvedValue(metadata);
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("indexes sorted video files and writes a project manifest", async () => {
    await writeFile(join(directory, "second.MOV"), "");
    await writeFile(join(directory, "first clip.mp4"), "");
    await writeFile(join(directory, "notes.txt"), "");
    await mkdir(join(directory, "folder.mp4"));

    const { project, projectFile } = await initProject(directory, probe);

    expect(project.name).toBe(basename(directory));
    expect(new Date(project.createdAt).toISOString()).toBe(project.createdAt);
    expect(project.videos).toEqual([
      { path: "first clip.mp4", ...metadata },
      { path: "second.MOV", ...metadata },
    ]);
    expect(probe.mock.calls).toEqual([
      [join(directory, "first clip.mp4")],
      [join(directory, "second.MOV")],
    ]);
    expect(projectFile).toBe(join(directory, ".agentcut", "project.json"));
    expect(JSON.parse(await readFile(projectFile, "utf8"))).toEqual(project);
  });

  it("creates an empty manifest when no footage is present", async () => {
    const { project } = await initProject(directory, probe);
    expect(project.videos).toEqual([]);
    expect(probe).not.toHaveBeenCalled();
  });

  it("refreshes the video list while preserving the original identity on rerun", async () => {
    await writeFile(join(directory, "old.mp4"), "");
    const first = await initProject(directory, probe);
    await writeFile(
      first.projectFile,
      JSON.stringify({ ...first.project, name: "My project" }),
    );
    await rm(join(directory, "old.mp4"));
    await writeFile(join(directory, "new.mov"), "");

    const second = await initProject(directory, probe);

    expect(second.project).toEqual({
      name: "My project",
      createdAt: first.project.createdAt,
      videos: [{ path: "new.mov", ...metadata }],
    });
    expect(JSON.parse(await readFile(second.projectFile, "utf8"))).toEqual(
      second.project,
    );
  });

  it("preserves an existing manifest if probing fails", async () => {
    await writeFile(join(directory, "clip.mp4"), "");
    const { projectFile } = await initProject(directory, probe);
    const original = await readFile(projectFile, "utf8");
    probe.mockRejectedValue(new Error("Cannot read video"));

    await expect(initProject(directory, probe)).rejects.toThrow(
      "Cannot read video",
    );
    expect(await readFile(projectFile, "utf8")).toBe(original);
  });

  it("leaves no manifest when the first probe fails", async () => {
    await writeFile(join(directory, "clip.mp4"), "");
    probe.mockRejectedValue(new Error("Cannot read video"));

    await expect(initProject(directory, probe)).rejects.toThrow(
      "Cannot read video",
    );
    await expect(
      access(join(directory, ".agentcut", "project.json")),
    ).rejects.toThrow();
  });

  it("refuses to replace an unrecognized existing manifest", async () => {
    const { projectFile } = await initProject(directory, probe);
    await writeFile(projectFile, "{}");

    await expect(initProject(directory, probe)).rejects.toThrow(
      "Invalid project manifest",
    );
    expect(await readFile(projectFile, "utf8")).toBe("{}");
  });
});
