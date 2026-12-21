export interface TrimRequest {
  input: string;
  output: string;
  startSeconds: number;
  endSeconds: number;
}

export interface ConcatRequest {
  resolution?: { width: number; height: number };
  fps?: string;
  inputs: string[];
  output: string;
}

export interface EditResult {
  mode: "copy" | "reencode" | "normalize";
  reason: string;
}

export class MediaEditError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "MediaEditError";
  }
}
