import { runFfmpeg } from "../ffmpeg/runner.js";

export interface Frame {
  timeUs: number;
  tags: Record<string, string>;
}

export function frames(output: string): Frame[] {
  const result: Frame[] = [];
  for (const line of output.split(/\r?\n/)) {
    if (!line) continue;
    const header = /^frame:\s*\d+\s+pts:\s*-?\d+\s+pts_time:\s*(\S+)/.exec(
      line,
    );
    if (header) {
      const timeUs = Math.round(Number(header[1]) * 1e6);
      if (!Number.isSafeInteger(timeUs))
        throw new Error("Invalid FFmpeg frame timestamp.");
      result.push({ timeUs, tags: {} });
    } else {
      const at = line.indexOf("=");
      const frame = result.at(-1);
      if (!frame || at < 1)
        throw new Error("Invalid FFmpeg metadata line: " + line);
      frame.tags[line.slice(0, at)] = line.slice(at + 1);
    }
  }
  return result;
}

export function measure(
  path: string,
  stream: "v" | "a",
  filter: string,
  section?: { startUs: number; endUs: number; signal?: AbortSignal },
): Promise<string> {
  return runFfmpeg(
    [
      "-nostdin",
      "-v",
      "error",
      ...(section
        ? [
            "-ss",
            String(section.startUs / 1e6),
            "-t",
            String((section.endUs - section.startUs) / 1e6),
          ]
        : []),
      "-i",
      path,
      "-map",
      "0:" + stream + ":0",
      "-" + stream + "f",
      filter,
      "-f",
      "null",
      "-",
    ],
    section ? { signal: section.signal } : undefined,
  );
}
