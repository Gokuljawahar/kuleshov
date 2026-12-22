import type {
  ConcatRequest,
  EditResult,
  PreviewRequest,
  FinalRequest,
  TrimRequest,
} from "./editing.js";

export interface VideoMetadata {
  durationSeconds: number | null;
  resolution: { width: number; height: number };
  codec: string;
}

export class FileProbeError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "FileProbeError";
  }
}

export interface MediaProgress {
  timeSeconds: number;
  percent: number;
}

export interface MediaExecutionOptions {
  signal?: AbortSignal;
  onProgress?: (progress: MediaProgress) => void;
}

export class MediaCancelledError extends Error {
  constructor(reason?: unknown) {
    super("Media operation cancelled.", { cause: reason });
    this.name = "MediaCancelledError";
  }
}

export function throwIfMediaCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new MediaCancelledError(signal.reason);
}

export type ComponentStatus =
  { available: true; version: string } | { available: false; error: string };

export type EngineAvailability<
  Components extends Record<string, ComponentStatus> = Record<
    string,
    ComponentStatus
  >,
> =
  | { ok: true; components: Components }
  | { ok: false; components: Components; installHint: string };

export interface MediaEngine {
  final(
    request: FinalRequest,
    options?: MediaExecutionOptions,
  ): Promise<number>;
  preview(
    request: PreviewRequest,
    options?: MediaExecutionOptions,
  ): Promise<number>;
  checkAvailability(
    options?: MediaExecutionOptions,
  ): Promise<EngineAvailability>;
  probeVideo(
    filename: string,
    options?: MediaExecutionOptions,
  ): Promise<VideoMetadata>;
  trim(
    request: TrimRequest,
    options?: MediaExecutionOptions,
  ): Promise<EditResult>;
  concat(
    request: ConcatRequest,
    options?: MediaExecutionOptions,
  ): Promise<EditResult>;
}
