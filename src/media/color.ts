import { z } from "zod";

export const sourceColorTags = z.object({
  color_primaries: z.string().optional(),
  color_transfer: z.string().optional(),
  color_space: z.string().optional(),
  color_range: z.string().optional(),
});
export type SourceColor = z.infer<typeof sourceColorTags>;

export const colorOverrideSchema = z.strictObject({
  primaries: z.enum(["bt709", "bt470bg", "smpte170m"]).optional(),
  transfer: z
    .enum(["bt709", "smpte170m", "gamma22", "gamma28", "iec61966-2-1"])
    .optional(),
  matrix: z.enum(["bt709", "bt470bg", "smpte170m"]).optional(),
  range: z.enum(["tv", "pc"]).optional(),
});
