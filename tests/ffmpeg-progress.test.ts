import { describe, expect, it, vi } from "vitest";
import { createFfmpegProgressParser } from "../src/ffmpeg/progress.js";

describe("FFmpeg progress parser", () => {
  it("handles long durations, split timestamps, and the final unterminated line", () => {
    const report = vi.fn();
    const parser = createFfmpegProgressParser(7200, report);
    parser.write("frame=1 time=01:00:");
    parser.write("00.00 speed=1x\rtime=invalid\ntime=00:67:00.00\n");
    expect(report.mock.calls).toEqual([[{ timeSeconds: 3600, percent: 50 }]]);
    parser.write("time=02:00:00.50");
    parser.finish();
    parser.finish();
    expect(report.mock.calls).toEqual([
      [{ timeSeconds: 3600, percent: 50 }],
      [{ timeSeconds: 7200.5, percent: 100 }],
    ]);
  });

  it("handles negative timestamps and ignores unrelated diagnostics", () => {
    const report = vi.fn();
    const parser = createFfmpegProgressParser(10, report);
    parser.write("bitrate=N/A\nmtime=00:00:02.00\rtime=-00:00:01.25\r");
    expect(report.mock.calls).toEqual([[{ timeSeconds: 0, percent: 0 }]]);
  });
});
