import { spawn } from "node:child_process";
import {
  MediaCancelledError,
  throwIfMediaCancelled,
  type MediaExecutionOptions,
} from "../media/media-engine.js";
import { createFfmpegProgressParser } from "./progress.js";

export interface FfmpegRunOptions extends MediaExecutionOptions {
  cwd?: string;
  stdoutEncoding?: "utf8" | "latin1";
  durationSeconds?: number | null;
  /** Zero disables the timeout. */
  timeoutMs?: number;
}

export class FfmpegExitError extends Error {
  constructor(
    readonly code: number | null,
    readonly signal: NodeJS.Signals | null,
    readonly stderr: string,
  ) {
    const status =
      code === null
        ? `terminated by signal ${signal}`
        : `exited with code ${code}`;
    super(`ffmpeg ${status}.${stderr.trim() ? `\n${stderr.trim()}` : ""}`);
    this.name = "FfmpegExitError";
  }
}

export class FfmpegTimeoutError extends Error {
  constructor(readonly timeoutMs: number) {
    super(`ffmpeg timed out after ${timeoutMs} ms.`);
    this.name = "FfmpegTimeoutError";
  }
}

const diagnosticTailLength = 16 * 1024;

export async function runFfmpeg(
  args: string[],
  {
    stdoutEncoding = "utf8",
    cwd,
    durationSeconds,
    timeoutMs = 0,
    signal,
    onProgress,
  }: FfmpegRunOptions = {},
): Promise<string> {
  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 0 ||
    timeoutMs > 2_147_483_647
  ) {
    throw new RangeError(
      "timeoutMs must be an integer between 0 and 2147483647.",
    );
  }
  throwIfMediaCancelled(signal);

  const progress =
    durationSeconds != null &&
    Number.isFinite(durationSeconds) &&
    durationSeconds > 0 &&
    onProgress
      ? createFfmpegProgressParser(durationSeconds, onProgress)
      : undefined;

  return new Promise<string>((resolve, reject) => {
    const child = spawn("ffmpeg", args, {
      cwd,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const stdout: string[] = [];
    let stderr = "";
    let failure: Error | undefined;
    let timer: NodeJS.Timeout | undefined;

    function stop(error: Error): void {
      if (failure) return;
      failure = error;
      // Wait for close before settling so cancellation cannot leave FFmpeg running.
      child.kill("SIGKILL");
    }

    function abort(): void {
      stop(new MediaCancelledError(signal?.reason));
    }

    child.stdout.setEncoding(stdoutEncoding).on("data", (chunk: string) => {
      stdout.push(chunk);
    });

    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      // Stream all stderr and retain only the latest diagnostics for a failed run.
      stderr = (stderr + chunk).slice(-diagnosticTailLength);
      if (failure) return;
      try {
        progress?.write(chunk);
      } catch (error) {
        stop(error instanceof Error ? error : new Error(String(error)));
      }
    });

    child.stdout.on("error", stop);
    child.stderr.on("error", stop);
    child.on("error", (error) => {
      failure ??= error;
    });

    child.once("close", (code, exitSignal) => {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener("abort", abort);

      if (failure) {
        reject(failure);
      } else if (code !== 0) {
        reject(new FfmpegExitError(code, exitSignal, stderr));
      } else {
        try {
          progress?.finish();
          resolve(stdout.join(""));
        } catch (error) {
          reject(error);
        }
      }
    });

    if (timeoutMs > 0) {
      timer = setTimeout(
        () => stop(new FfmpegTimeoutError(timeoutMs)),
        timeoutMs,
      );
    }
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
  });
}
