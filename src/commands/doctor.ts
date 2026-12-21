import {
  installHint,
  isMissingExecutable,
  runExecutable,
} from "../ffmpeg/process.js";

type ToolStatus =
  { available: true; version: string } | { available: false; error: string };

async function checkTool(
  executable: "ffmpeg" | "ffprobe",
): Promise<ToolStatus> {
  try {
    const output = await runExecutable(executable, ["-version"], {
      timeoutMs: 30_000,
    });
    const version = output.trim().split(/\r?\n/)[0];
    if (!version) throw new Error("No version information returned.");
    return { available: true, version };
  } catch (error) {
    return {
      available: false,
      error: isMissingExecutable(error)
        ? `${executable} was not found on PATH.`
        : `${executable} could not run: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export async function doctor() {
  const [ffmpeg, ffprobe] = await Promise.all([
    checkTool("ffmpeg"),
    checkTool("ffprobe"),
  ]);
  const ok = ffmpeg.available && ffprobe.available;
  return { ok, ffmpeg, ffprobe, ...(!ok && { installHint }) };
}
