import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runExecutable, isMissingExecutable } from "../src/ffmpeg/process.js";
import { FfmpegExitError, FfmpegTimeoutError } from "../src/ffmpeg/runner.js";
import { MediaCancelledError } from "../src/media/media-engine.js";

const { execFileAsync, spawn } = vi.hoisted(() => ({
  execFileAsync: vi.fn(),
  spawn: vi.fn(),
}));

vi.mock("node:child_process", async () => {
  const { promisify } = await import("node:util");
  return {
    execFile: Object.assign(vi.fn(), { [promisify.custom]: execFileAsync }),
    spawn,
  };
});

function mockChild() {
  return Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: vi.fn().mockReturnValue(true),
  });
}

describe("runExecutable", () => {
  let child: ReturnType<typeof mockChild>;

  beforeEach(() => {
    child = mockChild();
    spawn.mockReset().mockReturnValue(child);
    execFileAsync
      .mockReset()
      .mockResolvedValue({ stdout: "output", stderr: "" });
  });

  afterEach(() => {
    vi.useRealTimers();
    child.stdout.destroy();
    child.stderr.destroy();
  });

  it.each([
    { options: undefined, expected: 30_000 },
    { options: { timeoutMs: 0 }, expected: 0 },
  ])(
    "uses timeout $expected for ffprobe with $options",
    async ({ options, expected }) => {
      await expect(
        runExecutable("ffprobe", ["-version"], options),
      ).resolves.toBe("output");
      expect(execFileAsync).toHaveBeenCalledWith(
        "ffprobe",
        ["-version"],
        expect.objectContaining({ timeout: expected }),
      );
      expect(spawn).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, { timeoutMs: 0 }])(
    "streams FFmpeg with no timeout for options %j and accepts stderr larger than 4 MiB",
    async (options) => {
      vi.useFakeTimers();
      const result = runExecutable("ffmpeg", ["-version"], options);
      expect(spawn).toHaveBeenCalledWith("ffmpeg", ["-version"], {
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
      expect(execFileAsync).not.toHaveBeenCalled();
      child.stderr.write("x".repeat(5 * 1024 * 1024));
      child.stdout.write("output");
      await vi.advanceTimersByTimeAsync(120_000);
      expect(child.kill).not.toHaveBeenCalled();
      child.emit("close", 0, null);
      await expect(result).resolves.toBe("output");
    },
  );

  it("parses split carriage-return and newline-delimited timestamps as clamped progress during execution", async () => {
    const onProgress = vi.fn();
    const result = runExecutable("ffmpeg", ["-i", "input.mp4", "output.mp4"], {
      durationSeconds: 4,
      onProgress,
    });
    child.stderr.write("frame=10 time=00:00:");
    expect(onProgress).not.toHaveBeenCalled();
    child.stderr.write("01.00 bitrate=0\rframe=20 time=N/A\r");
    expect(onProgress).toHaveBeenLastCalledWith({
      timeSeconds: 1,
      percent: 25,
    });
    child.stderr.write(
      "frame=30 time=-00:00:00.50\rframe=40 time=00:00:03.00\n",
    );
    expect(onProgress.mock.calls).toEqual([
      [{ timeSeconds: 1, percent: 25 }],
      [{ timeSeconds: 0, percent: 0 }],
      [{ timeSeconds: 3, percent: 75 }],
    ]);
    child.stderr.write("frame=50 time=00:00:05.00");
    child.emit("close", 0, null);
    await expect(result).resolves.toBe("");
    expect(onProgress).toHaveBeenLastCalledWith({
      timeSeconds: 5,
      percent: 100,
    });
  });

  it.each([undefined, null, 0])(
    "skips percentage reporting when the duration is %s",
    async (durationSeconds) => {
      const onProgress = vi.fn();
      const result = runExecutable("ffmpeg", [], {
        durationSeconds,
        onProgress,
      });
      child.stderr.write("time=00:00:01.00\r");
      child.emit("close", 0, null);
      await result;
      expect(onProgress).not.toHaveBeenCalled();
    },
  );

  it("kills FFmpeg at the configured timeout and waits for the close event", async () => {
    vi.useFakeTimers();
    const result = runExecutable("ffmpeg", [], { timeoutMs: 120_000 });
    const checked = expect(result).rejects.toMatchObject({
      name: "FfmpegTimeoutError",
      timeoutMs: 120_000,
    });
    const settled = vi.fn();
    void result.catch(settled);

    await vi.advanceTimersByTimeAsync(119_999);
    expect(child.kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(child.kill).toHaveBeenCalledWith("SIGKILL");
    expect(settled).not.toHaveBeenCalled();
    child.emit("close", null, "SIGKILL");
    await checked;
    expect(settled).toHaveBeenCalledWith(expect.any(FfmpegTimeoutError));
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cancels before spawning when the signal is already aborted", async () => {
    const controller = new AbortController();
    const reason = new Error("stop");
    controller.abort(reason);
    await expect(
      runExecutable("ffmpeg", [], { signal: controller.signal }),
    ).rejects.toMatchObject({
      name: "MediaCancelledError",
      cause: reason,
    });
    expect(spawn).not.toHaveBeenCalled();
  });

  it("kills a running process and clears its timeout after abort", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const result = runExecutable("ffmpeg", [], {
      signal: controller.signal,
      timeoutMs: 1000,
    });
    const checked = expect(result).rejects.toBeInstanceOf(MediaCancelledError);
    controller.abort();
    expect(child.kill).toHaveBeenCalledOnce();
    expect(child.kill).toHaveBeenCalledWith("SIGKILL");
    child.emit("close", null, "SIGKILL");
    await checked;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears the timeout and removes the abort listener after success", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const result = runExecutable("ffmpeg", [], {
      signal: controller.signal,
      timeoutMs: 1000,
    });
    child.emit("close", 0, null);
    await expect(result).resolves.toBe("");
    controller.abort();
    expect(child.kill).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("preserves the executable-not-found error from spawn", async () => {
    const result = runExecutable("ffmpeg", ["-version"]);
    const error = Object.assign(new Error("spawn ffmpeg ENOENT"), {
      code: "ENOENT",
    });
    child.emit("error", error);
    child.emit("close", -2, null);
    await expect(result).rejects.toBe(error);
    expect(isMissingExecutable(error)).toBe(true);
  });

  it("reports a nonzero exit with bounded diagnostic stderr", async () => {
    const result = runExecutable("ffmpeg", []);
    const checked = expect(result).rejects.toBeInstanceOf(FfmpegExitError);
    child.stderr.write("x".repeat(5 * 1024 * 1024));
    child.stderr.write("\nInvalid data found when processing input\n");
    child.emit("close", 1, null);
    await checked;
    await expect(result).rejects.toMatchObject({
      code: 1,
      message: expect.stringContaining(
        "Invalid data found when processing input",
      ),
    });
    const error = await result.catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(FfmpegExitError);
    if (error instanceof FfmpegExitError) {
      expect(error.stderr.length).toBeLessThanOrEqual(16 * 1024);
    }
  });

  it("stops FFmpeg if a progress callback throws", async () => {
    const failure = new Error("progress handler failed");
    const result = runExecutable("ffmpeg", [], {
      durationSeconds: 2,
      onProgress: () => {
        throw failure;
      },
    });
    const checked = expect(result).rejects.toBe(failure);
    child.stderr.write("time=00:00:01.00\r");
    expect(child.kill).toHaveBeenCalledWith("SIGKILL");
    child.emit("close", null, "SIGKILL");
    await checked;
  });
});
