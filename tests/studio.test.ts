import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { input, select, confirm } from "@inquirer/prompts";
import { createToolRegistry } from "../src/commands/register-tools.js";
import { runStudio } from "../src/tui/studio.js";
import { editorArgs, runInteractive } from "../src/tui/agent.js";
import { runFfmpeg } from "../src/ffmpeg/runner.js";

vi.mock("@inquirer/prompts", () => ({
  input: vi.fn(),
  select: vi.fn(),
  confirm: vi.fn(),
}));
vi.mock("../src/tui/agent.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/tui/agent.js")>()),
  findCodex: () => ({ command: "codex", prefix: [] }),
  runInteractive: vi.fn(),
}));
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
it("opens a real footage project, waits for consent and starts an edit conversation after indexing", async () => {
  const root = await mkdtemp(join(tmpdir(), "studio footage "));
  try {
    await runFfmpeg([
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=160x90:r=24:d=1",
      "-c:v",
      "libx264",
      join(root, "train.mp4"),
    ]);
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.mocked(input)
      .mockResolvedValueOnce(root)
      .mockResolvedValueOnce("Hold the train shot");
    vi.mocked(select)
      .mockResolvedValueOnce("edit")
      .mockResolvedValueOnce("edit")
      .mockResolvedValueOnce("quit");
    vi.mocked(confirm).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    expect(await runStudio(createToolRegistry())).toBe(0);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(runInteractive).toHaveBeenCalledTimes(1);
    expect(runInteractive).toHaveBeenCalledWith(
      "codex",
      expect.arrayContaining([
        root,
        expect.stringContaining("Hold the train shot"),
      ]),
      root,
    );
    expect(
      JSON.parse(
        await readFile(join(root, ".kuleshov", "project.json"), "utf8"),
      ),
    ).toMatchObject({
      privacy: "agent",
      recipient: "codex-mcp-client",
      videos: [{ path: "train.mp4" }],
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 30000);
it("passes a project path and creative brief as data, including spaces and quotes", () => {
  const root = "C:\\A & B",
    cli = "C:\\studio\\cli.js";
  const args = editorArgs(root, cli, 'A "quiet" cut & fade');
  expect(args).toContain(
    "mcp_servers.kuleshov.args=" +
      JSON.stringify([cli, "mcp", "--project", root]),
  );
  expect(args.at(-1)).toContain('A "quiet" cut & fade');
  const reference=join(root,"Gate study.jpg");
  const withImage=editorArgs(root,cli,"Match this light",reference);
  expect(withImage[withImage.indexOf("--image")+1]).toBe(reference);
  expect(args).not.toContain("--image");
});
