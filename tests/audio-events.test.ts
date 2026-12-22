import { expect, it } from "vitest";
import { loudnessEvents, silenceEvents } from "../src/analysis/audio.js";

it("reads half-second RMS windows including the final partial window", () => {
  const events = loudnessEvents(
    `frame:0    pts:0       pts_time:0
lavfi.astats.Overall.RMS_level=-21.073778
lavfi.astats.Overall.Number_of_samples=24000.000000
frame:1    pts:24000   pts_time:0.5
lavfi.astats.Overall.RMS_level=-21.073778
lavfi.astats.Overall.Number_of_samples=2400.000000`,
    550000,
  );
  expect(events).toEqual([
    { kind: "loudness", start: 0, end: 500000, level: -21.073778 },
    { kind: "loudness", start: 500000, end: 550000, level: -21.073778 },
  ]);
});

it("pairs silence tags and closes trailing silence at the audio end", () => {
  expect(
    silenceEvents(
      `frame:9 pts:9216 pts_time:0.192
lavfi.silence_start=0
frame:24 pts:24576 pts_time:0.512
lavfi.silence_end=0.5
lavfi.silence_duration=0.5
frame:60 pts:61440 pts_time:1.28
lavfi.silence_start=1.08`,
      1500000,
    ),
  ).toEqual([
    { kind: "silence", start: 0, end: 500000, level: null },
    { kind: "silence", start: 1080000, end: 1500000, level: null },
  ]);
});
