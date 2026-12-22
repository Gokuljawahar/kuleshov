import { mkdir, readdir } from "node:fs/promises";
import { openIndex } from "../project/database.js";
import { ingestAsset } from "../project/assets.js";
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
  privacySchema,
  writeProjectManifest,
  type Project,
  type ProjectContext,
  type ProjectPrivacy,
  type ProjectVideo,
} from "../project/context.js";
import {
  ToolRegistryError,
  type OutputLine,
  type ToolRegistry,
} from "../tools/registry.js";
import type { Tool, ToolFailure } from "../tools/tool.js";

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

const consentPrompt =
  "Transcripts and keyframes may be shared with your agent. Raw footage never leaves the machine through Kuleshov. " +
  "Shot IDs, scores, timecodes and tags accompany excerpts. Client logs may retain results. " +
  "Choose kuleshov init --privacy agent --recipient <name> or kuleshov init --privacy local.";

async function indexProject(
  context: ProjectContext,
  engine: Pick<MediaEngine, "probeVideo">,
  input: ProjectPrivacy = {},
): Promise<InitProjectResult> {
  const { root, manifest, execution } = context;
  throwIfMediaCancelled(execution?.signal);
  if (manifest.status === "unavailable") throw manifest.error;
  const previous = manifest.status === "loaded" ? manifest.project : undefined;
  const consent =
    previous && !input.privacy ? privacySchema.parse(previous) : input;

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
  await mkdir(context.metadataDirectory, { recursive: true });
  const db = openIndex(join(context.metadataDirectory, "index.sqlite"));
  try {
    db.exec("BEGIN IMMEDIATE");
  for (const filename of filenames) {
    throwIfMediaCancelled(execution?.signal);
    try {
      videos.push({
        path: filename,
        ...(await ingestAsset(db, filename, join(root, filename), () => engine.probeVideo(join(root, filename), ...options))),
      });
    } catch (error) {
      if (!(error instanceof FileProbeError)) throw error;
      skipped.push({ path: filename, reason: error.message });
    }
  }

  throwIfMediaCancelled(execution?.signal);
  const project: Project = {
    name: previous?.name ?? (basename(root) || root),
    createdAt: previous?.createdAt ?? new Date().toISOString(),
    ...consent,
    videos,
  };
  db.exec("COMMIT");
  await writeProjectManifest(context, project);
  return { projectFile: context.projectFile, project, skipped };
  } finally { db.close(); }
}

function initText(result: InitResult): OutputLine[] {
  if (!result.ok) return [{ stream: "stderr", text: result.error }];

  return [
    `Project: ${result.project.name}`,
    `Indexed ${result.project.videos.length} video(s).`,
    `Skipped ${result.skipped.length} video(s).`,
    ...result.skipped.map((file) => `  ${file.path}: ${file.reason}`),
    `Saved ${result.projectFile}`,
    ...(result.project.privacy ? [] : [consentPrompt]),
  ].map((text) => ({ stream: "stdout", text }));
}

export class InitTool implements Tool<ProjectPrivacy, InitResult> {
  readonly name = "init";
  readonly description = "Index footage in the current directory";
  readonly inputSchema = privacySchema.strict();

  constructor(private readonly engine: MediaEngine) {}

  async run(
    input: ProjectPrivacy,
    context: ProjectContext,
  ): Promise<InitResult> {
    try {
      return { ok: true, ...(await indexProject(context, this.engine, input)) };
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
  registry.register(new InitTool(engine), {
    text: initText,
    json: (result) =>
      result.ok && !result.project.privacy
        ? { ...result, consentPrompt }
        : result,
    cli: {
      usage: "[--privacy agent|local] [--recipient <name>]",
      options: {
        privacy: { type: "string" },
        recipient: { type: "string" },
      },
      input(positionals, values) {
        if (positionals.length)
          throw new ToolRegistryError("Init accepts no positional arguments.");
        return values;
      },
    },
  });
}

// Retain the original programmatic entry point and injectable probe.
export async function initProject(
  directory: string,
  probe?: (filename: string) => Promise<VideoMetadata>,
): Promise<InitProjectResult> {
  const engine = probe ? { probeVideo: probe } : new FfmpegEngine();
  return indexProject(await loadProjectContext(directory), engine);
}
