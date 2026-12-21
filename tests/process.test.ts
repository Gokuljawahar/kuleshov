import { beforeEach, describe, expect, it, vi } from "vitest";
import { runExecutable } from "../src/ffmpeg/process.js";

const execFileAsync = vi.hoisted(() => vi.fn());

vi.mock("node:child_process", async () => {
  const { promisify } = await import("node:util");
  return {
    execFile: Object.assign(vi.fn(), { [promisify.custom]: execFileAsync }),
  };
});

describe("runExecutable", () => {
  beforeEach(() => {
    execFileAsync
      .mockReset()
      .mockResolvedValue({ stdout: "output", stderr: "" });
  });

  it.each([
    { executable: "ffprobe", options: undefined, expected: 30_000 },
    { executable: "ffmpeg", options: undefined, expected: 0 },
    {
      executable: "ffmpeg",
      options: { timeoutMs: 120_000 },
      expected: 120_000,
    },
    { executable: "ffprobe", options: { timeoutMs: 0 }, expected: 0 },
  ] as const)(
    "uses timeout $expected for $executable with $options",
    async ({ executable, options, expected }) => {
      await expect(
        runExecutable(executable, ["-version"], options),
      ).resolves.toBe("output");
      expect(execFileAsync).toHaveBeenCalledWith(
        executable,
        ["-version"],
        expect.objectContaining({ timeout: expected }),
      );
    },
  );
});
