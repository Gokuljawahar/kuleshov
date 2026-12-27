import { copyFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ClipFinishing } from "../media/finishing.js";

export async function clipFilters(
  settings: ClipFinishing | undefined,
  directory: string,
  index: number,
): Promise<{ video: string[]; audio: string[] }> {
  const video: string[] = [];
  const grade = settings?.grade;
  if (grade)
    video.push(
      `eq=brightness=${grade.brightness ?? 0}:contrast=${grade.contrast ?? 1}:saturation=${grade.saturation ?? 1}:gamma=${grade.gamma ?? 1}`,
    );
  const title = settings?.title;
  if (title) {
    const file = `title-${index}.txt`;
    await writeFile(join(directory, file), title.text, { flag: "wx" });
    // Use native system fonts on builds without a Fontconfig database.
    const systemFont =
      process.platform === "win32"
        ? join(process.env.SystemRoot ?? "C:/Windows", "Fonts", "segoeui.ttf")
        : process.platform === "darwin"
          ? "/System/Library/Fonts/Supplemental/Arial.ttf"
          : undefined;
    let font = "";
    if (systemFont) {
      const name = "studio-title.ttf";
      await copyFile(systemFont, join(directory, name));
      font = `fontfile=${name}:`;
    }
    const y = title.position === "center" ? "(h-text_h)/2" : "h*0.82-text_h/2";
    video.push(
      `drawtext=${font}textfile=${file}:expansion=none:fontcolor=0x${(title.color ?? "#ffffff").slice(1)}:fontsize=h/18:x=(w-text_w)/2:y=${y}:box=1:boxcolor=black@0.55:fix_bounds=1`,
    );
  }
  return {
    video,
    audio:
      settings?.gainDb === undefined ? [] : [`volume=${settings.gainDb}dB`],
  };
}
