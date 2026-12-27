import { colorOverrideSchema, type SourceColor } from "../media/color.js";
import type { ClipFinishing } from "../media/finishing.js";
import { MediaEditError } from "../media/editing.js";

export const rec709Output = [
  "-color_primaries",
  "bt709",
  "-color_trc",
  "bt709",
  "-colorspace",
  "bt709",
  "-color_range",
  "tv",
];

export function rec709Filter(
  tags: SourceColor,
  override?: ClipFinishing["inputColor"],
): string[] {
  const fallback = (value: string | undefined, standard: string): string =>
    !value || value === "unknown" || value === "unspecified" ? standard : value;
  const input = colorOverrideSchema.safeParse({
    primaries: override?.primaries ?? fallback(tags.color_primaries, "bt709"),
    transfer: override?.transfer ?? fallback(tags.color_transfer, "bt709"),
    matrix: override?.matrix ?? fallback(tags.color_space, "bt709"),
    range: override?.range ?? fallback(tags.color_range, "tv"),
  });
  if (!input.success)
    throw new MediaEditError(
      "Unsupported input color tags. Override incorrect tags or convert the source to Rec.709 SDR before editing.",
    );
  const { primaries, transfer, matrix, range } = input.data;
  if (
    primaries === "bt709" &&
    transfer === "bt709" &&
    matrix === "bt709" &&
    range === "tv"
  )
    return [];
  return [
    `colorspace=all=bt709:range=tv:format=yuv420p:iprimaries=${primaries}:itrc=${transfer}:ispace=${matrix}:irange=${range}`,
  ];
}
