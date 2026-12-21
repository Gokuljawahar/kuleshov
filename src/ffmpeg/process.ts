import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const installHint =
  "Install FFmpeg (includes ffprobe) and add both executables to PATH. " +
  "On Windows, run winget install Gyan.FFmpeg. On macOS, run brew install ffmpeg. " +
  "On Ubuntu, run sudo apt install ffmpeg. Restart your terminal after installation.";

export async function runExecutable(
  executable: "ffmpeg" | "ffprobe",
  args: string[],
): Promise<string> {
  const { stdout } = await execFileAsync(executable, args, {
    encoding: "utf8",
    windowsHide: true,
    timeout: 30_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  return stdout;
}

export function isMissingExecutable(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}
