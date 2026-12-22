import type { ProjectContext } from "../project/context.js";
import type { ConfirmationRequired, Tool, ToolResult } from "./tool.js";

export interface OutputLine {
  stream: "stdout" | "stderr";
  text: string;
}

export type CliOptions = Record<string, { type: "string" | "boolean" }>;

interface CliArguments {
  usage: string;
  options: CliOptions;
  input(positionals: string[], values: Record<string, unknown>): unknown;
}

interface CliPresentation<Result extends ToolResult> {
  text(result: Result): OutputLine[];
  json?(result: Result): unknown;
  cli?: CliArguments;
}

export interface CliExecution {
  exitCode: 0 | 1;
  lines: OutputLine[];
}

function confirmationText(result: ConfirmationRequired): OutputLine[] {
  const { estimate } = result;
  return [
    result.error,
    `Destination: ${estimate.destination}`,
    `Source minutes: ${estimate.sourceMinutes ?? "unknown"}`,
    `Wall time (seconds): ${estimate.wallTimeSeconds ?? "unknown"}`,
    `Temporary space (bytes): ${estimate.temporaryBytes ?? "unknown"}`,
    `Output size (bytes): ${estimate.outputBytes ?? "unknown"}`,
    `Fees: ${estimate.fees ?? "unknown"}`,
  ].map((text) => ({ stream: "stderr", text }));
}

export interface RegisteredTool extends Tool<unknown, ToolResult> {
  readonly cli?: CliArguments;
  parseCliInput(
    positionals: string[],
    values: Record<string, unknown>,
  ): unknown;
  runForCli(
    input: unknown,
    context: ProjectContext,
    json: boolean,
  ): Promise<CliExecution>;
}

export class ToolRegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolRegistryError";
  }
}

// Registry pattern: discover and invoke tools without command-specific dispatch branches.
export class ToolRegistry {
  private readonly tools = new Map<string, RegisteredTool>();

  register<Input, Result extends ToolResult>(
    tool: Tool<Input, Result>,
    presentation?: CliPresentation<Result>,
  ): void {
    if (this.tools.has(tool.name)) {
      throw new ToolRegistryError(`Tool already registered: ${tool.name}.`);
    }
    const run = async (
      input: unknown,
      context: ProjectContext,
    ): Promise<Result> => tool.run(tool.inputSchema.parse(input), context);

    this.tools.set(tool.name, {
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
      cli: presentation?.cli,
      parseCliInput(positionals, values) {
        for (const option of Object.keys(values)) {
          if (!presentation?.cli || !(option in presentation.cli.options)) {
            throw new ToolRegistryError(
              `Unknown option --${option} for ${tool.name}.`,
            );
          }
        }
        if (presentation?.cli)
          return presentation.cli.input(positionals, values);
        if (positionals.length)
          throw new ToolRegistryError("Expected a single command.");
        return {};
      },
      run,
      async runForCli(input, context, json) {
        const result = await run(input, context);
        if (result.status === "confirmation_required") {
          return {
            exitCode: 1,
            lines: json
              ? [{ stream: "stdout", text: JSON.stringify(result) }]
              : confirmationText(result),
          };
        }
        return {
          exitCode: result.ok ? 0 : 1,
          lines:
            json || !presentation
              ? [
                  {
                    stream: "stdout",
                    text: JSON.stringify(
                      presentation?.json ? presentation.json(result) : result,
                    ),
                  },
                ]
              : presentation.text(result),
        };
      },
    });
  }

  get(name: string): RegisteredTool {
    const tool = this.tools.get(name);
    if (!tool) {
      throw new ToolRegistryError(
        `Unknown command: ${name}. Run kuleshov --help.`,
      );
    }
    return tool;
  }

  list(): RegisteredTool[] {
    return [...this.tools.values()];
  }
}
