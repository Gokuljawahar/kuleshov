import { finalExport } from "../project/final-export.js";
import { lookSchema } from "../media/looks.js";
import { createHash } from "node:crypto";
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { MediaEngine } from "../media/media-engine.js";
import type { ProjectContext } from "../project/context.js";
import { sample } from "../project/assets.js";
import {
  checkStraightCutSupport,
  renderInputs,
} from "../project/render-inputs.js";
import { stageEdit } from "../project/edit-files.js";
import { planState, readPlanVersion } from "../project/plan-versions.js";
import { renderDurationUs } from "../project/edit-plan.js";
import type { Tool, ToolFailure, ConfirmationRequired } from "../tools/tool.js";
import { ToolRegistryError, type ToolRegistry } from "../tools/registry.js";
import { resultLines } from "./retrieval.js";

const schema = z
  .strictObject({
    preview: z.literal(true).optional(),
    final: z.literal(true).optional(),
    look: lookSchema.optional(),
    height: z.union([z.literal(720), z.literal(1080)]).optional(),
    version: z.int().positive().optional(),
    confirm: z.boolean().optional(),
    force: z.boolean().optional(),
  })
  .refine(
    (i) => Boolean(i.preview) !== Boolean(i.final),
    "Choose --preview or --final.",
  )
  .refine(
    (i) =>
      i.final
        ? i.force === undefined
        : i.look === undefined && i.height === undefined,
    "Use look and height only with --final, and force only with --preview.",
  );
type Input = z.infer<typeof schema>;
type Result =
  | ToolFailure
  | ConfirmationRequired
  | {
      ok: true;
      version: number;
      path: string;
      durationSeconds: number;
      elapsedSeconds: number;
      reused: boolean;
    };
class RenderTool implements Tool<Input, Result> {
  readonly name = "render";
  readonly description = "Render a plan preview or a final master";
  readonly inputSchema = schema;
  constructor(private readonly engine: MediaEngine) {}
  async run(input: Input, context: ProjectContext): Promise<Result> {
    const start = performance.now(),
      elapsed = () => (performance.now() - start) / 1000;
    try {
      const state = await planState(context),
        version = input.version ?? state.current;
      if (version === null)
        throw new ToolRegistryError(
          "No current plan. Save a plan before rendering.",
        );
      const plan = await readPlanVersion(context, version);
      checkStraightCutSupport(plan);
      if (input.final)
        return await finalExport(context, this.engine, plan, {
          version,
          look: input.look ?? "natural",
          height: input.height ?? 1080,
          confirm: input.confirm,
        });
      const path = `.kuleshov/previews/plan-${version}.mp4`,
        target = join(context.root, path);
      const planHash = createHash("sha256")
        .update("rec709-sdr-v1\n")
        .update(JSON.stringify(plan))
        .digest("hex");
      const receipt = state.previews.get(version);
      const existing = lstatSync(target, { throwIfNoEntry: false });
      if (
        existing?.isFile() &&
        receipt?.input.planHash === planHash &&
        (await sample(target)).fingerprint === receipt.preview.fingerprint
      ) {
        return {
          ok: true,
          version,
          path,
          durationSeconds: receipt.preview.durationSeconds,
          elapsedSeconds: elapsed(),
          reused: true,
        };
      }
      const durationSeconds = renderDurationUs(plan) / 1e6;
      const last = [...state.previews.values()].at(-1)?.preview;
      const wallTimeSeconds = last
        ? Math.ceil(
            (durationSeconds * last.elapsedSeconds) / last.durationSeconds,
          )
        : null;
      // Disk estimate assumes about 2 Mbit/s for preview video plus 128 kbit/s for AAC.
      const outputBytes = Math.ceil(durationSeconds * 266000);
      if (
        !input.confirm &&
        (existing || wallTimeSeconds === null || wallTimeSeconds > 300)
      )
        return {
          ok: false,
          status: "confirmation_required",
          error: existing
            ? "Preview already exists. Use --confirm and --force to replace it."
            : "Review the preview estimate and repeat with --confirm.",
          estimate: {
            destination: path,
            sourceMinutes: durationSeconds / 60,
            wallTimeSeconds,
            outputBytes,
            temporaryBytes:
              2 * outputBytes + Math.ceil(durationSeconds * 192000),
            fees: "None (local FFmpeg)",
          },
        };
      const { sources, clips, audio, cutaways } = await renderInputs(
        context,
        plan,
        "preview",
      );
      const rendered = await stageEdit(
        context,
        sources,
        path,
        { confirm: input.confirm, force: input.force === true },
        { tool: "render", input: { version, planHash, durationSeconds } },
        async (output) => {
          const measured = await this.engine.preview(
            { clips, audio, cutaways, output },
            durationSeconds >= 600
              ? {
                  ...context.execution,
                  renderCheckpointDirectory: join(
                    context.metadataDirectory,
                    "cache",
                    "render-segments",
                  ),
                }
              : context.execution,
          );
          return {
            mode: "reencode" as const,
            reason: "540p plan preview",
            durationSeconds: measured,
            elapsedSeconds: elapsed(),
            fingerprint: (await sample(output)).fingerprint,
          };
        },
      );
      if (!rendered.ok) return rendered;
      return {
        ok: true,
        version,
        path,
        durationSeconds: rendered.durationSeconds,
        elapsedSeconds: elapsed(),
        reused: false,
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}
export function registerRenderTool(
  registry: ToolRegistry,
  engine: MediaEngine,
): void {
  registry.register(new RenderTool(engine), {
    text: resultLines,
    cli: {
      usage:
        "--preview | --final [--look LOOK] [--height 720|1080] [--version N] [--confirm]",
      options: {
        preview: { type: "boolean" },
        final: { type: "boolean" },
        look: { type: "string" },
        height: { type: "string" },
        version: { type: "string" },
        confirm: { type: "boolean" },
        force: { type: "boolean" },
      },
      input(positionals, values) {
        if (positionals.length || (!values.preview && !values.final))
          throw new ToolRegistryError(
            "Use render --preview or render --final.",
          );
        return {
          ...values,
          height:
            values.height === undefined ? undefined : Number(values.height),
          version:
            values.version === undefined ? undefined : Number(values.version),
        };
      },
    },
  });
}
