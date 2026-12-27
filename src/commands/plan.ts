import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { ProjectContext } from "../project/context.js";
import { openReadIndex } from "../project/database.js";
import {
  planAssets,
  planSchema,
  planShots,
  suggestPlan,
  validatePlan,
  type EditPlan,
  type PlanSummary,
} from "../project/edit-plan.js";
import { storyCoverage } from "../project/story-passages.js";
import { reviewDialogue } from "../project/dialogue-boundaries.js";
import { saveVersion } from "../project/plan-versions.js";
import { ToolRegistryError, type ToolRegistry } from "../tools/registry.js";
import type { ConfirmationRequired, Tool, ToolFailure } from "../tools/tool.js";
import { resultLines } from "./retrieval.js";

const save = planSchema.extend({
  confirm: z.boolean().optional(),
  draftOnly: z.boolean().optional(),
  reviewDialogue: z.boolean().optional(),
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
  .strictObject({
    schemaVersion: z.literal(2).optional(),
    title: z.string().optional(),
    brief: z.string().optional(),
    beats: planSchema.shape.beats,
    sequence: planSchema.shape.sequence,
    confirm: z.boolean().optional(),
    draftOnly: z.boolean().optional(),
    reviewDialogue: z.boolean().optional(),
    parent: z.int().positive().nullable().optional(),
    suggest: z.literal(true).optional(),
    seconds: suggest.shape.seconds.optional(),
  })
  .superRefine((input, ctx) => {
    const parsed = input.suggest
      ? suggest.safeParse(input)
      : save.safeParse(input);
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
  | ({ ok: true; version: number; draftOnly?: true } & PlanSummary)
  | ({ ok: true; draft: EditPlan } & PlanSummary)
  | ({ ok: true; dialogue: ReturnType<typeof reviewDialogue> } & PlanSummary)
  | ToolFailure
  | ConfirmationRequired;
class PlanTool implements Tool<Input, Result> {
  readonly name = "plan";
  readonly description =
    "Validate and save a numbered edit plan or suggest a draft";
  readonly inputSchema = schema;
  async run(input: Input, context: ProjectContext): Promise<Result> {
    try {
      const db = openReadIndex(join(context.metadataDirectory, "index.sqlite"));
      const {
        confirm,
        parent,
        draftOnly,
        reviewDialogue: review,
        ...plan
      } = input;
      let summary: PlanSummary;
      let draft: EditPlan;
      try {
        const shots = planShots(db);
        const assets = planAssets(db);
        if (input.suggest) {
          const draft = suggestPlan(shots, Math.floor(input.seconds! * 1e6));
          return { ok: true, draft, ...validatePlan(draft, shots) };
        }
        draft = planSchema.parse(plan);
        summary = validatePlan(draft, shots, assets);
        for (const passage of storyCoverage(db, draft)) {
          if (passage.status !== "covered")
            summary.warnings.push(
              `Protected ${passage.role} for "${passage.beat}" is ${passage.status}.`,
            );
        }
        if (review)
          return {
            ok: true,
            ...summary,
            dialogue: reviewDialogue(db, draft, assets),
          };
      } finally {
        db.close();
      }
      const result = await saveVersion(
        context,
        draft,
        confirm === true,
        parent,
        draftOnly,
      );
      return result.ok
        ? { ...result, ...summary, ...(draftOnly && { draftOnly: true }) }
        : result;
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
      usage:
        "--file plan.json [--draft | --confirm | --review-dialogue] | --suggest --seconds N",
      options: {
        file: { type: "string" },
        confirm: { type: "boolean" },
        draft: { type: "boolean" },
        "review-dialogue": { type: "boolean" },
        suggest: { type: "boolean" },
        seconds: { type: "string" },
      },
      input(positionals, v) {
        if (positionals.length)
          throw new ToolRegistryError("Use --file or --suggest --seconds N.");
        if (
          v.suggest === true &&
          v.file === undefined &&
          v.confirm === undefined &&
          v.draft === undefined &&
          v["review-dialogue"] === undefined
        )
          return { suggest: true, seconds: Number(v.seconds) };
        if (
          typeof v.file !== "string" ||
          v.suggest !== undefined ||
          v.seconds !== undefined
        )
          throw new ToolRegistryError("Use --file or --suggest --seconds N.");
        const plan = planSchema.parse(
          JSON.parse(readFileSync(v.file, "utf8").replace(/^\uFEFF/, "")),
        );
        return {
          ...plan,
          confirm: v.confirm,
          draftOnly: v.draft,
          reviewDialogue: v["review-dialogue"],
        };
      },
    },
  });
}
