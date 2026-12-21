#!/usr/bin/env node
import { parseArgs } from "node:util";
import { ZodError } from "zod";
import { runCommand } from "./cli/execute.js";
import { createToolRegistry } from "./commands/register-tools.js";
import type { CliOptions, ToolRegistry } from "./tools/registry.js";

function buildHelp(registry: ToolRegistry): string {
  const tools = registry.list();
  const width = Math.max(0, ...tools.map((tool) => tool.name.length));
  return [
    "Usage: agentcut <command> [--json]",
    "",
    "Commands:",
    ...tools.flatMap((tool) => [
      `  ${tool.name.padEnd(width)}  ${tool.description}`,
      ...(tool.cli ? [`    agentcut ${tool.name} ${tool.cli.usage}`] : []),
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
    const options: CliOptions = {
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
    const message =
      error instanceof ZodError
        ? error.issues
            .map(
              (issue) =>
                `${issue.path.map(String).join(".")}: ${issue.message}`,
            )
            .join("\n")
        : error instanceof Error
          ? error.message
          : String(error);
    if (json) console.log(JSON.stringify({ ok: false, error: message }));
    else console.error(message);
    return 1;
  }
}

process.exitCode = await main(process.argv.slice(2));
