import { basename, extname, join } from "node:path";
import { z } from "zod";
import { MediaEditError } from "../media/editing.js";
import type { MediaEngine } from "../media/media-engine.js";
import type { ProjectContext } from "../project/context.js";
import { resolveSource, stageEdit } from "../project/edit-files.js";
import type { ToolRegistry } from "../tools/registry.js";
import type { Tool } from "../tools/tool.js";
import {
  editText,
  filenameSchema,
  outputFields,
  outputOptions,
  timeSchema,
  type EditToolResult,
} from "./edit-input.js";

const trimSchema = z
  .strictObject({
    input: filenameSchema,
    start: timeSchema,
    end: timeSchema,
    ...outputFields,
  })
  .refine((value) => value.end > value.start, {
    path: ["end"],
    message: "End time must be after start time.",
  });

type TrimInput = z.infer<typeof trimSchema>;

export class TrimTool implements Tool<TrimInput, EditToolResult> {
  readonly name = "trim";
  readonly description = "Trim a video to the requested time range";
  readonly inputSchema = trimSchema;

  constructor(private readonly engine: MediaEngine) {}

  async run(
    input: TrimInput,
    context: ProjectContext,
  ): Promise<EditToolResult> {
    try {
      const source = await resolveSource(context, input.input);
      const filename =
        input.output ??
        join(
          "renders",
          `${basename(source.path, extname(source.path))}-trim-${input.start}s-${input.end}s.mp4`,
        );
      const result = await stageEdit(
        context,
        [source],
        filename,
        input.force,
        {
          tool: "trim",
          input: { path: source.path, start: input.start, end: input.end },
        },
        (output) =>
          this.engine.trim(
            {
              input: source.path,
              output,
              startSeconds: input.start,
              endSeconds: input.end,
            },
            context.execution,
          ),
      );
      return { ok: true, ...result };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}

export function registerTrimTool(
  registry: ToolRegistry,
  engine: MediaEngine,
): void {
  registry.register(new TrimTool(engine), {
    text: editText,
    cli: {
      usage: "<input> --start <time> --end <time> [--output <file>] [--force]",
      options: {
        start: { type: "string" },
        end: { type: "string" },
        ...outputOptions,
      },
      input(positionals, values) {
        if (positionals.length !== 1)
          throw new MediaEditError("Trim requires exactly one input video.");
        if (values.start === undefined || values.end === undefined)
          throw new MediaEditError("Trim requires --start and --end times.");
        return { input: positionals[0], ...values };
      },
    },
  });
}
