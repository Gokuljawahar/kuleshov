import { z } from "zod";
import type { ProjectContext } from "../project/context.js";

export type ToolResult = { ok: true } | { ok: false };

export type ToolFailure = { ok: false; error: string };

export interface Tool<Input, Result extends ToolResult> {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: z.ZodType<Input>;
  run(input: Input, context: ProjectContext): Promise<Result>;
}

export const emptyInputSchema = z.strictObject({});
export type EmptyInput = z.infer<typeof emptyInputSchema>;
