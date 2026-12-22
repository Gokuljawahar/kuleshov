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
import { openIndex } from "../src/project/database.js";
import { initProject } from "../src/commands/init.js";
import { FileProbeError, type VideoMetadata } from "../src/ffmpeg/probe.js";

const metadata: VideoMetadata = {
  durationSeconds: 2,
  resolution: { width: 160, height: 120 },
  codec: "h264",
};

describe("initProject", () => {
  let directory: string;
  const probe = vi.fn<(filename: string) => Promise<VideoMetadata>>();

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "kuleshov-unit-"));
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

    const { project, projectFile, skipped } = await initProject(
      directory,
      probe,
    );

    expect(project.name).toBe(basename(directory));
    expect(new Date(project.createdAt).toISOString()).toBe(project.createdAt);
    expect(project.videos).toEqual([
      { path: "first clip.mp4", ...metadata },
      { path: "second.MOV", ...metadata },
    ]);
    expect(skipped).toEqual([]);
    expect(probe.mock.calls).toEqual([
      [join(directory, "first clip.mp4")],
      [join(directory, "second.MOV")],
    ]);
    expect(projectFile).toBe(join(directory, ".kuleshov", "project.json"));
    expect(JSON.parse(await readFile(projectFile, "utf8"))).toEqual(project);
  });

  it("reuses unchanged metadata and fingerprints same-size tail changes", async () => {
    const path = join(directory, "clip.mp4");
    const bytes = Buffer.alloc(3 * 1024 * 1024);
    await writeFile(path, bytes);
    await initProject(directory, probe);
    await initProject(directory, probe);
    expect(probe).toHaveBeenCalledTimes(1);
    bytes[bytes.length - 1] = 1;
    await writeFile(path, bytes);
    await initProject(directory, probe);
    expect(probe).toHaveBeenCalledTimes(2);
    const db = openIndex(join(directory, ".kuleshov", "index.sqlite"));
    try {
      expect(db.prepare("SELECT count(*) AS n FROM asset_versions").get()?.n).toBe(2);
    } finally { db.close(); }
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

  it("indexes readable videos and reports corrupt files as skipped", async () => {
    await writeFile(join(directory, "corrupt.mp4"), "corrupt video");
    await writeFile(join(directory, "valid.mp4"), "");
    probe.mockRejectedValueOnce(new FileProbeError("Invalid data"));

    const { project, projectFile, skipped } = await initProject(
      directory,
      probe,
    );

    expect(project.videos).toEqual([{ path: "valid.mp4", ...metadata }]);
    expect(skipped).toEqual([{ path: "corrupt.mp4", reason: "Invalid data" }]);
    expect(JSON.parse(await readFile(projectFile, "utf8"))).toEqual(project);
  });

  it("completes the scan when all videos are unreadable", async () => {
    await writeFile(join(directory, "corrupt.mp4"), "corrupt video");
    probe.mockRejectedValue(new FileProbeError("Invalid data"));

    const { project, projectFile, skipped } = await initProject(
      directory,
      probe,
    );

    expect(project.videos).toEqual([]);
    expect(skipped).toEqual([{ path: "corrupt.mp4", reason: "Invalid data" }]);
    expect(JSON.parse(await readFile(projectFile, "utf8"))).toEqual(project);
  });

  it("preserves an existing manifest after an unexpected probe failure", async () => {
    await writeFile(join(directory, "clip.mp4"), "");
    const { projectFile } = await initProject(directory, probe);
    const original = await readFile(projectFile, "utf8");
    await writeFile(join(directory, "broken.mp4"), "");
    probe.mockRejectedValueOnce(new FileProbeError("Invalid data"));
    await writeFile(join(directory, "clip.mp4"), "changed");
    probe.mockRejectedValueOnce(new Error("ffprobe unavailable"));

    await expect(initProject(directory, probe)).rejects.toThrow(
      "ffprobe unavailable",
    );
    expect(await readFile(projectFile, "utf8")).toBe(original);
  });

  it("leaves no manifest when the first probe fails unexpectedly", async () => {
    await writeFile(join(directory, "clip.mp4"), "");
    probe.mockRejectedValue(new Error("ffprobe unavailable"));

    await expect(initProject(directory, probe)).rejects.toThrow(
      "ffprobe unavailable",
    );
    await expect(
      access(join(directory, ".kuleshov", "project.json")),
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
