import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import { planClips, type EditPlan } from "./edit-plan.js";
import type { PreviewClip } from "../media/editing.js";

const fps = 24;
const time = (value: number) => ({
  OTIO_SCHEMA: "RationalTime.1",
  rate: fps,
  value,
});
const item = { metadata: {}, effects: [], markers: [], source_range: null };

export function xmlAttribute(value: string): string {
  for (const ch of value) {
    const code = ch.codePointAt(0)!;
    if (
      (code < 32 && ![9, 10, 13].includes(code)) ||
      (code >= 0xd800 && code <= 0xdfff) ||
      code === 0xfffe ||
      code === 0xffff
    )
      throw new Error("The plan contains a character unsupported by XML 1.0.");
  }
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\n", "&#10;")
    .replaceAll("\r", "&#13;")
    .replaceAll("\t", "&#9;");
}

export function timelineDocument(
  plan: EditPlan,
  clips: PreviewClip[],
  format: "otio" | "fcpxml",
): string {
  const files = [...new Set(clips.map((clip) => clip.path))];
  const resources = new Map(
    files.map((file, index) => [file, "a" + (index + 1)]),
  );
  let elapsedUs = 0,
    frames = 0,
    index = 0;
  const cuts = planClips(plan).flatMap((beat, beatIndex) =>
    beat.clips.map((clip) => {
      const path = clips[index++]!.path;
      const offset = frames;
      elapsedUs += clip.outUs - clip.inUs;
      frames = Math.round((elapsedUs * fps) / 1e6);
      return {
        path,
        offset,
        duration: frames - offset,
        startUs: clip.inUs,
        shot: clip.shot,
        assetVersion: clip.assetVersion,
        beat: beat.label,
        beatIndex,
      };
    }),
  );
  if (format === "otio") {
    const children = cuts.map((cut) => ({
      ...item,
      OTIO_SCHEMA: "Clip.1",
      name: basename(cut.path),
      metadata: {
        kuleshov: {
          beat: cut.beat,
          beatIndex: cut.beatIndex,
          shot: cut.shot,
          assetVersion: cut.assetVersion,
        },
      },
      source_range: {
        OTIO_SCHEMA: "TimeRange.1",
        start_time: time((cut.startUs * fps) / 1e6),
        duration: time(cut.duration),
      },
      media_reference: {
        OTIO_SCHEMA: "ExternalReference.1",
        name: "",
        metadata: {},
        available_range: null,
        target_url: pathToFileURL(cut.path).href,
      },
    }));
    return (
      JSON.stringify(
        {
          OTIO_SCHEMA: "Timeline.1",
          name: plan.title,
          metadata: {},
          global_start_time: time(0),
          tracks: {
            ...item,
            OTIO_SCHEMA: "Stack.1",
            name: "tracks",
            children: [
              {
                ...item,
                OTIO_SCHEMA: "Track.1",
                name: "V1",
                kind: "Video",
                children,
              },
            ],
          },
        },
        null,
        2,
      ) + "\n"
    );
  }
  const assets = files.map(
    (file) =>
      `<asset id="${resources.get(file)}" name="${xmlAttribute(basename(file))}" src="${xmlAttribute(pathToFileURL(file).href)}"/>`,
  );
  const spine = cuts.map(
    (cut) =>
      `<asset-clip ref="${resources.get(cut.path)}" name="${xmlAttribute(cut.beat)}" offset="${cut.offset}/24s" start="${cut.startUs}/1000000s" duration="${cut.duration}/24s"/>`,
  );
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<!DOCTYPE fcpxml>",
    '<fcpxml version="1.6"><resources>',
    '<format id="f1" frameDuration="1/24s" width="1920" height="1080"/>',
    ...assets,
    `</resources><project name="${xmlAttribute(plan.title)}"><sequence format="f1" duration="${frames}/24s"><spine>`,
    ...spine,
    "</spine></sequence></project></fcpxml>",
    "",
  ].join("\n");
}
