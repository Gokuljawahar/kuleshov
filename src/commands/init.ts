import { readdir } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { FfmpegEngine } from "../ffmpeg/engine.js";
import {
  FileProbeError,
  throwIfMediaCancelled,
  type MediaEngine,
  type MediaExecutionOptions,
  type VideoMetadata,
} from "../media/media-engine.js";
import {
  loadProjectContext,
  writeProjectManifest,
  type Project,
  type ProjectContext,
  type ProjectVideo,
} from "../project/context.js";
import type { OutputLine, ToolRegistry } from "../tools/registry.js";
import {
  emptyInputSchema,
  type EmptyInput,
  type Tool,
  type ToolFailure,
} from "../tools/tool.js";

export type { Project, ProjectVideo } from "../project/context.js";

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

export interface InitProjectResult {
  projectFile: string;
  project: Project;
  skipped: { path: string; reason: string }[];
}

export type InitResult = ({ ok: true } & InitProjectResult) | ToolFailure;

async function indexProject(
  context: ProjectContext,
  engine: Pick<MediaEngine, "probeVideo">,
): Promise<InitProjectResult> {
  const { root, manifest, execution } = context;
  throwIfMediaCancelled(execution?.signal);
  if (manifest.status === "unavailable") throw manifest.error;
  const identity =
    manifest.status === "loaded"
      ? {
          name: manifest.project.name,
          createdAt: manifest.project.createdAt,
        }
      : { name: basename(root) || root, createdAt: new Date().toISOString() };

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
  const skipped: InitProjectResult["skipped"] = [];
  const options: [options?: MediaExecutionOptions] = execution
    ? [execution]
    : [];
  for (const filename of filenames) {
    throwIfMediaCancelled(execution?.signal);
    try {
      videos.push({
        path: filename,
        ...(await engine.probeVideo(join(root, filename), ...options)),
      });
    } catch (error) {
      if (!(error instanceof FileProbeError)) throw error;
      skipped.push({ path: filename, reason: error.message });
    }
  }

  throwIfMediaCancelled(execution?.signal);
  const project: Project = { ...identity, videos };
  await writeProjectManifest(context, project);
  return { projectFile: context.projectFile, project, skipped };
}

function initText(result: InitResult): OutputLine[] {
  if (!result.ok) return [{ stream: "stderr", text: result.error }];

  return [
    `Project: ${result.project.name}`,
    `Indexed ${result.project.videos.length} video(s).`,
    `Skipped ${result.skipped.length} video(s).`,
    ...result.skipped.map((file) => `  ${file.path}: ${file.reason}`),
    `Saved ${result.projectFile}`,
  ].map((text) => ({ stream: "stdout", text }));
}

export class InitTool implements Tool<EmptyInput, InitResult> {
  readonly name = "init";
  readonly description = "Index footage in the current directory";
  readonly inputSchema = emptyInputSchema;

  constructor(private readonly engine: MediaEngine) {}

  async run(_input: EmptyInput, context: ProjectContext): Promise<InitResult> {
    try {
      return { ok: true, ...(await indexProject(context, this.engine)) };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}

export function registerInitTool(
  registry: ToolRegistry,
  engine: MediaEngine,
): void {
  registry.register(new InitTool(engine), { text: initText });
}

// Retain the original programmatic entry point and injectable probe.
export async function initProject(
  directory: string,
  probe?: (filename: string) => Promise<VideoMetadata>,
): Promise<InitProjectResult> {
  const engine = probe ? { probeVideo: probe } : new FfmpegEngine();
  return indexProject(await loadProjectContext(directory), engine);
}
