import { confirm, select } from "@inquirer/prompts";
import { join } from "node:path";
import { openIndex, openReadIndex } from "../project/database.js";
import { reviewDialogue } from "../project/dialogue-boundaries.js";
import type { ProjectContext } from "../project/context.js";
import {
  planAssets,
  planSequence,
  type EditPlan,
} from "../project/edit-plan.js";
import {
  activateVersion,
  listPlanVersions,
  planState,
  readPlanVersion,
} from "../project/plan-versions.js";
import { sourceLabel, toMicroseconds } from "../project/sequence.js";
import { storyCoverage } from "../project/story-passages.js";
import { editPassage } from "./passage-editor.js";
import { runInteractive } from "./agent.js";
import { formatTimecode as time } from "./timecode.js";

function range(start: number, length: number): string {
  return `${time(start)}–${time(start + length)}`;
}

function cutRows(plan: EditPlan): string[] {
  const sequence = planSequence(plan);
  return [
    `Format ${sequence.width}×${sequence.height} at ${sequence.frameRate.numerator}/${sequence.frameRate.denominator} fps`,
    ...sequence.tracks.flatMap((track, index) => {
      const name = `${track.kind} ${index + 1} (${track.name})`;
      const items = new Map(track.items.map((item) => [item.id, item]));
      return track.items.map((item) => {
        if (item.kind === "transition") {
          const from = items.get(item.from);
          const to = items.get(item.to);
          const duration = toMicroseconds(item.duration);
          const location =
            from?.kind === "clip"
              ? range(
                  toMicroseconds(from.timelineStart) +
                    toMicroseconds(from.source.duration) -
                    duration,
                  duration,
                )
              : time(duration);
          return `${name} | timeline ${location} | ${item.effect} from ${from?.kind === "clip" ? sourceLabel(from) : "?"} to ${to?.kind === "clip" ? sourceLabel(to) : "?"}`;
        }
        const start = toMicroseconds(item.timelineStart);
        if (item.kind === "gap")
          return `${name} | timeline ${range(start, toMicroseconds(item.duration))} | gap`;
        const duration = toMicroseconds(item.source.duration);
        const details = [
          !item.enabled && "disabled",
          !item.linkedAudio && "source audio off",
          item.fadeInUs !== undefined && `fade in ${time(item.fadeInUs)}`,
          item.fadeOutUs !== undefined && `fade out ${time(item.fadeOutUs)}`,
          item.effects.length > 0 && `effects ${JSON.stringify(item.effects)}`,
        ].filter(Boolean);
        return [
          `${name} | timeline ${range(start, duration)} | ${sourceLabel(item)} source ${range(toMicroseconds(item.source.start), duration)}`,
          ...details,
        ].join(" | ");
      });
    }),
  ];
}

export function compareCutRanges(left: EditPlan, right: EditPlan): string[] {
  const before = cutRows(left);
  const after = cutRows(right);
  const beforeSet = new Set(before);
  const afterSet = new Set(after);
  return [
    ...before.filter((line) => !afterSet.has(line)).map((line) => "- " + line),
    ...after.filter((line) => !beforeSet.has(line)).map((line) => "+ " + line),
  ];
}

export async function reviewAlternateCuts(
  context: ProjectContext,
  renderPreview: (version: number) => Promise<boolean>,
): Promise<void> {
  const versions = await listPlanVersions(context);
  if (versions.length < 2) {
    if (versions[0])
      await editPassage(context, await readPlanVersion(context, versions[0]));
    else console.log("Save a revision to review or edit.");
    return;
  }
  const { current } = await planState(context);
  const choices = await Promise.all(
    versions.map(async (version) => {
      const plan = await readPlanVersion(context, version);
      return {
        name: `Revision ${version} · ${plan.title}${version === current ? " (active)" : ""}`,
        description: plan.brief,
        value: version,
      };
    }),
  );
  const left = await select({
    message: "First cut",
    choices: [...choices, { name: "Back", value: 0 }],
  });
  if (!left) return;
  const right = await select({
    message: "Alternate cut",
    choices: [
      ...choices.filter((choice) => choice.value !== left),
      { name: "Back", value: 0 },
    ],
  });
  if (!right) return;
  const firstPlan = await readPlanVersion(context, left);
  const secondPlan = await readPlanVersion(context, right);
  const changes = compareCutRanges(firstPlan, secondPlan);
  const showChanges = (): void => {
    console.log(`\nRevision ${left} → revision ${right}`);
    console.log(
      changes.join("\n") || "The sequence ranges and settings match.",
    );
  };
  showChanges();
  let latestDraft: number | undefined;
  while (true) {
    const action = await select({
      message: "Alternate cuts",
      choices: [
        { name: `Preview revision ${left}`, value: "left" },
        { name: `Preview revision ${right}`, value: "right" },
        { name: "Show timeline and source changes", value: "changes" },
        { name: "Review dialogue cut points", value: "dialogue" },
        { name: "Compare protected story passages", value: "story" },
        { name: "Remove protection from a story passage", value: "unprotect" },
        ...(latestDraft === undefined
          ? []
          : [{ name: `Preview new draft ${latestDraft}`, value: "draft" }]),
        { name: `Edit a passage in revision ${left}`, value: "edit-left" },
        { name: `Edit a passage in revision ${right}`, value: "edit-right" },
        {
          name: `Make revision ${left} active`,
          value: "use-left",
          disabled: current === left,
        },
        {
          name: `Make revision ${right} active`,
          value: "use-right",
          disabled: current === right,
        },
        { name: "Back", value: "back" },
      ],
    });
    if (action === "back") return;
    if (action === "changes") {
      showChanges();
      continue;
    }
    if (action === "edit-left" || action === "edit-right") {
      latestDraft =
        (await editPassage(
          context,
          action === "edit-left" ? firstPlan : secondPlan,
          action === "edit-left" ? secondPlan : firstPlan,
        )) ?? latestDraft;
      continue;
    }
    if (action === "unprotect") {
      const db = openIndex(join(context.metadataDirectory, "index.sqlite"));
      try {
        const stories = storyCoverage(db, firstPlan);
        const id = await select({
          message: "Remove protection",
          choices: [
            ...stories.map((row) => ({
              name: `${row.beat} | ${row.role} | ${range(row.startUs, row.endUs - row.startUs)}`,
              value: row.id,
            })),
            { name: "Back", value: 0 },
          ],
        });
        if (
          id &&
          (await confirm({
            message: "Remove protection from this passage?",
            default: false,
          }))
        )
          db.prepare("DELETE FROM story_passages WHERE id=?").run(id);
      } finally {
        db.close();
      }
      continue;
    }
    if (action === "story") {
      const db = openReadIndex(join(context.metadataDirectory, "index.sqlite"));
      try {
        const a = storyCoverage(db, firstPlan);
        const b = new Map(
          storyCoverage(db, secondPlan).map((row) => [row.id, row.status]),
        );
        if (!a.length)
          console.log(
            "Protect a source passage from the passage editor to track it here.",
          );
        for (const row of a)
          console.log(
            `${row.beat} | ${row.role} | asset ${row.assetVersion} ${range(row.startUs, row.endUs - row.startUs)} | Revision ${left}: ${row.status} | Revision ${right}: ${b.get(row.id)}`,
          );
      } finally {
        db.close();
      }
      continue;
    }
    if (action === "dialogue") {
      const db = openReadIndex(join(context.metadataDirectory, "index.sqlite"));
      try {
        const assets = planAssets(db);
        for (const [version, plan] of [
          [left, firstPlan],
          [right, secondPlan],
        ] as const) {
          const rows = reviewDialogue(db, plan, assets);
          const flags = rows.filter((row) => row.status === "inside-speech");
          const uncovered = rows.filter(
            (row) => row.status === "no-nearby-transcript",
          ).length;
          console.log(
            `Revision ${version}: ${flags.length} boundaries inside transcript segments, ${uncovered} without nearby transcript.`,
          );
          for (const row of flags)
            console.log(
              `${row.track} | ${row.clip} | ${row.source} | ${row.boundary} ${time(row.atUs)} | ${row.suggestedUs === null ? "Review by ear" : "Suggested " + time(row.suggestedUs)}`,
            );
        }
      } finally {
        db.close();
      }
      continue;
    }
    if (action === "left" || action === "right" || action === "draft") {
      const version =
        action === "draft" ? latestDraft! : action === "left" ? left : right;
      if (await renderPreview(version))
        await runInteractive(
          "ffplay",
          [
            "-autoexit",
            "-loglevel",
            "error",
            join(context.metadataDirectory, "previews", `plan-${version}.mp4`),
          ],
          context.root,
        );
      continue;
    }
    const version = action === "use-left" ? left : right;
    const db = openReadIndex(join(context.metadataDirectory, "index.sqlite"));
    let incomplete: number;
    try {
      incomplete = storyCoverage(
        db,
        version === left ? firstPlan : secondPlan,
      ).filter((row) => row.status !== "covered").length;
    } finally {
      db.close();
    }
    if (
      await confirm({
        message: incomplete
          ? `Revision ${version} has ${incomplete} omitted or partial protected passages. Make it active?`
          : `Make revision ${version} the active cut?`,
        default: false,
      })
    ) {
      await activateVersion(context, current, version);
      console.log(`Revision ${version} is now active.`);
      return;
    }
  }
}
