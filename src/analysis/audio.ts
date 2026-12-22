import { inspectEditMedia } from "../ffmpeg/edit-probe.js";
import { frames, measure } from "./metadata.js";
import { sample } from "../project/assets.js";
import { type Stage } from "./stage.js";

interface AudioEvent {
  kind: "loudness" | "silence" | "no_audio";
  start: number;
  end: number;
  level: number | null;
}

const rate = 48000;
export function loudnessEvents(
  output: string,
  durationUs: number,
): AudioEvent[] {
  return frames(output)
    .map(({ timeUs, tags }): AudioEvent => {
      const rms = Number(
        tags["lavfi.astats.Overall.RMS_level"]?.replace("-inf", "-Infinity"),
      );
      const samples = Number(tags["lavfi.astats.Overall.Number_of_samples"]);
      if (Number.isNaN(rms) || !Number.isInteger(samples) || samples <= 0)
        throw new Error("Invalid astats window.");
      return {
        kind: "loudness",
        start: timeUs,
        end: Math.min(durationUs, timeUs + Math.round((samples / rate) * 1e6)),
        level: rms,
      };
    })
    .filter((event) => event.end > event.start);
}

export function silenceEvents(output: string, audioEnd: number): AudioEvent[] {
  const events: AudioEvent[] = [];
  let start: number | undefined;
  for (const { tags } of frames(output)) {
    for (const key of ["start", "end"]) {
      const value = tags["lavfi.silence_" + key];
      if (value === undefined) continue;
      const time = Math.round(Number(value) * 1e6);
      if (!Number.isSafeInteger(time))
        throw new Error("Invalid silencedetect timestamp.");
      if (key === "start") start = time;
      else if (start !== undefined) {
        events.push({
          kind: "silence",
          start,
          end: Math.min(audioEnd, time),
          level: null,
        });
        start = undefined;
      }
    }
  }
  if (start !== undefined && audioEnd > start)
    events.push({ kind: "silence", start, end: audioEnd, level: null });
  return events;
}

// Ignore pauses shorter than half a second in normal speech.
const minimumSilenceSeconds = 0.5;

export const audio: Stage = {
  name: "audio",
  migration: `CREATE TABLE audio_events(id INTEGER PRIMARY KEY, asset_version INTEGER NOT NULL REFERENCES asset_versions,
    kind TEXT NOT NULL CHECK(kind IN ('silence','loudness','no_audio')), start_us INTEGER NOT NULL,
    end_us INTEGER NOT NULL, level_db REAL);`,
  async run(context) {
    const path = context.source;
    if ((await sample(path)).fingerprint !== context.fingerprint)
      throw new Error(
        "Source contents differ from the indexed version. Run init.",
      );
    const events: AudioEvent[] = [];
    if ((await inspectEditMedia(path)).audio) {
      const output = await measure(
        path,
        "a",
        "aresample=48000,asetnsamples=n=24000:p=0,astats=metadata=1:reset=1:measure_perchannel=none:measure_overall=RMS_level+Number_of_samples,ametadata=print:file=-",
      );
      const windows = loudnessEvents(output, context.durationUs);
      if (!windows.length) throw new Error("No measurable audio windows.");
      const silence = await measure(
        path,
        "a",
        `silencedetect=noise=-50dB:d=${minimumSilenceSeconds},ametadata=print:file=-`,
      );
      for (const event of windows) events.push(event);
      events.push(...silenceEvents(silence, windows.at(-1)!.end));
    } else {
      events.push({
        kind: "no_audio",
        start: 0,
        end: context.durationUs,
        level: null,
      });
    }
    const insert = context.db.prepare(
      "INSERT INTO audio_events(asset_version,kind,start_us,end_us,level_db) VALUES (?,?,?,?,?)",
    );
    for (const event of events)
      insert.run(
        context.version,
        event.kind,
        event.start,
        event.end,
        event.level,
      );
  },
};
