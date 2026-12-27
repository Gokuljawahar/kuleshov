import { confirm, input, select } from "@inquirer/prompts";
import { join } from "node:path";
import type { ProjectContext } from "../project/context.js";
import { openIndex, openReadIndex } from "../project/database.js";
import { reviewDialogue } from "../project/dialogue-boundaries.js";
import {
  planAssets,
  planSchema,
  planSequence,
  planShots,
  validatePlan,
  type EditPlan,
} from "../project/edit-plan.js";
import { planState, saveVersion } from "../project/plan-versions.js";
import {
  microseconds,
  sourceLabel,
  toMicroseconds,
  type SequenceClip,
} from "../project/sequence.js";
import { protectPassage, storyRoles } from "../project/story-passages.js";
import { formatTimecode } from "./timecode.js";

function bounds(clip: SequenceClip): { startUs: number; endUs: number } {
  const startUs = toMicroseconds(clip.source.start);
  return { startUs, endUs: startUs + toMicroseconds(clip.source.duration) };
}

function describe(clip: SequenceClip): string {
  const { startUs, endUs } = bounds(clip);
  return `${clip.id} | ${sourceLabel(clip)} | ${formatTimecode(startUs)} - ${formatTimecode(endUs)}`;
}

function pictureClips(plan: EditPlan): SequenceClip[] {
  return (
    planSequence(plan)
      .tracks.find((track) => track.kind === "video")
      ?.items.filter(
        (item): item is SequenceClip => item.kind === "clip" && item.enabled,
      ) ?? []
  );
}

async function chooseClip(
  plan: EditPlan,
  message: string,
): Promise<SequenceClip | null> {
  return select({
    message,
    choices: [
      ...pictureClips(plan).map((clip) => ({
        name: describe(clip),
        value: clip,
      })),
      { name: "Back", value: null },
    ],
  });
}

export function replacePictureRange(
  plan: EditPlan,
  selected: SequenceClip,
  replacement: SequenceClip,
): EditPlan {
  const draft = planSchema.strip().parse(plan);
  const { startUs, endUs } = bounds(replacement);
  const reference =
    replacement.shot === undefined
      ? { assetVersion: replacement.assetVersion }
      : { shot: replacement.shot };
  if (draft.beats) {
    let index = 0;
    for (const beat of draft.beats) {
      beat.clips = beat.clips.map((clip) => {
        if (`clip-${++index}` !== selected.id) return clip;
        return {
          ...reference,
          inUs: startUs,
          outUs: endUs,
          note: clip.note,
          finishing: clip.finishing,
        };
      });
    }
    return draft;
  }
  const sequence = planSequence(draft);
  const track = sequence.tracks.find((candidate) => candidate.kind === "video");
  const duration = endUs - startUs;
  const delta = duration - toMicroseconds(selected.source.duration);
  if (
    !track ||
    (delta !== 0 &&
      (sequence.tracks.length !== 1 ||
        track.items.some((item) => item.kind === "transition")))
  )
    throw new Error(
      "Changing duration here requires a single video track without transitions.",
    );
  let found = false;
  track.items = track.items.map((item) => {
    if (item.kind === "clip" && item.id === selected.id) {
      found = true;
      return {
        ...item,
        shot: undefined,
        assetVersion: undefined,
        ...reference,
        source: {
          start: microseconds(startUs),
          duration: microseconds(duration),
        },
      };
    }
    if (found && item.kind !== "transition" && delta !== 0)
      return {
        ...item,
        timelineStart: microseconds(toMicroseconds(item.timelineStart) + delta),
      };
    return item;
  });
  return draft;
}

export async function editPassage(
  context: ProjectContext,
  plan: EditPlan,
  alternate?: EditPlan,
): Promise<number | undefined> {
  const selected = await chooseClip(plan, "Passage in this revision");
  if (!selected) return;
  const action = await select({
    message: "Passage",
    choices: [
      { name: "Enter source in and out times", value: "range" },
      { name: "Apply one dialogue suggestion", value: "dialogue" },
      {
        name: "Use a source range from the other revision",
        value: "take",
        disabled: !alternate,
      },
      { name: "Protect as a story passage", value: "protect" },
      { name: "Back", value: "back" },
    ],
  });
  if (action === "back") return;
  const { startUs, endUs } = bounds(selected);
  const path = join(context.metadataDirectory, "index.sqlite");
  if (action === "protect") {
    const beat = await input({
      message: "Story beat name",
      validate: (value) =>
        (value.trim().length > 0 && value.length <= 120) ||
        "Enter up to 120 characters.",
    });
    const role = await select({
      message: "Role in this beat",
      choices: storyRoles.map((value) => ({ value })),
    });
    const db = openIndex(path);
    try {
      const assetVersion =
        selected.assetVersion ??
        Number(
          db
            .prepare("SELECT asset_version FROM shots WHERE id=?")
            .get(selected.shot!)?.asset_version,
        );
      validatePlan(
        planSchema.strip().parse(plan),
        planShots(db),
        planAssets(db),
      );
      protectPassage(db, { assetVersion, startUs, endUs }, beat, role);
    } finally {
      db.close();
    }
    console.log("Story passage protected.");
    return;
  }

  const previous = (await planState(context)).current;
  let replacement: SequenceClip;
  if (action === "take" && alternate) {
    const candidate = await chooseClip(
      alternate,
      "Source range to copy into this passage",
    );
    if (!candidate) return;
    replacement = candidate;
  } else {
    let start = startUs;
    let end = endUs;
    if (action === "range") {
      const ask = async (label: string, value: number): Promise<number> =>
        Math.round(
          Number(
            await input({
              message: label,
              default: String(value / 1e6),
              validate: (text) =>
                (/^\d+(?:\.\d{1,6})?$/.test(text.trim()) &&
                  Number.isSafeInteger(Math.round(Number(text) * 1e6))) ||
                "Enter source seconds with up to six decimal places.",
            }),
          ) * 1e6,
        );
      start = await ask("Source in (seconds)", start);
      end = await ask("Source out (seconds)", end);
    } else {
      const db = openReadIndex(path);
      let suggestions;
      try {
        const track = planSequence(plan).tracks.find(
          (candidate) => candidate.kind === "video",
        );
        suggestions = reviewDialogue(db, plan, planAssets(db)).filter(
          (row) =>
            row.trackId === track?.id &&
            row.clip === selected.id &&
            row.suggestedUs !== null,
        );
      } finally {
        db.close();
      }
      if (!suggestions.length) {
        console.log("No nearby dialogue suggestion for this passage.");
        return;
      }
      const point = await select({
        message: "Apply to draft",
        choices: [
          ...suggestions.map((row) => ({
            name: `${row.boundary} ${formatTimecode(row.atUs)} → ${formatTimecode(row.suggestedUs!)}`,
            value: row,
          })),
          { name: "Back", value: null },
        ],
      });
      if (!point) return;
      if (point.boundary === "in") start = point.suggestedUs!;
      else end = point.suggestedUs!;
    }
    replacement = {
      ...selected,
      source: {
        start: microseconds(start),
        duration: microseconds(end - start),
      },
    };
  }

  const draft = replacePictureRange(plan, selected, replacement);
  const db = openReadIndex(path);
  try {
    const summary = validatePlan(draft, planShots(db), planAssets(db));
    for (const warning of summary.warnings) console.log(warning);
  } finally {
    db.close();
  }
  if (
    !(await confirm({
      message: "Save this change as a new draft revision?",
      default: false,
    }))
  )
    return;
  const saved = await saveVersion(context, draft, false, previous, true);
  if (saved.ok) {
    console.log(
      `Saved draft revision ${saved.version}. Open it in review to preview or activate it.`,
    );
    return saved.version;
  }
}
