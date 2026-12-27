import { constants, accessSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join, resolve } from "node:path";

export interface WhisperAvailability {
  binary: string | null;
  model: string | null;
}

function usable(path: string, mode: number): boolean {
  try {
    accessSync(path, mode);
    return statSync(path).isFile();
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      ["ENOENT", "ENOTDIR", "EACCES", "EPERM"].includes(String(error.code))
    )
      return false;
    throw error;
  }
}

export const modelName = "ggml-base.bin";
export function detectWhisper(root: string): WhisperAvailability {
  const binaryName =
    process.platform === "win32" ? "whisper-cli.exe" : "whisper-cli";
  const binaries = process.env.KULESHOV_WHISPER_BIN
    ? [resolve(root, process.env.KULESHOV_WHISPER_BIN)]
    : (process.env.PATH ?? "")
        .split(delimiter)
        .filter(Boolean)
        .map((dir) => join(dir, binaryName));
  const models = process.env.KULESHOV_WHISPER_MODEL
    ? [resolve(root, process.env.KULESHOV_WHISPER_MODEL)]
    : [modelName, "ggml-base.en.bin"].flatMap((name) =>
        [root, homedir()].map((dir) => join(dir, ".kuleshov", "models", name)),
      );
  return {
    binary: binaries.find((path) => usable(path, constants.X_OK)) ?? null,
    model: models.find((path) => usable(path, constants.R_OK)) ?? null,
  };
}

export function whisperSummary(state: WhisperAvailability): string {
  return `whisper.cpp CLI: ${state.binary ?? "missing"}; model: ${state.model ?? "missing"}`;
}
