import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { throwIfMediaCancelled } from "../media/media-engine.js";
import { runFfmpeg, type FfmpegRunOptions } from "./runner.js";

const execFileAsync = promisify(execFile);

export const installHint =
  "Install FFmpeg (includes ffprobe) and add both executables to PATH. " +
  "On Windows, run winget install Gyan.FFmpeg. On macOS, run brew install ffmpeg-full. " +
  "On Ubuntu, run sudo apt install ffmpeg. Restart your terminal after installation.";

/** Set timeoutMs to 0 to allow the process to run without a timeout. */
export async function runExecutable(
  executable: "ffmpeg" | "ffprobe",
  args: string[],
  options: FfmpegRunOptions = {},
): Promise<string> {
  if (executable === "ffmpeg") return runFfmpeg(args, options);

  const { timeoutMs = 30_000, signal } = options;
  throwIfMediaCancelled(signal);
  try {
    const { stdout } = await execFileAsync(executable, args, {
      encoding: "utf8",
      windowsHide: true,
      timeout: timeoutMs,
      maxBuffer: 4 * 1024 * 1024,
      signal,
    });
    return stdout;
  } catch (error) {
    throwIfMediaCancelled(signal);
    throw error;
  }
}

export function isMissingExecutable(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}
