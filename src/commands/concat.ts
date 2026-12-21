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

const concatSchema = z.strictObject({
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
      const result = await stageEdit(
        context,
        sources,
        filename,
        input.force,
        { tool: "concat", input: { paths: inputs } },
        (output) => this.engine.concat({ inputs, output }, context.execution),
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
      usage: "<inputs...> [--output <file>] [--force]",
      options: outputOptions,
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
