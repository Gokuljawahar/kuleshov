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
  let started = false;

  return {
    onProgress({ percent }) {
      if (json) return;
      started = true;
      write(`\r${label}: ${percent.toFixed(1).padStart(5)}%`);
    },
    finish() {
      if (!started) return;
      write("\n");
      started = false;
    },
  };
}
