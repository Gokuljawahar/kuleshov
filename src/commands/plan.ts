import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { ProjectContext } from "../project/context.js";
import { connect } from "../project/database.js";
import {
  planSchema,
  planShots,
  suggestPlan,
  validatePlan,
  type EditPlan,
  type PlanSummary,
} from "../project/edit-plan.js";
import { saveVersion } from "../project/plan-versions.js";
import { ToolRegistryError, type ToolRegistry } from "../tools/registry.js";
import type { ConfirmationRequired, Tool, ToolFailure } from "../tools/tool.js";
import { resultLines } from "./retrieval.js";

const save = planSchema.extend({
  confirm: z.boolean().optional(),
  parent: z.int().positive().nullable().optional(),
});
const suggest = z.strictObject({
  suggest: z.literal(true),
  seconds: z
    .number()
    .min(0.5)
    .max(Number.MAX_SAFE_INTEGER / 1e6),
});
const schema = z
  .strictObject({ ...save.partial().shape, ...suggest.partial().shape })
  .superRefine((input, ctx) => {
    const parsed = (input.suggest ? suggest : save).safeParse(input);
    if (!parsed.success)
      for (const issue of parsed.error.issues)
        ctx.addIssue({
          code: "custom",
          path: issue.path,
          message: issue.message,
        });
  });
type Input = z.infer<typeof schema>;
type Result =
  | ({ ok: true; version: number } & PlanSummary)
  | ({ ok: true; draft: EditPlan } & PlanSummary)
  | ToolFailure
  | ConfirmationRequired;
class PlanTool implements Tool<Input, Result> {
  readonly name = "plan";
  readonly description =
    "Validate and save a numbered edit plan or suggest a draft";
  readonly inputSchema = schema;
  async run(input: Input, context: ProjectContext): Promise<Result> {
    try {
      const db = connect(join(context.metadataDirectory, "index.sqlite"), true);
      let shots: ReturnType<typeof planShots>;
      try {
        shots = planShots(db);
      } finally {
        db.close();
      }
      if (input.suggest) {
        const draft = suggestPlan(shots, Math.floor(input.seconds! * 1e6));
        return { ok: true, draft, ...validatePlan(draft, shots) };
      }
      const { confirm, parent, ...plan } = save.parse(input);
      const summary = validatePlan(plan, shots);
      const result = await saveVersion(context, plan, confirm === true, parent);
      return result.ok ? { ...result, ...summary } : result;
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}
export function registerPlanTool(registry: ToolRegistry): void {
  registry.register(new PlanTool(), {
    text: resultLines,
    cli: {
      usage: "--file plan.json [--confirm] | --suggest --seconds N",
      options: {
        file: { type: "string" },
        confirm: { type: "boolean" },
        suggest: { type: "boolean" },
        seconds: { type: "string" },
      },
      input(positionals, v) {
        if (positionals.length)
          throw new ToolRegistryError("Use --file or --suggest --seconds N.");
        if (
          v.suggest === true &&
          v.file === undefined &&
          v.confirm === undefined
        )
          return { suggest: true, seconds: Number(v.seconds) };
        if (
          typeof v.file !== "string" ||
          v.suggest !== undefined ||
          v.seconds !== undefined
        )
          throw new ToolRegistryError("Use --file or --suggest --seconds N.");
        const plan = save
          .omit({ confirm: true })
          .parse(
            JSON.parse(readFileSync(v.file, "utf8").replace(/^\uFEFF/, "")),
          );
        return { ...plan, confirm: v.confirm };
      },
    },
  });
}
