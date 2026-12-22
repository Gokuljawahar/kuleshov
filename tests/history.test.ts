import {
  access,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { loadProjectContext } from "../src/project/context.js";
import { resolveSource, stageEdit } from "../src/project/edit-files.js";

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, open: vi.fn(actual.open) };
});

it("rolls back a partial history append and restores the prior forced output", async () => {
  const directory = await mkdtemp(join(tmpdir(), "kuleshov-history-"));
  const openMock = vi.mocked(open);
  try {
    const underlying =
      await vi.importActual<typeof import("node:fs/promises")>(
        "node:fs/promises",
      );
    const sourcePath = join(directory, "input.mp4");
    const output = join(directory, "existing.mp4");
    const metadataDirectory = join(directory, ".kuleshov");
    const historyFile = join(metadataDirectory, "history.jsonl");
    const prior =
      '{"tool":"trim","input":{"path":"previous"},"output":"previous.mp4","timestamp":"2026-01-01T00:00:00.000Z"}\n';
    await writeFile(sourcePath, "original footage");
    await writeFile(output, "previous output");
    await mkdir(metadataDirectory);
    await writeFile(historyFile, prior);

    openMock.mockImplementation(async (path, flags, mode) => {
      const handle = await underlying.open(path, flags, mode);
      if (path === historyFile) {
        const write = handle.write.bind(handle);
        vi.spyOn(handle, "write").mockImplementationOnce(async () => {
          const partial = Buffer.from('{"partial":');
          await write(partial, 0, partial.length, Buffer.byteLength(prior));
          throw new Error("simulated history write failure");
        });
      }
      return handle;
    });
    const context = await loadProjectContext(directory);
    const source = await resolveSource(context, "input.mp4");
    await expect(
      stageEdit(
        context,
        [source],
        output,
        { force: true, confirm: true },
        { tool: "trim", input: { path: sourcePath, start: 0, end: 1 } },
        async (staged) => {
          await writeFile(staged, "new output");
          return { mode: "copy", reason: "test" };
        },
      ),
    ).rejects.toThrow("Could not record edit history");
    expect(await readFile(output, "utf8")).toBe("previous output");
    expect(await readFile(sourcePath, "utf8")).toBe("original footage");
    expect(await readFile(historyFile, "utf8")).toBe(prior);
    await expect(
      access(join(metadataDirectory, "history.lock")),
    ).rejects.toThrow();
    expect(
      (await readdir(directory)).filter((name) =>
        name.startsWith(".kuleshov-"),
      ),
    ).toEqual([]);
  } finally {
    openMock.mockReset();
    await rm(directory, { recursive: true, force: true });
  }
});
