import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { runCommand } from "../src/cli/execute.js";
import { ToolRegistry } from "../src/tools/registry.js";
import type { ProjectContext } from "../src/project/context.js";

describe("CLI execution", () => {
  let directory: string;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "kuleshov-cli-unit-"));
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it.each([false, true])(
    "passes validated input and context, and respects JSON=%s",
    async (json) => {
      const registry = new ToolRegistry();
      const inputSchema = z.strictObject({ count: z.coerce.number().int() });
      const run = vi.fn(
        async (input: z.infer<typeof inputSchema>, context: ProjectContext) => {
          expect(context.root).toBe(directory);
          expect(context.execution?.signal).toBeInstanceOf(AbortSignal);
          expect(context.execution?.signal?.aborted).toBe(false);
          context.execution?.onProgress?.({ timeSeconds: 1, percent: 50 });
          return { ok: true as const, count: input.count };
        },
      );
      registry.register(
        { name: "test", description: "test", inputSchema, run },
        {
          text: (result) => [
            { stream: "stdout", text: `Count: ${result.count}` },
          ],
          cli: {
            usage: "<count>",
            options: {},
            input: (positionals) => ({ count: positionals[0] }),
          },
        },
      );
      const listeners = process.listenerCount("SIGINT");
      const write = vi.fn();
      const tool = registry.get("test");
      const input = tool.parseCliInput(["3"], {});
      const result = await runCommand(tool, directory, json, write, input);
      expect(run).toHaveBeenCalledWith(
        { count: 3 },
        expect.objectContaining({ root: directory }),
      );
      expect(result).toEqual({
        exitCode: 0,
        lines: [
          {
            stream: "stdout",
            text: json ? '{"ok":true,"count":3}' : "Count: 3",
          },
        ],
      });
      expect(write.mock.calls).toEqual(
        json ? [] : [["\rFFmpeg:  50.0%"], ["\n"]],
      );
      expect(process.listenerCount("SIGINT")).toBe(listeners);
    },
  );

  it("finishes the progress line and removes the interrupt listener if a tool throws", async () => {
    const registry = new ToolRegistry();
    registry.register({
      name: "fail",
      description: "test",
      inputSchema: z.strictObject({}),
      async run(_input, context) {
        context.execution?.onProgress?.({ timeSeconds: 1, percent: 50 });
        throw new Error("test failure");
      },
    });
    const listeners = process.listenerCount("SIGINT");
    const write = vi.fn();
    await expect(
      runCommand(registry.get("fail"), directory, false, write),
    ).rejects.toThrow("test failure");
    expect(write.mock.calls.at(-1)).toEqual(["\n"]);
    expect(process.listenerCount("SIGINT")).toBe(listeners);
  });
});
