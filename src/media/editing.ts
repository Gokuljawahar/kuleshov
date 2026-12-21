export interface TrimRequest {
  input: string;
  output: string;
  startSeconds: number;
  endSeconds: number;
}

export interface EditResult {
  mode: "copy" | "reencode";
  reason: string;
}

export class MediaEditError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "MediaEditError";
  }
}
