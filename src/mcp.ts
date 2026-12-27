import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ToolSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { loadProjectContext } from "./project/context.js";
import { toolErrorMessage } from "./tools/error-message.js";
import type { ToolRegistry } from "./tools/registry.js";

export function createMcpServer(
  registry: ToolRegistry,
  directory: string,
): Server {
  const server = new Server(
    { name: "kuleshov", version: "0.1.0" },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: registry.list().map(({ name, description, inputSchema }) =>
      ToolSchema.parse({
        name,
        description,
        inputSchema: z.toJSONSchema(inputSchema, { io: "input" }),
      }),
    ),
  }));
  server.setRequestHandler(
    CallToolRequestSchema,
    async ({ params }, { signal, sendNotification }) => {
      try {
        const tool = registry.get(params.name);
        const progressToken = params._meta?.progressToken;
        let lastProgress: number | undefined;
        let lastMessage: string | undefined;
        const context = await loadProjectContext(
          directory,
          {
            signal,
            onProgress:
              progressToken === undefined
                ? undefined
                : ({ percent, stage, stagePercent }) => {
                    const progress = Math.max(
                      lastProgress ?? 0,
                      Math.floor(percent),
                    );
                    const message =
                      stagePercent === undefined
                        ? stage
                        : `${stage} ${Math.floor(stagePercent)}%`;
                    if (
                      signal.aborted ||
                      (progress === lastProgress && message === lastMessage)
                    )
                      return;
                    lastProgress = progress;
                    lastMessage = message;
                    void sendNotification({
                      method: "notifications/progress",
                      params: { progressToken, progress, total: 100, message },
                    }).catch((error: unknown) =>
                      server.onerror?.(
                        error instanceof Error
                          ? error
                          : new Error(String(error)),
                      ),
                    );
                  },
          },
          tool.name === "index" && params.arguments?.status === true,
        );
        const recipient = server.getClientVersion()?.name;
        const project =
          context.manifest.status === "loaded"
            ? context.manifest.project
            : undefined;
        const mayReadExcerpts =
          project?.privacy === "agent" && project.recipient === recipient;
        const grantsAccess =
          tool.name === "init" && params.arguments?.privacy === "agent";
        if (
          (tool.sharesExcerpts && !mayReadExcerpts) ||
          (grantsAccess &&
            (!mayReadExcerpts || params.arguments?.recipient !== recipient))
        ) {
          throw new Error(
            `To share excerpts with this MCP client, run kuleshov init --privacy agent --recipient ${JSON.stringify(recipient ?? "<client name>")} locally.`,
          );
        }
        const { ok, value: result } = await tool.runForJson(
          params.arguments ?? {},
          context,
        );
        const value =
          result.status === "confirmation_required" &&
          typeof result.error === "string"
            ? {
                ...result,
                error: result.error
                  .replaceAll("--confirm", "confirm: true")
                  .replaceAll("--force", "force: true"),
              }
            : result;
        return {
          content: [{ type: "text", text: JSON.stringify(value) }],
          structuredContent: value,
          isError: !ok,
        };
      } catch (error) {
        const value = { ok: false, error: toolErrorMessage(error) };
        return {
          content: [{ type: "text", text: JSON.stringify(value) }],
          structuredContent: value,
          isError: true,
        };
      }
    },
  );
  return server;
}

export async function startStdioServer(
  registry: ToolRegistry,
  directory: string,
): Promise<void> {
  await createMcpServer(registry, directory).connect(
    new StdioServerTransport(),
  );
}
