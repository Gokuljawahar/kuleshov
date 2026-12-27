import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execute = promisify(execFile);

export async function mltRuntimeSummary(signal?: AbortSignal): Promise<string> {
  try {
    const options = { timeout: 5000, windowsHide: true, signal };
    const version = await execute("melt", ["-version"], options);
    const match = /\bmelt\s+([\d.]+)/i.exec(version.stdout + version.stderr);
    if (match) {
      const consumers = await execute("melt", ["-query", "consumers"], options);
      if (/^\s*-\s+avformat\s*$/m.test(consumers.stdout + consumers.stderr))
        return `MLT ${match[1]} available on PATH with avformat. MLT export supports straight cuts and explicit gaps.`;
    }
  } catch {
    signal?.throwIfAborted();
  }
  return "MLT rendering requires melt with the avformat consumer. MLT XML export is available.";
}
