import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { ProjectContext } from "../src/project/context.js";
import { ToolRegistry, ToolRegistryError } from "../src/tools/registry.js";

const root = resolve("test-project");
const context: ProjectContext = {
  root,
  metadataDirectory: join(root, ".agentcut"),
  projectFile: join(root, ".agentcut", "project.json"),
  manifest: { status: "missing" },
};

function createExampleTool() {
  const inputSchema = z.strictObject({ count: z.coerce.number().int() });
  const run = vi.fn(
    async (input: z.infer<typeof inputSchema>, project: ProjectContext) => ({
      ok: true as const,
      count: input.count,
      root: project.root,
    }),
  );
  return {
    name: "example",
    description: "An example tool",
    inputSchema,
    run,
  };
}

describe("ToolRegistry", () => {
  it("discovers a registered tool and runs it with validated input and context", async () => {
    const registry = new ToolRegistry();
    const tool = createExampleTool();
    registry.register(tool);

    expect(
      registry.list().map(({ name, description }) => ({ name, description })),
    ).toEqual([{ name: "example", description: "An example tool" }]);
    const registered = registry.get("example");
    expect(registered.inputSchema).toBe(tool.inputSchema);
    await expect(registered.run({ count: "3" }, context)).resolves.toEqual({
      ok: true,
      count: 3,
      root,
    });
    expect(tool.run).toHaveBeenCalledWith({ count: 3 }, context);
  });

  it("rejects invalid external input before running the tool", async () => {
    const registry = new ToolRegistry();
    const tool = createExampleTool();
    registry.register(tool);

    await expect(
      registry.get("example").run({ count: "oops" }, context),
    ).rejects.toBeInstanceOf(z.ZodError);
    expect(tool.run).not.toHaveBeenCalled();
  });

  it("reports duplicate registrations and unknown commands", () => {
    const registry = new ToolRegistry();
    registry.register(createExampleTool());

    expect(() => registry.register(createExampleTool())).toThrow(
      ToolRegistryError,
    );
    expect(() => registry.get("missing")).toThrow(
      "Unknown command: missing. Run kuleshov --help.",
    );
    expect(registry.list()).toHaveLength(1);
  });
});
