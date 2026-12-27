import { writeFile } from "node:fs/promises";
import { extname } from "node:path";
import { z } from "zod";
import type { ProjectContext } from "../project/context.js";
import { stageEdit } from "../project/edit-files.js";
import { historyPath } from "../project/history.js";
import { timelineDocument } from "../project/interchange.js";
import { mltDocument } from "../project/mlt-interchange.js";
import { readPlanVersion } from "../project/plan-versions.js";
import { renderInputs } from "../project/render-inputs.js";
import type { Tool, ConfirmationRequired, ToolFailure } from "../tools/tool.js";
import { ToolRegistryError, type ToolRegistry } from "../tools/registry.js";
import { resultLines } from "./retrieval.js";

const schema = z.strictObject({
  revision: z.int().positive(),
  format: z.enum(["otio", "fcpxml", "mlt"]),
  output: z.string().min(1).optional(),
  force: z.boolean().optional(),
  confirm: z.boolean().optional(),
});
type Input = z.infer<typeof schema>;
type Result =
  | ToolFailure
  | ConfirmationRequired
  | {
      ok: true;
      file: string;
      cutCount: number;
      mediaReferences: string[];
      omissions: string[];
    };
class ExportTool implements Tool<Input, Result> {
  readonly name = "export";
  readonly description =
    "Export a saved plan as an OTIO, FCPXML or MLT timeline";
  readonly inputSchema = schema;
  async run(input: Input, context: ProjectContext): Promise<Result> {
    try {
      const { revision, format } = input;
      const file = input.output ?? `exports/plan-${revision}.${format}`;
      if (extname(file).toLowerCase() !== "." + format)
        throw new ToolRegistryError(
          "Use an output filename ending in ." + format,
        );
      const plan = await readPlanVersion(context, revision);
      const {
        clips: segments,
        audio,
        cutaways,
        sources,
      } = await renderInputs(context, plan, "final");
      if (cutaways.length)
        throw new ToolRegistryError(
          "Timeline interchange cannot preserve cutaways or dissolves yet. Render the sequence as video to preserve them.",
        );
      if (audio.length)
        throw new ToolRegistryError(
          "Timeline interchange cannot preserve independent audio tracks yet. Render a video to preserve the mix.",
        );
      const clips = segments.filter((segment) => "path" in segment);
      if (format !== "mlt" && clips.length !== segments.length)
        throw new ToolRegistryError(
          "Timeline interchange cannot preserve explicit gaps yet. Render a video to preserve the gaps.",
        );
      const body =
        format === "mlt"
          ? mltDocument(segments)
          : timelineDocument(plan, clips, format);
      const result = await stageEdit(
        context,
        sources,
        file,
        { force: input.force === true, confirm: input.confirm },
        { tool: "export", input: { revision, format } },
        async (staged) => {
          await writeFile(staged, body, { flag: "wx" });
          return {};
        },
      );
      if (!result.ok) return result;
      return {
        ok: true,
        file: historyPath(context.root, result.output),
        cutCount: clips.length,
        mediaReferences: sources.map((source) =>
          historyPath(context.root, source.path),
        ),
        omissions: [
          ...(format === "mlt"
            ? ["MLT source positions are rounded to the nearest 24 fps frame."]
            : []),
          "Color transforms, grades, titles, clip gain, framing, stereo mix and render-time padding are omitted. Original media carries its embedded audio.",
          ...(clips.some((clip) => clip.muteSourceAudio)
            ? [
                "Clip mutes are baked into rendered video only. This timeline references the original audio.",
              ]
            : []),
        ],
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}
export function registerExportTool(registry: ToolRegistry): void {
  registry.register(new ExportTool(), {
    text: resultLines,
    cli: {
      usage:
        "--revision N --format otio|fcpxml|mlt [--output FILE] [--force --confirm]",
      options: {
        revision: { type: "string" },
        format: { type: "string" },
        output: { type: "string" },
        force: { type: "boolean" },
        confirm: { type: "boolean" },
      },
      input(positionals, values) {
        if (positionals.length)
          throw new ToolRegistryError("Use named options with export.");
        return { ...values, revision: Number(values.revision) };
      },
    },
  });
}
