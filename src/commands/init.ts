import { randomUUID } from "node:crypto";
import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import {
  FileProbeError,
  probeVideo,
  type VideoMetadata,
} from "../ffmpeg/probe.js";

const videoExtensions = new Set([
  ".mp4",
  ".mov",
  ".mkv",
  ".avi",
  ".webm",
  ".m4v",
  ".mpg",
  ".mpeg",
  ".mts",
  ".m2ts",
  ".ts",
  ".3gp",
  ".3g2",
  ".wmv",
  ".flv",
  ".ogv",
]);

export interface ProjectVideo extends VideoMetadata {
  path: string;
}

export interface Project {
  name: string;
  createdAt: string;
  videos: ProjectVideo[];
}

type ProjectIdentity = Pick<Project, "name" | "createdAt">;

async function readIdentity(
  projectFile: string,
): Promise<ProjectIdentity | undefined> {
  let contents: string;
  try {
    contents = await readFile(projectFile, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return;
    throw error;
  }

  const existing: unknown = JSON.parse(contents);
  if (
    typeof existing !== "object" ||
    existing === null ||
    !("name" in existing) ||
    typeof existing.name !== "string" ||
    !("createdAt" in existing) ||
    typeof existing.createdAt !== "string" ||
    !Number.isFinite(Date.parse(existing.createdAt)) ||
    !("videos" in existing) ||
    !Array.isArray(existing.videos)
  ) {
    throw new Error(`Invalid project manifest: ${projectFile}`);
  }
  return { name: existing.name, createdAt: existing.createdAt };
}

export async function initProject(
  directory: string,
  probe: (filename: string) => Promise<VideoMetadata> = probeVideo,
) {
  const root = resolve(directory);
  const metadataDirectory = join(root, ".agentcut");
  const projectFile = join(metadataDirectory, "project.json");
  const identity = (await readIdentity(projectFile)) ?? {
    name: basename(root) || root,
    createdAt: new Date().toISOString(),
  };

  const entries = await readdir(root, { withFileTypes: true });
  const filenames = entries
    .filter(
      (entry) =>
        entry.isFile() &&
        videoExtensions.has(extname(entry.name).toLowerCase()),
    )
    .map((entry) => entry.name)
    .sort();

  const videos: ProjectVideo[] = [];
  const skipped: { path: string; reason: string }[] = [];
  for (const filename of filenames) {
    try {
      videos.push({ path: filename, ...(await probe(join(root, filename))) });
    } catch (error) {
      if (!(error instanceof FileProbeError)) throw error;
      skipped.push({ path: filename, reason: error.message });
    }
  }
  const project: Project = { ...identity, videos };

  await mkdir(metadataDirectory, { recursive: true });
  const temporaryFile = join(metadataDirectory, `project-${randomUUID()}.tmp`);
  try {
    await writeFile(temporaryFile, `${JSON.stringify(project, null, 2)}\n`, {
      flag: "wx",
    });
    await rename(temporaryFile, projectFile);
  } finally {
    await rm(temporaryFile, { force: true });
  }

  return { projectFile, project, skipped };
}
