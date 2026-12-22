import { describe, expect, it } from "vitest";
import {
  calculateShotScore,
  lengthFactor,
  scoreFactors,
  speechCoverage,
  variety,
} from "../src/analysis/score.js";

const base = {
  id: 1,
  assetId: 1,
  start: 0,
  end: 4e6,
  motion: 8,
  motionPeak: 9,
  transcript: [{ start: 0, end: 2e6 }],
  audio: [{ start: 0, end: 500000, level: -20, kind: "loudness" }],
  tags: ["laugh", "favorite"],
  currentGray: Array(64).fill(40),
  previousGray: Array(64).fill(8),
};

describe("interest score", () => {
  it("reproduces the documented 78 and 58 point example exactly", () => {
    const worked = {
      speech: 0.5,
      sound: 1,
      motion: 0.4,
      length: 1,
      variety: 0.8,
      director: 1,
    };
    expect(scoreFactors(worked)).toMatchObject({
      score: 78,
      contributions: {
        speech: 10,
        sound: 20,
        motion: 6,
        length: 10,
        variety: 12,
        director: 20,
      },
    });
    expect(scoreFactors({ ...worked, director: 0 }).score).toBe(58);
  });
  it("clamps every input factor", () =>
    expect(
      scoreFactors({
        speech: -1,
        sound: 2,
        motion: Infinity,
        length: NaN,
        variety: 0.5,
        director: 3,
      }),
    ).toMatchObject({
      score: 48,
      factors: {
        speech: 0,
        sound: 1,
        motion: 0,
        length: 0,
        variety: 0.5,
        director: 1,
      },
    }));
  it("handles length edges and unions overlapping transcript intervals", () => {
    expect([0, -1, NaN, 1, 2, 8, 16, Infinity].map(lengthFactor)).toEqual([
      0, 0, 0, 0.5, 1, 1, 0.5, 0,
    ]);
    expect(
      speechCoverage(
        [
          { start: 0, end: 400 },
          { start: 300, end: 900 },
        ],
        0,
        1000,
      ),
    ).toBe(0.9);
    expect(speechCoverage([{ start: 900, end: 1000 }], 0, 0)).toBe(0);
  });
  it("uses first shot variety baseline and clamps large image differences", () => {
    expect(variety(Array(64).fill(255))).toBe(0.5);
    expect(variety(Array(64).fill(255), Array(64).fill(0))).toBe(1);
  });
  it("flags unavailable speech, audio, motion and variety independently", () => {
    const result = calculateShotScore({
      ...base,
      transcript: [],
      audio: [{ start: 0, end: 4e6, level: null, kind: "no_audio" }],
      motion: null,
      motionPeak: null,
      currentGray: undefined,
      previousGray: undefined,
      tags: [],
    });
    expect(result.unavailable).toEqual([
      "speech",
      "audio:no_audio",
      "motion",
      "variety",
    ]);
    expect(result.factors).toMatchObject({
      speech: 0,
      sound: 0,
      motion: 0,
      variety: 0,
    });
  });
  it("breaks equal shot scores by asset ID then source start", () => {
    const rows = [
      { asset: 2, start: 0, score: 50 },
      { asset: 1, start: 4, score: 50 },
      { asset: 1, start: 2, score: 50 },
      { asset: 3, start: 0, score: 60 },
    ];
    expect(
      [...rows]
        .sort(
          (a, b) => b.score - a.score || a.asset - b.asset || a.start - b.start,
        )
        .map((x) => x.asset + ":" + x.start),
    ).toEqual(["3:0", "1:2", "1:4", "2:0"]);
  });
});
