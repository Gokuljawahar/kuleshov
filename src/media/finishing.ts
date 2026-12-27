import { z } from "zod";
import { colorOverrideSchema } from "./color.js";

// These controls describe editorial intent independently of the rendering backend.
export const finishingSchema = z.strictObject({
  inputColor: colorOverrideSchema.optional(),
  grade: z
    .strictObject({
      brightness: z.number().min(-1).max(1).optional(),
      contrast: z.number().min(0).max(3).optional(),
      saturation: z.number().min(0).max(3).optional(),
      gamma: z.number().min(0.1).max(5).optional(),
    })
    .optional(),
  title: z
    .strictObject({
      text: z
        .string()
        .trim()
        .min(1)
        .max(240)
        .refine(
          (value) => !value.includes("\0"),
          "Title contains a null character.",
        ),
      position: z.enum(["center", "lower-third"]),
      color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
    })
    .optional(),
  gainDb: z.number().min(-60).max(12).optional(),
});
export type ClipFinishing = z.infer<typeof finishingSchema>;
