import { loadProjectContext } from "../project/context.js";
import type { CliExecution, RegisteredTool } from "../tools/registry.js";
import { createProgressReporter } from "./progress.js";

export async function runCommand(
  tool: RegisteredTool,
  directory: string,
  json: boolean,
  writeProgress: (text: string) => void,
  input: unknown = {},
): Promise<CliExecution> {
  const controller = new AbortController();
  const cancel = (): void => controller.abort();
  const progress = createProgressReporter(
    json,
    writeProgress,
    tool.name === "index"
      ? "Index"
      : tool.name === "render"
        ? "Render"
        : "FFmpeg",
  );
  process.on("SIGINT", cancel);
  try {
    const context = await loadProjectContext(
      directory,
      {
        signal: controller.signal,
        onProgress: json ? undefined : progress.onProgress,
      },
      tool.name === "index" &&
        typeof input === "object" &&
        input !== null &&
        "status" in input &&
        input.status === true,
    );
    return await tool.runForCli(input, context, json);
  } finally {
    process.off("SIGINT", cancel);
    progress.finish();
  }
}
