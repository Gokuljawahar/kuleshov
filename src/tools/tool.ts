import { z } from "zod";
import type { ProjectContext } from "../project/context.js";

export interface ConfirmationRequired {
  ok: false;
  status: "confirmation_required";
  error: string;
  estimate: {
    destination: string;
    sourceMinutes: number | null;
    wallTimeSeconds: number | null;
    temporaryBytes: number | null;
    outputBytes: number | null;
    fees: string | null;
  };
}

export type ToolResult =
  | { ok: true; status?: never }
  | { ok: false; status?: never }
  | ConfirmationRequired;

export type ToolFailure = { ok: false; error: string };

export interface Tool<Input, Result extends ToolResult> {
  readonly sharesExcerpts?: boolean;
  readonly name: string;
  readonly description: string;
  readonly inputSchema: z.ZodType<Input>;
  run(input: Input, context: ProjectContext): Promise<Result>;
}

export const emptyInputSchema = z.strictObject({});
export type EmptyInput = z.infer<typeof emptyInputSchema>;
