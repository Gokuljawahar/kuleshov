import { input, select } from "@inquirer/prompts";
import { join } from "node:path";
import { z } from "zod";
import type { ProjectContext } from "../project/context.js";
import type { RegisteredTool } from "../tools/registry.js";
import { runInteractive } from "./agent.js";
import { formatTimecode } from "./timecode.js";

const sources = z.array(
  z.object({
    path: z.string().min(1),
    durationSeconds: z.number().positive().nullish(),
  }),
);
const sectionUs = 30 * 60 * 1_000_000;
const results = z.object({
  moments: z.array(
    z
      .object({
        file: z.string(),
        shot: z.int().positive(),
        startUs: z.int().nonnegative(),
        endUs: z.int().positive(),
        snippet: z.string().nullable(),
      })
      .refine(({ startUs, endUs }) => startUs < endUs),
  ),
});
const printable = (text: string): string => text.replace(/\p{Cc}/gu, " ");

export async function browseMoments(
  context: ProjectContext,
  search: RegisteredTool,
): Promise<void> {
  if (context.manifest.status !== "loaded") return;
  const videos = sources.parse(context.manifest.project.videos);
  const mode = await select({
    message: "Find footage moments",
    choices: [
      { name: "Search spoken words", value: "words" },
      { name: "Speech moments", value: "speech" },
      { name: "Motion peaks", value: "motion" },
      { name: "Audio peaks", value: "audio" },
      { name: "Back", value: "back" },
    ] as const,
  });
  if (mode === "back") return;
  const query =
    mode === "words"
      ? await input({
          message: "Words spoken in the recording",
          validate: (value) =>
            (value.trim().length > 0 && value.trim().length <= 240) ||
            "Enter up to 240 characters.",
        })
      : undefined;
  const file = await select({
    message: "Search in",
    choices: [
      { name: "All indexed footage", value: undefined },
      ...videos.map(({ path }) => ({ name: printable(path), value: path })),
    ],
  });
  const duration = videos.find(({ path }) => path === file)?.durationSeconds;
  const durationUs = Math.round((duration ?? 0) * 1e6);
  const stepUs =
    sectionUs * Math.max(1, Math.ceil(durationUs / (100 * sectionUs)));
  const section =
    durationUs > sectionUs
      ? await select<{ startUs?: number; endUs?: number }>({
          message: "Time range",
          choices: [
            { name: "Entire recording", value: {} },
            ...Array.from(
              { length: Math.ceil(durationUs / stepUs) },
              (_, index) => {
                const startUs = index * stepUs;
                const endUs = Math.min(durationUs, startUs + stepUs);
                return {
                  name: `${formatTimecode(startUs)} - ${formatTimecode(endUs)}`,
                  value: { startUs, endUs },
                };
              },
            ),
          ],
        })
      : {};
  const result = await search.runForJson(
    {
      moments: true,
      query,
      signal: mode === "words" ? undefined : mode,
      file,
      ...section,
      limit: 20,
    },
    context,
  );
  if (!result.ok) throw new Error(String(result.value.error));
  const { moments } = results.parse(result.value);
  if (!moments.length) {
    console.log(
      "No matching moments. Try another search or check that indexing has finished.",
    );
    return;
  }
  const knownSources = new Set(videos.map(({ path }) => path));
  while (true) {
    const moment = await select({
      message: "Preview a moment",
      choices: [
        ...moments.map((hit) => ({
          name: `${printable(hit.file)} | ${formatTimecode(hit.startUs)}–${formatTimecode(hit.endUs)} | shot ${hit.shot}`,
          description:
            hit.snippet === null ? undefined : printable(hit.snippet),
          value: hit,
        })),
        { name: "Back", value: null },
      ],
    });
    if (!moment) return;
    if (!knownSources.has(moment.file))
      throw new Error(
        "Refresh the footage index before previewing this source.",
      );
    await runInteractive(
      "ffplay",
      [
        "-autoexit",
        "-loglevel",
        "error",
        "-ss",
        String(moment.startUs / 1e6),
        "-t",
        String((moment.endUs - moment.startUs) / 1e6),
        join(context.root, moment.file),
      ],
      context.root,
    );
  }
}
