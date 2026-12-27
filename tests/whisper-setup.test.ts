import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createToolRegistry } from "../src/commands/register-tools.js";
import { loadProjectContext } from "../src/project/context.js";

vi.mock("../src/media/mlt-runtime.js", () => ({
  mltRuntimeSummary: async () => "MLT runtime fixture",
}));

it("shows platform instructions for a missing model and detects a project model on rerun", async () => {
  const root = await mkdtemp(join(tmpdir(), "setup-"));
  try {
    vi.stubEnv("KULESHOV_WHISPER_BIN", process.execPath);
    vi.stubEnv("KULESHOV_WHISPER_MODEL", join(root, "absent"));
    const setup = createToolRegistry().get("setup");
    const context = await loadProjectContext(root);
    const missing = await setup.runForCli({}, context, false);
    const text = missing.lines.map((l) => l.text).join("\n");
    for (const expected of [
      "Windows",
      "macOS",
      "Linux",
      "resolve/main/ggml-base.bin",
    ])
      expect(text).toContain(expected);
    vi.stubEnv("KULESHOV_WHISPER_MODEL", undefined);
    const model = join(context.metadataDirectory, "models", "ggml-base.en.bin");
    await mkdir(join(context.metadataDirectory, "models"), { recursive: true });
    await writeFile(model, "fixture");
    expect(await setup.run({}, context)).toMatchObject({
      whisper: { binary: process.execPath, model },
      instructions: [expect.stringContaining("Tamil")],
    });
    const multilingual = join(
      context.metadataDirectory,
      "models",
      "ggml-base.bin",
    );
    await writeFile(multilingual, "fixture");
    expect(await setup.run({}, context)).toEqual({
      ok: true,
      whisper: { binary: process.execPath, model: multilingual },
      mlt: "MLT runtime fixture",
      instructions: [],
    });
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
});
