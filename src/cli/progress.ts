import type { MediaProgress } from "../media/media-engine.js";

interface ProgressReporter {
  onProgress(progress: MediaProgress): void;
  finish(): void;
}

export function createProgressReporter(
  json: boolean,
  write: (text: string) => void,
  label = "FFmpeg",
): ProgressReporter {
  let previousWidth = 0;
  let previousLine = "";

  return {
    onProgress({ percent, stage, detail, stagePercent }) {
      if (json) return;
      const bounded = Math.max(0, Math.min(percent, 100));
      const percentage = bounded.toFixed(1).padStart(5);
      const columns = process.stderr.columns || Infinity;
      const barWidth = columns < 100 ? 10 : 20;
      const filled = Math.floor((bounded / 100) * barWidth);
      const bar = stage
        ? `[${"=".repeat(filled)}${"-".repeat(barWidth - filled)}] `
        : "";
      const stageText =
        stagePercent === undefined
          ? stage
          : `${stage} ${Math.floor(stagePercent * 10) / 10}%`;
      const line = [`${label}: ${bar}${percentage}%`, stageText, detail]
        .filter(Boolean)
        .join(" | ")
        .replace(/\p{Cc}/gu, " ");
      const visible =
        line.length >= columns ? line.slice(0, columns - 2) + "?" : line;
      if (visible === previousLine) return;
      previousLine = visible;
      write(`\r${visible.padEnd(Math.min(previousWidth, columns - 1))}`);
      previousWidth = visible.length;
    },
    finish() {
      if (!previousWidth) return;
      write("\n");
      previousWidth = 0;
      previousLine = "";
    },
  };
}
