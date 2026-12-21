import { randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import type {
  MediaExecutionOptions,
  VideoMetadata,
} from "../media/media-engine.js";

export interface ProjectVideo extends VideoMetadata {
  path: string;
}

export interface Project {
  name: string;
  createdAt: string;
  videos: ProjectVideo[];
}

// Init rebuilds stale video entries, so only the existing identity and array are required.
const manifestSchema = z.object({
  name: z.string(),
  createdAt: z.string().refine((value) => Number.isFinite(Date.parse(value))),
  videos: z.array(z.unknown()),
});

type StoredManifest = z.infer<typeof manifestSchema>;

export type ManifestState =
  | { status: "missing" }
  | { status: "loaded"; project: StoredManifest }
  | { status: "unavailable"; error: Error };

export interface ProjectContext {
  readonly root: string;
  readonly metadataDirectory: string;
  readonly projectFile: string;
  readonly execution?: MediaExecutionOptions;
  manifest: ManifestState;
}

export class InvalidManifestError extends Error {
  constructor(projectFile: string, options?: ErrorOptions) {
    super(`Invalid project manifest: ${projectFile}`, options);
    this.name = "InvalidManifestError";
  }
}

async function readManifest(projectFile: string): Promise<ManifestState> {
  try {
    const contents = await readFile(projectFile, "utf8");
    const data: unknown = JSON.parse(contents);
    const manifest = manifestSchema.safeParse(data);
    if (!manifest.success) {
      throw new InvalidManifestError(projectFile, { cause: manifest.error });
    }
    return { status: "loaded", project: manifest.data };
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return { status: "missing" };
    }
    // Keep read errors available to project tools while allowing doctor to run.
    return {
      status: "unavailable",
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }
}

export class ProjectMigrationError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ProjectMigrationError";
  }
}

async function directoryExists(path: string): Promise<boolean> {
  try {
    const entry = await lstat(path);
    if (!entry.isDirectory()) {
      throw new ProjectMigrationError(
        `Expected a project directory at ${path}. Move the conflicting file or link and retry.`,
      );
    }
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return false;
    throw error;
  }
}

async function migrateProject(
  root: string,
  destination: string,
): Promise<void> {
  const legacy = join(root, ".agentcut");
  if (!(await directoryExists(legacy))) return;
  if (await directoryExists(destination)) {
    throw new ProjectMigrationError(
      `Both ${legacy} and ${destination} exist. Back up and reconcile the project directories before retrying.`,
    );
  }
  try {
    await rename(legacy, destination);
  } catch (cause) {
    throw new ProjectMigrationError(
      `Could not rename ${legacy} to ${destination}. Check folder permissions and retry.`,
      { cause },
    );
  }
}

export async function loadProjectContext(
  directory: string,
  execution?: MediaExecutionOptions,
): Promise<ProjectContext> {
  const root = resolve(directory);
  const metadataDirectory = join(root, ".kuleshov");
  await migrateProject(root, metadataDirectory);
  const projectFile = join(metadataDirectory, "project.json");
  return {
    root,
    metadataDirectory,
    projectFile,
    ...(execution && { execution }),
    manifest: await readManifest(projectFile),
  };
}

export async function writeProjectManifest(
  context: ProjectContext,
  project: Project,
): Promise<void> {
  await mkdir(context.metadataDirectory, { recursive: true });
  const temporaryFile = join(
    context.metadataDirectory,
    `project-${randomUUID()}.tmp`,
  );
  try {
    await writeFile(temporaryFile, `${JSON.stringify(project, null, 2)}\n`, {
      flag: "wx",
    });
    await rename(temporaryFile, context.projectFile);
    context.manifest = { status: "loaded", project };
  } finally {
    await rm(temporaryFile, { force: true });
  }
}
