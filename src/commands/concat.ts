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
  type EditToolResult,
} from "./edit-input.js";

const resolutionSchema = z.string().transform((value, ctx) => {
  const [width, height] = value.split("x").map(Number);
  if (
    !/^\d+x\d+$/.test(value) ||
    !width ||
    !height ||
    ![width, height].every(
      (size) =>
        Number.isSafeInteger(size) && size % 2 === 0 && size <= 2147483647,
    )
  ) {
    ctx.addIssue({
      code: "custom",
      message:
        "Use positive even dimensions in WIDTHxHEIGHT format, e.g. 1920x1080.",
    });
    return z.NEVER;
  }
  return { width, height };
});

const fpsSchema = z
  .union([z.string(), z.number()])
  .transform(String)
  .refine((value) => {
    if (!/^\d+(?:\.\d+|\/\d+)?$/.test(value)) return false;
    const [numerator, denominator = 1] = value.split("/").map(Number);
    const rate = Number(numerator) / denominator;
    return Number.isFinite(rate) && rate > 0;
  }, "Use a positive frame rate, e.g. 24, 29.97 or 30000/1001.");

const concatSchema = z.strictObject({
  resolution: resolutionSchema.optional(),
  fps: fpsSchema.optional(),
  inputs: z
    .array(filenameSchema)
    .min(2, "Concat requires at least two input videos."),
  ...outputFields,
});
type ConcatInput = z.infer<typeof concatSchema>;

export class ConcatTool implements Tool<ConcatInput, EditToolResult> {
  readonly name = "concat";
  readonly description = "Join video clips in input order";
  readonly inputSchema = concatSchema;

  constructor(private readonly engine: MediaEngine) {}

  async run(
    input: ConcatInput,
    context: ProjectContext,
  ): Promise<EditToolResult> {
    try {
      const sources = await Promise.all(
        input.inputs.map((filename) => resolveSource(context, filename)),
      );
      const inputs = sources.map((source) => source.path);
      const first = inputs[0];
      if (!first)
        throw new MediaEditError("Concat requires at least two input videos.");
      const filename =
        input.output ??
        join(
          "renders",
          `concat-${basename(first, extname(first))}-${inputs.length}-clips.mp4`,
        );
      const { resolution, fps } = input;
      const result = await stageEdit(
        context,
        sources,
        filename,
        input.force,
        { tool: "concat", input: { paths: inputs } },
        (output) =>
          this.engine.concat(
            { inputs, output, resolution, fps },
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

export function registerConcatTool(
  registry: ToolRegistry,
  engine: MediaEngine,
): void {
  registry.register(new ConcatTool(engine), {
    text: editText,
    cli: {
      usage:
        "<inputs...> [--resolution <WIDTHxHEIGHT>] [--fps <rate>] [--output <file>] [--force]",
      options: {
        ...outputOptions,
        resolution: { type: "string" },
        fps: { type: "string" },
      },
      input(positionals, values) {
        if (positionals.length < 2)
          throw new MediaEditError(
            "Concat requires at least two input videos.",
          );
        return { inputs: positionals, ...values };
      },
    },
  });
}
