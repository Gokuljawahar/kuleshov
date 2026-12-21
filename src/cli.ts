#!/usr/bin/env node
import { parseArgs } from "node:util";
import { createToolRegistry } from "./commands/register-tools.js";
import { loadProjectContext } from "./project/context.js";
import type { ToolRegistry } from "./tools/registry.js";

function buildHelp(registry: ToolRegistry): string {
  const tools = registry.list();
  const width = Math.max(0, ...tools.map((tool) => tool.name.length));
  return [
    "Usage: agentcut <command> [--json]",
    "",
    "Commands:",
    ...tools.map((tool) => `  ${tool.name.padEnd(width)}  ${tool.description}`),
    "",
    "Options:",
    "  --json  Print machine-readable JSON",
    "  --help  Show help",
  ].join("\n");
}

async function main(args: string[]): Promise<number> {
  const json = args.includes("--json");
  try {
    const registry = createToolRegistry();
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { json: { type: "boolean" }, help: { type: "boolean" } },
    });
    const [command] = positionals;
    if (values.help || command === undefined) {
      const help = buildHelp(registry);
      console.log(json ? JSON.stringify({ ok: true, help }) : help);
      return 0;
    }
    if (positionals.length > 1) throw new Error("Expected a single command.");

    const tool = registry.get(command);
    const context = await loadProjectContext(process.cwd());
    const result = await tool.runForCli({}, context, json);
    for (const line of result.lines) {
      if (line.stream === "stdout") console.log(line.text);
      else console.error(line.text);
    }
    return result.exitCode;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (json) console.log(JSON.stringify({ ok: false, error: message }));
    else console.error(message);
    return 1;
  }
}

process.exitCode = await main(process.argv.slice(2));
