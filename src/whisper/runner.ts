import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile } from "node:fs/promises";

const execute = promisify(execFile);
export async function recognize(
  binary: string,
  model: string,
  wav: string,
  signal?: AbortSignal,
): Promise<unknown> {
  await execute(
    binary,
    ["-m", model, "-f", wav, "-l", "auto", "-ojf", "-of", wav, "-np"],
    { windowsHide: true, maxBuffer: 8 * 1024 * 1024, signal },
  );
  return JSON.parse(await readFile(wav + ".json", "utf8"));
}
