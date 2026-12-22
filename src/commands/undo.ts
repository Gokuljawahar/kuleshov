import { z } from "zod";
import type { ProjectContext } from "../project/context.js";
import {
  confirmSelection,
  planState,
  readPlanVersion,
  selectVersion,
  versionPath,
} from "../project/plan-versions.js";
import { ToolRegistryError, type ToolRegistry } from "../tools/registry.js";
import type { ConfirmationRequired, Tool, ToolFailure } from "../tools/tool.js";
import { resultLines } from "./retrieval.js";

const schema = z.strictObject({ confirm: z.boolean().optional() });
type Input = z.infer<typeof schema>;
type Result =
  | { ok: true; version: number; previous: number }
  | ToolFailure
  | ConfirmationRequired;
class UndoTool implements Tool<Input, Result> {
  readonly name = "undo";
  readonly description =
    "Restore the parent plan and preserve every revision file";
  readonly inputSchema = schema;
  async run(input: Input, context: ProjectContext): Promise<Result> {
    try {
      const { current, unrendered } = await planState(context);
      if (current === null)
        return {
          ok: false,
          error: "No current plan. Save a plan before using undo.",
        };
      const { parent } = await readPlanVersion(context, current);
      if (parent === null)
        return {
          ok: false,
          error: `Plan version ${current} has no earlier version.`,
        };
      await readPlanVersion(context, parent);
      if (unrendered && !input.confirm)
        return confirmSelection(current, versionPath(parent), 0);
      // The history event itself selects the parent. No revision file needs to change.
      await selectVersion(
        context,
        "undo",
        current,
        parent,
        async () => async () => {},
      );
      return { ok: true, previous: current, version: parent };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}
export function registerUndoTool(registry: ToolRegistry): void {
  registry.register(new UndoTool(), {
    text: resultLines,
    cli: {
      usage: "[--confirm]",
      options: { confirm: { type: "boolean" } },
      input(positionals, values) {
        if (positionals.length)
          throw new ToolRegistryError("Use undo [--confirm].");
        return values;
      },
    },
  });
}
