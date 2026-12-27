import { sourceLabel } from "./sequence.js";
import { statSync } from "node:fs";
import { join } from "node:path";
import { connect } from "./database.js";
import type { ProjectContext } from "./context.js";
import { planSequence, type EditPlan } from "./edit-plan.js";
import { toMicroseconds } from "./sequence.js";
import { sample } from "./assets.js";
import { resolveSource, type SourceFile } from "./edit-files.js";
import type {
  AudioPlacement,
  PicturePlacement,
  RenderSegment,
} from "../media/editing.js";
import { MediaEditError } from "../media/editing.js";
import { sourceColorTags } from "../media/color.js";

export function checkStraightCutSupport(plan: EditPlan): void {
  if (!plan.sequence) return;
  const { tracks, frameRate, width, height } = plan.sequence;
  const pictureTracks = tracks.filter((track) => track.kind === "video");
  const track = pictureTracks[0];
  if (!track || tracks.some((track) => track.kind === "title"))
    throw new MediaEditError(
      "Rendering requires a base video track and supports video and audio tracks.",
    );
  if (
    BigInt(frameRate.numerator) !== 24n * BigInt(frameRate.denominator) ||
    width !== 1920 ||
    height !== 1080
  )
    throw new MediaEditError(
      "Straight-cut output requires a 1920×1080 sequence at 24 fps.",
    );
  if (!track.items.length)
    throw new MediaEditError("Straight-cut output requires at least one clip.");
  let cursor = 0;
  const items = track.items.filter((item) => item.kind !== "transition");
  const incoming = new Set<string>();
  for (const item of track.items) {
    if (item.kind === "transition") {
      const index = items.findIndex((clip) => clip.id === item.from);
      const from = items[index];
      const to = items[index + 1];
      const duration = toMicroseconds(item.duration);
      if (
        item.effect !== "dissolve" ||
        from?.kind !== "clip" ||
        to?.kind !== "clip" ||
        to.id !== item.to ||
        incoming.has(to.id) ||
        duration <= 0 ||
        duration > toMicroseconds(from.source.duration)
      )
        throw new MediaEditError(
          `Transition ${item.id} must be one dissolve between adjacent clips and fit inside the outgoing clip.`,
        );
      incoming.add(to.id);
      continue;
    }
    if (
      item.kind === "clip" &&
      (!item.enabled ||
        item.effects.length > 1 ||
        item.fadeInUs ||
        item.fadeOutUs)
    )
      throw new MediaEditError(
        `Picture clip ${item.id} requires enabled picture, at most one finishing settings block, and fades placed on an independent audio track.`,
      );
    if (toMicroseconds(item.timelineStart) !== cursor)
      throw new MediaEditError(
        `Clip ${item.id} must start at the previous cut boundary.`,
      );
    cursor += toMicroseconds(
      item.kind === "gap" ? item.duration : item.source.duration,
    );
  }
  for (const upperTrack of pictureTracks.slice(1)) {
    for (const item of upperTrack.items) {
      if (
        item.kind !== "clip" ||
        !item.enabled ||
        item.linkedAudio ||
        item.fadeInUs ||
        item.fadeOutUs ||
        item.effects.length > 1 ||
        item.effects.some((effect) => effect.gainDb !== undefined)
      )
        throw new MediaEditError(
          "Upper video tracks support enabled, picture-only clips. Set linkedAudio to false and place audio on an audio track.",
        );
      if (
        toMicroseconds(item.timelineStart) +
          toMicroseconds(item.source.duration) >
        cursor
      )
        throw new MediaEditError(
          `Cutaway ${item.id} extends beyond the base video track.`,
        );
    }
  }
  for (const audioTrack of tracks.filter((track) => track.kind === "audio")) {
    for (const item of audioTrack.items) {
      if (item.kind !== "clip" || !item.enabled)
        throw new MediaEditError(
          "Audio tracks support enabled clips with explicit start times.",
        );
      if (
        item.effects.length > 1 ||
        item.effects.some(
          (effect) => effect.grade || effect.title || effect.inputColor,
        )
      )
        throw new MediaEditError(`Audio clip ${item.id} supports gain only.`);
      if (
        toMicroseconds(item.timelineStart) +
          toMicroseconds(item.source.duration) >
        cursor
      )
        throw new MediaEditError(
          `Audio clip ${item.id} extends beyond the picture timeline.`,
        );
      if (
        (item.fadeInUs ?? 0) + (item.fadeOutUs ?? 0) >
        toMicroseconds(item.source.duration)
      )
        throw new MediaEditError(
          `Audio fades exceed the duration of clip ${item.id}.`,
        );
    }
  }
}

export async function renderInputs(
  context: ProjectContext,
  plan: EditPlan,
  mode: "preview" | "final",
): Promise<{
  clips: RenderSegment[];
  sources: SourceFile[];
  audio: AudioPlacement[];
  cutaways: PicturePlacement[];
}> {
  checkStraightCutSupport(plan);
  const db = connect(join(context.metadataDirectory, "index.sqlite"), true);
  try {
    const hasColor = db
      .prepare("PRAGMA table_info(streams)")
      .all()
      .some((column) => column.name === "color_json");
    const lookup =
      db.prepare(`SELECT s.start_us,s.end_us,v.id AS version,v.fingerprint,a.path AS source, ${hasColor ? "st.color_json" : "NULL"} AS color_json,
 (SELECT f.path FROM artifacts f JOIN jobs j ON j.id=f.job WHERE j.asset_version=v.id AND j.stage='proxy' AND j.status='done' AND f.kind='proxy') AS proxy
 FROM shots s JOIN asset_versions v ON v.id=s.asset_version JOIN assets a ON a.id=v.asset
 LEFT JOIN streams st ON st.asset_version=v.id WHERE s.id=?`);
    const assetLookup = db.prepare(`SELECT 0 AS start_us,
      round(v.duration*1000000) AS end_us,v.id AS version,v.fingerprint,a.path AS source,
      ${hasColor ? "st.color_json" : "NULL"} AS color_json,
      (SELECT f.path FROM artifacts f JOIN jobs j ON j.id=f.job
       WHERE j.asset_version=v.id AND j.stage='proxy' AND j.status='done' AND f.kind='proxy') AS proxy
      FROM asset_versions v JOIN assets a ON a.id=v.asset
      LEFT JOIN streams st ON st.asset_version=v.id
      WHERE v.id=? AND v.duration>0 AND v.id=(SELECT max(id) FROM asset_versions WHERE asset=a.id)`);
    const verifiedOriginals = new Map<number, SourceFile>();
    const sources = new Map<string, SourceFile>(),
      clips: RenderSegment[] = [],
      audio: AudioPlacement[] = [],
      cutaways: PicturePlacement[] = [],
      dissolves: PicturePlacement[] = [];
    const sequence = planSequence(plan);
    const tracks = sequence.tracks.filter((track) => track.kind === "video");
    const transitionByTarget = new Map(
      tracks[0]!.items.flatMap((item) =>
        item.kind === "transition" ? [[item.to, item] as const] : [],
      ),
    );
    const placements = sequence.tracks.flatMap((track) =>
      track.items.map((item) => ({ item, track })),
    );
    for (const { item, track } of placements) {
      if (item.kind === "gap") {
        clips.push({ gapUs: toMicroseconds(item.duration) });
        continue;
      }
      if (item.kind === "transition") continue;
      if (!item.enabled) continue;
      const clip = {
        inUs: toMicroseconds(item.source.start),
        outUs:
          toMicroseconds(item.source.start) +
          toMicroseconds(item.source.duration),
        finishing: item.effects[0],
      };
      const label = sourceLabel(item);
      const row =
        item.shot === undefined
          ? assetLookup.get(item.assetVersion!)
          : lookup.get(item.shot);
      if (
        !row ||
        clip.inUs < Number(row.start_us) ||
        clip.outUs > Number(row.end_us) ||
        clip.outUs - clip.inUs < 500000
      )
        throw new MediaEditError("Invalid saved range for " + label);
      const version = Number(row.version);
      const tags =
        typeof row.color_json === "string"
          ? sourceColorTags.parse(JSON.parse(row.color_json))
          : {};
      const needsOriginal =
        !!clip.finishing?.inputColor ||
        Object.entries(tags).some(
          ([key, value]) =>
            value !== "unknown" &&
            value !== "unspecified" &&
            value !== (key === "color_range" ? "tv" : "bt709"),
        );
      const key = `${version}:${needsOriginal}`;
      let original = verifiedOriginals.get(version);
      const verifyOriginal = async (): Promise<SourceFile> => {
        if (original) return original;
        const indexed = await resolveSource(context, String(row.source));
        if ((await sample(indexed.path)).fingerprint !== row.fingerprint)
          throw new MediaEditError(
            "Original footage has changed for " +
              label +
              ". Restore the indexed version.",
          );
        verifiedOriginals.set(version, indexed);
        return indexed;
      };
      if (item.assetVersion !== undefined) original = await verifyOriginal();
      let source = sources.get(key);
      if (!source) {
        const proxy =
          mode === "preview" && !needsOriginal && typeof row.proxy === "string"
            ? join(context.root, row.proxy)
            : undefined;
        source =
          proxy && statSync(proxy, { throwIfNoEntry: false })?.isFile()
            ? await resolveSource(context, proxy)
            : await verifyOriginal();
        sources.set(key, source);
      }
      if (track.kind === "audio") {
        audio.push({
          path: source.path,
          inUs: clip.inUs,
          outUs: clip.outUs,
          startUs: toMicroseconds(item.timelineStart),
          gainDb: clip.finishing?.gainDb,
          fadeInUs: item.fadeInUs,
          fadeOutUs: item.fadeOutUs,
        });
        continue;
      }
      if (track !== tracks[0]) {
        cutaways.push({
          ...clip,
          path: source.path,
          startUs: toMicroseconds(item.timelineStart),
        });
        continue;
      }
      const transition = transitionByTarget.get(item.id);
      if (transition) {
        const duration = toMicroseconds(transition.duration);
        if (clip.inUs - duration < Number(row.start_us))
          throw new MediaEditError(
            `Dissolve ${transition.id} needs more source footage before the in point of clip ${item.id}.`,
          );
        dissolves.push({
          path: source.path,
          inUs: clip.inUs - duration,
          outUs: clip.inUs,
          startUs: toMicroseconds(item.timelineStart) - duration,
          finishing: clip.finishing,
          fadeIn: true,
        });
      }
      clips.push({
        path: source.path,
        ...(!item.linkedAudio && { muteSourceAudio: true }),
        inUs: clip.inUs,
        outUs: clip.outUs,
        finishing: clip.finishing,
      });
    }
    return {
      clips,
      audio,
      cutaways: [...dissolves, ...cutaways],
      sources: [
        ...new Map(
          [...sources.values()].map((source) => [source.path, source]),
        ).values(),
      ],
    };
  } finally {
    db.close();
  }
}
