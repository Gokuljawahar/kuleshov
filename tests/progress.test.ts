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
