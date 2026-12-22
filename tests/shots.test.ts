import { expect, it } from "vitest";
import { shotRanges } from "../src/analysis/shots.js";

it("turns an scdet boundary into contiguous microsecond ranges", () => {
  const output = `frame:13   pts:520000  pts_time:0.52
lavfi.scd.mafd=85.547
lavfi.scd.score=85.547
lavfi.scd.time=0.52`;
  expect(shotRanges(output, 1040000)).toEqual([
    { start: 0, end: 520000, confidence: 1 },
    { start: 520000, end: 1040000, confidence: 85.547 / 100 },
  ]);
  expect(shotRanges("", 200)).toEqual([{ start: 0, end: 200, confidence: 1 }]);
});
