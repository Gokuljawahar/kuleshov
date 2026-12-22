import { expect, it } from "vitest";
import { medianMotion } from "../src/analysis/motion.js";

it("uses only differences between samples in the same shot", () => {
  const output = `frame:0    pts:0       pts_time:0
lavfi.signalstats.YDIF=0
frame:1    pts:1       pts_time:0.2
lavfi.signalstats.YDIF=7.15751`;
  expect(medianMotion(output, [{ start: 0, end: 400000 }])).toEqual([7.15751]);
  expect(
    medianMotion(output, [
      { start: 0, end: 200000 },
      { start: 200000, end: 400000 },
    ]),
  ).toEqual([null, null]);
});
