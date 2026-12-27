import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { runCommand } from "../src/cli/execute.js";
import { createToolRegistry } from "../src/commands/register-tools.js";
import { createMcpServer } from "../src/mcp.js";
import { openIndex } from "../src/project/database.js";

const engine = {
  checkAvailability: vi.fn(async () => ({
    ok: true as const,
    components: { ffmpeg: { available: true as const, version: "fixture" } },
  })),
  probeVideo: vi.fn(),
  trim: vi.fn(),
  final: vi.fn(),
  preview: vi.fn(),
  concat: vi.fn(),
};
const registry = createToolRegistry(engine);
let directory: string;
let client: Client;
let server: ReturnType<typeof createMcpServer>;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "kuleshov-mcp-"));
  server = createMcpServer(registry, directory);
  client = new Client({ name: "test", version: "1" });
  const [caller, host] = InMemoryTransport.createLinkedPair();
  await server.connect(host);
  await client.connect(caller);
});

afterEach(async () => {
  await client.close();
  await server.close();
  await rm(directory, { recursive: true, force: true });
});

it("uses the project folder selected on the stdio command line", async () => {
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [
      "--import",
      import.meta.resolve("tsx"),
      cli,
      "mcp",
      "--project",
      directory,
    ],
  });
  const caller = new Client({ name: "stdio-test", version: "1" });
  try {
    await caller.connect(transport);
    const result = await caller.callTool({ name: "init", arguments: {} });
    expect(result.structuredContent).toMatchObject({
      projectFile: join(directory, ".kuleshov", "project.json"),
    });
  } finally {
    await caller.close();
  }
}, 30000);

it("lists registered tools and advertises boolean overwrite flags", async () => {
  const { tools } = await client.listTools();
  expect(tools.map((tool) => tool.name)).toEqual(
    registry.list().map((tool) => tool.name),
  );
  expect(tools).toHaveLength(14);
  for (const tool of tools) {
    const registered = registry.get(tool.name);
    expect(tool.inputSchema).toEqual(
      z.toJSONSchema(registered.inputSchema, { io: "input" }),
    );
  }
  for (const tool of tools.filter(({ name }) =>
    ["trim", "concat"].includes(name),
  )) {
    expect(tool.inputSchema.properties).toMatchObject({
      confirm: { type: "boolean" },
      force: { type: "boolean" },
    });
  }
});

it("returns the same doctor result through CLI JSON and MCP", async () => {
  const tool = registry.get("doctor");
  const cli = await runCommand(
    tool,
    directory,
    true,
    vi.fn(),
    tool.parseCliInput([], {}),
  );
  const mcp = await client.callTool({ name: "doctor", arguments: {} });
  expect(mcp.structuredContent).toEqual(JSON.parse(cli.lines[0]!.text));
  expect(mcp.structuredContent).toMatchObject({
    ok: true,
    ffmpeg: { version: "fixture" },
  });
  expect(mcp.isError).toBe(false);
});

it("reports indexing stages to an MCP client that requests progress", async () => {
  await client.callTool({ name: "init", arguments: {} });
  const db = openIndex(join(directory, ".kuleshov", "index.sqlite"));
  try {
    db.exec(`INSERT INTO assets(path) VALUES ('take.mp4');
      INSERT INTO asset_versions(asset,fingerprint,size,mtime) VALUES (1,'a',1,1);
      INSERT INTO jobs(asset_version,stage,status,attempts) VALUES (1,'probe','queued',0);
      DELETE FROM jobs WHERE stage!='probe'`);
  } finally {
    db.close();
  }
  const onprogress = vi.fn();
  const result = await client.callTool(
    { name: "index", arguments: {} },
    undefined,
    { onprogress },
  );
  expect(result.isError).toBe(false);
  expect(onprogress.mock.calls).toEqual([
    [{ progress: 0, total: 100, message: "Reading media metadata" }],
    [{ progress: 100, total: 100, message: "Indexing finished" }],
  ]);
});

it("requires local consent for the named MCP recipient before sharing indexed excerpts", async () => {
  const init = registry.get("init");
  const retrieve = (name: string) =>
    client.callTool({ name, arguments: name === "search" ? {} : { shot: 1 } });
  await runCommand(init, directory, true, vi.fn(), { privacy: "local" });
  for (const name of ["search", "describe", "keyframes"])
    expect((await retrieve(name)).structuredContent).toMatchObject({
      ok: false,
      error: expect.stringContaining("locally"),
    });
  expect(
    (
      await client.callTool({
        name: "init",
        arguments: { privacy: "agent", recipient: "test" },
      })
    ).isError,
  ).toBe(true);
  await runCommand(init, directory, true, vi.fn(), {
    privacy: "agent",
    recipient: "different",
  });
  expect((await retrieve("search")).isError).toBe(true);
  await runCommand(init, directory, true, vi.fn(), {
    privacy: "agent",
    recipient: "test",
  });
  expect((await retrieve("search")).structuredContent).toMatchObject({
    ok: true,
    shots: [],
  });
});

it("checks MCP consent for sampled keyframes before returning results", async () => {
  const init = registry.get("init");
  await runCommand(init, directory, true, vi.fn(), {
    privacy: "agent",
    recipient: "test",
  });
  const sample = () =>
    client.callTool({
      name: "keyframes",
      arguments: { file: "fixture.mp4", startUs: 0, endUs: 1, count: 1 },
    });
  expect((await sample()).structuredContent).toMatchObject({
    ok: false,
    error: expect.stringContaining("Unknown indexed source"),
  });
  await runCommand(init, directory, true, vi.fn(), { privacy: "local" });
  expect((await sample()).structuredContent).toMatchObject({
    ok: false,
    error: expect.stringContaining("locally"),
  });
  await runCommand(init, directory, true, vi.fn(), {
    privacy: "agent",
    recipient: "different",
  });
  expect((await sample()).isError).toBe(true);
});

it("validates trim inputs and returns an estimate before a forced overwrite", async () => {
  await writeFile(join(directory, "source.mp4"), "source");
  await writeFile(join(directory, "cut.mp4"), "previous");
  const args = {
    input: "source.mp4",
    output: "cut.mp4",
    start: "0",
    end: "1",
    force: true,
  };
  const trim = (confirm: unknown) =>
    client.callTool({ name: "trim", arguments: { ...args, confirm } });
  expect((await trim("true")).structuredContent).toMatchObject({
    ok: false,
    error: expect.stringContaining("confirm"),
  });
  expect((await trim(false)).structuredContent).toMatchObject({
    status: "confirmation_required",
    error: expect.stringContaining("confirm: true and force: true"),
    estimate: { destination: join(directory, "cut.mp4") },
  });
  expect(engine.trim).not.toHaveBeenCalled();
  expect(await readFile(join(directory, "cut.mp4"), "utf8")).toBe("previous");
});
