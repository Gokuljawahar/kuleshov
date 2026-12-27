import type { MediaProgress } from "../media/media-engine.js";

interface ProgressParser {
  write(chunk: string): void;
  finish(): void;
}

// FFmpeg uses carriage returns for stats and may split a timestamp across chunks.
export function createFfmpegProgressParser(
  durationSeconds: number,
  onProgress: (progress: MediaProgress) => void,
): ProgressParser {
  let pending = "";

  function report(line: string): void {
    const match =
      /(?:^out_|^|\s)time=\s*(-?)(\d+):([0-5]\d):([0-5]\d(?:\.\d+)?)(?=\s|$)/.exec(
        line,
      );
    if (!match) return;
    const seconds =
      Number(match[2]) * 3600 + Number(match[3]) * 60 + Number(match[4]);
    if (!Number.isFinite(seconds)) return;
    const timeSeconds = match[1] === "-" ? 0 : seconds;
    const percent = Math.min(100, (timeSeconds / durationSeconds) * 100);
    onProgress({ timeSeconds, percent });
  }

  return {
    write(chunk) {
      const lines = (pending + chunk).split(/[\r\n]/);
      // Keep a partial stats line without accumulating arbitrarily long diagnostics.
      pending = (lines.pop() ?? "").slice(-4096);
      for (const line of lines) report(line);
    },
    finish() {
      report(pending);
      pending = "";
    },
  };
}
