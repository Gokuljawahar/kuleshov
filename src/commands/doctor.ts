import { hasFts5 } from "../project/database.js";
import { FfmpegEngine } from "../ffmpeg/engine.js";
import type {
  ComponentStatus,
  EngineAvailability,
  MediaEngine,
} from "../media/media-engine.js";
import type { OutputLine, ToolRegistry } from "../tools/registry.js";
import { emptyInputSchema, type EmptyInput, type Tool } from "../tools/tool.js";

export type DoctorResult = EngineAvailability;

type DoctorJsonResult<Components extends Record<string, ComponentStatus>> =
  | ({ ok: true; installHint?: never } & Components & { fts5: boolean })
  | ({ ok: false; installHint: string } & Components & { fts5: boolean });

function doctorJson<Components extends Record<string, ComponentStatus>>(
  result: EngineAvailability<Components>,
): DoctorJsonResult<Components> {
  return result.ok
    ? { ok: true, ...result.components, fts5: hasFts5() }
    : { ok: false, ...result.components, fts5: hasFts5(), installHint: result.installHint };
}

function doctorText(result: DoctorResult): OutputLine[] {
  const lines: OutputLine[] = Object.values(result.components).map((status) =>
    status.available
      ? { stream: "stdout", text: status.version }
      : { stream: "stderr", text: status.error },
  );
  lines.push({ stream: "stdout", text: `SQLite FTS5: ${hasFts5() ? "available" : "unavailable"}` });
  if (!result.ok) lines.push({ stream: "stderr", text: result.installHint });
  return lines;
}

export class DoctorTool implements Tool<EmptyInput, DoctorResult> {
  readonly name = "doctor";
  readonly description = "Check FFmpeg and ffprobe availability";
  readonly inputSchema = emptyInputSchema;

  constructor(private readonly engine: MediaEngine) {}

  readonly run: Tool<EmptyInput, DoctorResult>["run"] = (...[, context]) =>
    this.engine.checkAvailability(context.execution);
}

export function registerDoctorTool(
  registry: ToolRegistry,
  engine: MediaEngine,
): void {
  registry.register(new DoctorTool(engine), {
    text: doctorText,
    json: doctorJson,
  });
}

// Retain the original programmatic entry point and its flat result shape.
export async function doctor(): Promise<
  DoctorJsonResult<{ ffmpeg: ComponentStatus; ffprobe: ComponentStatus }>
> {
  return doctorJson(await new FfmpegEngine().checkAvailability());
}
