import { describe, expect, it, vi } from "vitest";
import { createProgressReporter } from "../src/cli/progress.js";

describe("CLI progress reporter", () => {
  it("rewrites one fixed-width line and ends it once", () => {
    const write = vi.fn();
    const reporter = createProgressReporter(false, write);
    reporter.onProgress({ timeSeconds: 0.2, percent: 10 });
    reporter.onProgress({ timeSeconds: 2, percent: 100 });
    reporter.finish();
    reporter.finish();
    expect(write.mock.calls).toEqual([
      ["\rFFmpeg:  10.0%"],
      ["\rFFmpeg: 100.0%"],
      ["\n"],
    ]);
  });

  it("shows stages and clears leftover characters when the line gets shorter", () => {
    const write = vi.fn();
    const reporter = createProgressReporter(false, write, "Index");
    reporter.onProgress({
      timeSeconds: 0,
      percent: 25,
      stage: "Generating proxy",
      stagePercent: 40,
      detail: "take.mp4 | 2/8 jobs processed",
    });
    reporter.onProgress({
      timeSeconds: 0,
      percent: 100,
      stage: "Indexing finished",
    });
    expect(write.mock.calls[0]?.[0]).toBe(
      "\rIndex: [=====---------------]  25.0% | Generating proxy 40% | take.mp4 | 2/8 jobs processed",
    );
    const completion = String(write.mock.calls[1]?.[0]);
    expect(completion.trimEnd()).toBe(
      "\rIndex: [====================] 100.0% | Indexing finished",
    );
    expect(completion.length).toBe(String(write.mock.calls[0]?.[0]).length);
  });

  it("writes nothing in JSON mode", () => {
    const write = vi.fn();
    const reporter = createProgressReporter(true, write);
    reporter.onProgress({ timeSeconds: 2, percent: 100 });
    reporter.finish();
    expect(write).not.toHaveBeenCalled();
  });

  it("does not add a blank line when no progress was reported", () => {
    const write = vi.fn();
    createProgressReporter(false, write).finish();
    expect(write).not.toHaveBeenCalled();
  });
});
