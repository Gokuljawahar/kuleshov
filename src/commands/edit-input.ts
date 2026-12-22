import { z } from "zod";
import type { OutputLine } from "../tools/registry.js";
import type { ConfirmationRequired, ToolFailure } from "../tools/tool.js";
import type { EditResult } from "../media/editing.js";

export const filenameSchema = z
  .string()
  .refine((value) => value.trim().length > 0, "A file path is required.");
export const outputFields = {
  output: filenameSchema.optional(),
  force: z.boolean().default(false),
  confirm: z.boolean().optional(),
};

export const outputOptions = {
  output: { type: "string" },
  force: { type: "boolean" },
  confirm: { type: "boolean" },
} as const;

export const timeSchema = z
  .union([z.number(), z.string()])
  .transform((value, ctx) => {
    let seconds: number;
    if (typeof value === "number") seconds = value;
    else if (/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) seconds = Number(value);
    else {
      const match = /^(\d+):([0-5]\d):([0-5]\d(?:\.\d+)?)$/.exec(value);
      seconds = match
        ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3])
        : NaN;
    }
    if (!Number.isFinite(seconds) || seconds < 0) {
      ctx.addIssue({
        code: "custom",
        message: "Use non-negative seconds or HH:MM:SS(.ms).",
      });
      return z.NEVER;
    }
    return seconds;
  });

export type EditToolResult =
  | ({ ok: true; output: string } & EditResult)
  | ConfirmationRequired
  | ToolFailure;

export function editText(result: EditToolResult): OutputLine[] {
  if (!result.ok) return [{ stream: "stderr", text: result.error }];
  return [
    { stream: "stdout", text: `Saved ${result.output}` },
    { stream: "stdout", text: `Mode: ${result.mode}. ${result.reason}` },
  ];
}
