#!/usr/bin/env node
import { parseArgs } from "node:util";
import { toolErrorMessage } from "./tools/error-message.js";
import { runCommand } from "./cli/execute.js";
import { createToolRegistry } from "./commands/register-tools.js";
import type { CliOptions, ToolRegistry } from "./tools/registry.js";

function buildHelp(registry: ToolRegistry): string {
  const tools = registry.list();
  const width = Math.max(0, ...tools.map((tool) => tool.name.length));
  return [
    "Run kuleshov to open the interactive editing studio.",
    "Usage: kuleshov <command> [--json]",
    "",
    "Commands:",
    "  mcp     Start the local MCP server over stdio",
    ...tools.flatMap((tool) => [
      `  ${tool.name.padEnd(width)}  ${tool.description}`,
      ...(tool.cli ? [`    kuleshov ${tool.name} ${tool.cli.usage}`] : []),
    ]),
    "",
    "Options:",
    "  --json  Print machine-readable JSON",
    "  --help  Show help",
  ].join("\n");
}

async function main(args: string[]): Promise<number> {
  let json = args.includes("--json");
  try {
    const registry = createToolRegistry();
    if (args.length===0 && process.stdin.isTTY && process.stdout.isTTY) {
      const { runStudio } = await import("./tui/studio.js");
      return runStudio(registry);
    }
    const options: CliOptions = {
      project: { type: "string" },
      json: { type: "boolean" },
      help: { type: "boolean" },
    };
    for (const tool of registry.list())
      Object.assign(options, tool.cli?.options);
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options,
    });
    json = values.json === true;
    const [command, ...inputs] = positionals;
    if (values.help || command === undefined) {
      const help = buildHelp(registry);
      console.log(json ? JSON.stringify({ ok: true, help }) : help);
      return 0;
    }
    if (command === "mcp") {
      if (inputs.length || Object.keys(values).some(key => key !== "project") || values.project === "")
        throw new Error("Usage: kuleshov mcp [--project <folder>]");
      const { startStdioServer } = await import("./mcp.js");
      await startStdioServer(registry, typeof values.project === "string" ? values.project : process.cwd());
      return 0;
    }
    const tool = registry.get(command);
    const toolValues = Object.fromEntries(
      Object.entries(values).filter(
        ([key]) => key !== "json" && key !== "help",
      ),
    );
    const input = tool.parseCliInput(inputs, toolValues);
    const result = await runCommand(
      tool,
      process.cwd(),
      json,
      (text) => process.stderr.write(text),
      input,
    );
    for (const line of result.lines) {
      if (line.stream === "stdout") console.log(line.text);
      else console.error(line.text);
    }
    return result.exitCode;
  } catch (error) {
    const message = toolErrorMessage(error);
    if (json) console.log(JSON.stringify({ ok: false, error: message }));
    else console.error(message);
    return 1;
  }
}

process.exitCode = await main(process.argv.slice(2));
