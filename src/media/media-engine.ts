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
  checkAvailability(): Promise<EngineAvailability>;
  probeVideo(filename: string): Promise<VideoMetadata>;
}
