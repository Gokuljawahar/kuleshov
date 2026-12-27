import { select, input } from "@inquirer/prompts";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { runFfmpeg } from "../ffmpeg/runner.js";
import { planSequence, type EditPlan } from "../project/edit-plan.js";
import { readPlanVersion } from "../project/plan-versions.js";
import type { ProjectContext } from "../project/context.js";
import { sourceLabel, toMicroseconds } from "../project/sequence.js";
import { runInteractive } from "./agent.js";

const previewFps = 30;
const previewFrame = (us: number): number =>
  Math.round((us * previewFps) / 1e6);

export function previewFrameSource(plan: EditPlan, frame: number): string {
  const tracks = planSequence(plan).tracks.filter(
    (track) => track.kind === "video",
  );
  for (const track of tracks.reverse()) {
    for (const item of track.items) {
      if (item.kind === "transition" || (item.kind === "clip" && !item.enabled))
        continue;
      const start = toMicroseconds(item.timelineStart);
      const duration = toMicroseconds(
        item.kind === "gap" ? item.duration : item.source.duration,
      );
      const first = previewFrame(start);
      if (frame < first || frame >= previewFrame(start + duration)) continue;
      if (item.kind === "gap") return "Black gap";
      const source =
        toMicroseconds(item.source.start) / 1e6 + (frame - first) / previewFps;
      const blend = track.items.find(
        (candidate) =>
          candidate.kind === "transition" &&
          candidate.from === item.id &&
          frame >=
            previewFrame(start + duration - toMicroseconds(candidate.duration)),
      );
      return `${track.name} · ${sourceLabel(item)} · planned source time ${source.toFixed(3)} s${blend?.kind === "transition" ? ` · dissolve into ${blend.to}` : ""}`;
    }
  }
  return "Outside the picture timeline";
}

export async function extractReviewFrame(
  path: string,
  frame: number,
  output: string,
  scope?: "waveform" | "vectorscope",
): Promise<void> {
  if (!Number.isSafeInteger(frame) || frame < 0)
    throw new Error("Enter a nonnegative whole frame number.");
  await runFfmpeg([
    "-nostdin",
    "-v",
    "error",
    "-n",
    "-i",
    path,
    "-map",
    "0:v:0",
    "-vf",
    [
      `select=eq(n\\,${frame})`,
      ...(scope === "waveform" ? ["waveform=graticule=green"] : []),
      ...(scope === "vectorscope"
        ? ["vectorscope=m=color2:g=color:c=709"]
        : []),
      "scale=640:360:force_original_aspect_ratio=decrease,pad=640:360:(ow-iw)/2:(oh-ih)/2,setsar=1",
    ].join(","),
    "-frames:v",
    "1",
    "-update",
    "1",
    output,
  ]);
  const info = await stat(output).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  });
  if (!info?.size)
    throw new Error(`Frame ${frame} is outside ${basename(path)}.`);
}

export async function reviewPreview(
  context: ProjectContext,
  paths: string[],
  compare: boolean,
  scope?: "waveform" | "vectorscope",
): Promise<void> {
  const choices = paths.flatMap((path) => {
    const version = /^plan-(\d+)\.mp4$/.exec(basename(path))?.[1];
    return version
      ? [
          {
            name: `Revision ${version}`,
            value: { version: Number(version), path },
          },
        ]
      : [];
  });
  if (choices.length < (compare ? 2 : 1))
    throw new Error(
      compare
        ? "Render two preview revisions to compare them."
        : "Render a preview revision to inspect its frames.",
    );
  const first = await select({
    message: compare ? "Left revision" : "Preview revision",
    choices,
  });
  const selected = compare
    ? [
        first,
        await select({
          message: "Right revision",
          choices: choices.filter(
            (choice) => choice.value.version !== first.version,
          ),
        }),
      ]
    : [first];
  const text = await input({
    message: "Preview frame (zero-based, 30 fps)",
    default: "0",
    validate: (value) =>
      (/^\d+$/.test(value) && Number.isSafeInteger(Number(value))) ||
      "Enter a nonnegative whole frame number.",
  });
  const frame = Number(text);
  const temporary = await mkdtemp(join(context.metadataDirectory, "review-"));
  try {
    const images: string[] = [];
    for (const [index, revision] of selected.entries()) {
      const plan = await readPlanVersion(context, revision.version);
      const image = join(temporary, `frame-${index}.png`);
      await extractReviewFrame(revision.path, frame, image, scope);
      images.push(image);
      console.log(
        `Revision ${revision.version}, frame ${frame} · ${previewFrameSource(plan, frame)}`,
      );
    }
    let picture = images[0]!;
    if (images.length === 2) {
      picture = join(temporary, "comparison.png");
      await runFfmpeg([
        "-nostdin",
        "-v",
        "error",
        "-n",
        "-i",
        images[0]!,
        "-i",
        images[1]!,
        "-filter_complex",
        "hstack",
        "-frames:v",
        "1",
        "-update",
        "1",
        picture,
      ]);
    }
    console.log("Press Q in the player to return to the studio.");
    await runInteractive(
      "ffplay",
      ["-loglevel", "error", "-loop", "0", picture],
      context.root,
    );
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
