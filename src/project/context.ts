import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { migrateProject } from "./migration.js";
import { z } from "zod";
import type {
  MediaExecutionOptions,
  VideoMetadata,
} from "../media/media-engine.js";

export interface ProjectVideo extends VideoMetadata {
  path: string;
}

export const privacySchema = z
  .object({
    privacy: z.enum(["agent", "local"]).optional(),
    recipient: z.string().trim().min(1).optional(),
  })
  .refine(
    ({ privacy, recipient }) =>
      (privacy === "agent") === (recipient !== undefined),
    {
      path: ["recipient"],
      message:
        "Use --privacy agent with --recipient <name>, or --privacy local alone.",
    },
  );

export type ProjectPrivacy = z.infer<typeof privacySchema>;

export interface Project extends ProjectPrivacy {
  name: string;
  createdAt: string;
  videos: ProjectVideo[];
}

// Init rebuilds stale video entries, so validate the array without its contents.
const manifestSchema = privacySchema.safeExtend({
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

export async function loadProjectContext(
  directory: string,
  execution?: MediaExecutionOptions,
  readOnly = false,
): Promise<ProjectContext> {
  const root = resolve(directory);
  const metadataDirectory = join(root, ".kuleshov");
  if (!readOnly) await migrateProject(root, metadataDirectory);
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
