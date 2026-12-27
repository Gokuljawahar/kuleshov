import type { RenderSegment } from "../media/editing.js";
import { xmlAttribute } from "./interchange.js";

export function mltDocument(segments: RenderSegment[]): string {
  const producers = new Map<string, string>();
  let elapsedUs = 0;
  let boundary = 0;
  const playlist: string[] = [];
  const frame = (us: number): number => Math.round((us * 24) / 1_000_000);
  for (const segment of segments) {
    elapsedUs +=
      "gapUs" in segment ? segment.gapUs : segment.outUs - segment.inUs;
    const next = frame(elapsedUs);
    const length = next - boundary;
    boundary = next;
    if (length === 0) continue;
    if ("gapUs" in segment) {
      playlist.push(`    <entry producer="gap" in="0" out="${length - 1}"/>`);
      continue;
    }
    let producer = producers.get(segment.path);
    if (!producer) {
      producer = `source${producers.size + 1}`;
      producers.set(segment.path, producer);
    }
    const start = frame(segment.inUs);
    playlist.push(
      `    <entry producer="${producer}" in="${start}" out="${start + length - 1}"/>`,
    );
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<mlt producer="timeline">',
    '  <profile description="Kuleshov 1080p24" width="1920" height="1080" frame_rate_num="24" frame_rate_den="1" progressive="1" sample_aspect_num="1" sample_aspect_den="1" display_aspect_num="16" display_aspect_den="9" colorspace="709"/>',
    ...(segments.some((segment) => "gapUs" in segment)
      ? [
          '  <producer id="gap"><property name="mlt_service">color</property><property name="resource">#000000</property></producer>',
        ]
      : []),
    ...Array.from(
      producers,
      ([path, id]) =>
        `  <producer id="${id}"><property name="resource">${xmlAttribute(path.replaceAll("\\", "/"))}</property></producer>`,
    ),
    '  <playlist id="timeline">',
    ...playlist,
    "  </playlist>",
    "</mlt>",
    "",
  ].join("\n");
}
