import { z } from "zod";

// Each entry is an FFmpeg video filter chain. An empty chain preserves the source grade.
export const looks = {
  natural: "",
  warm: "colorbalance=rs=0.04:gs=0.01:bs=-0.03,curves=master='0/0.015 0.5/0.52 1/1'",
  cool: "colorbalance=rs=-0.03:bs=0.045,eq=saturation=0.92",
  noir: "eq=saturation=0:contrast=1.18",
  dream:
    "split[clean][soft];[soft]gblur=sigma=9[glow];[clean][glow]blend=all_mode=screen:all_opacity=0.24",
} as const;
export type Look = keyof typeof looks;
export const lookSchema = z.enum(Object.keys(looks) as [Look, ...Look[]]);
