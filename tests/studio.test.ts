import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { input, select, confirm } from "@inquirer/prompts";
import { createToolRegistry } from "../src/commands/register-tools.js";
import { editPassage } from "../src/tui/passage-editor.js";
import { planSequence } from "../src/project/edit-plan.js";
import { storyCoverage } from "../src/project/story-passages.js";
import { runStudio } from "../src/tui/studio.js";
import { editorArgs, runInteractive } from "../src/tui/agent.js";
import { runFfmpeg } from "../src/ffmpeg/runner.js";
import { loadProjectContext } from "../src/project/context.js";
import { openIndex } from "../src/project/database.js";
import { planState, readPlanVersion } from "../src/project/plan-versions.js";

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
  const reference = join(root, "Gate study.jpg");
  const withImage = editorArgs(root, cli, "Match this light", reference);
  expect(withImage[withImage.indexOf("--image") + 1]).toBe(reference);
  expect(args).not.toContain("--image");
});

it("previews an inactive nonlinear alternative and activates it only after approval", async () => {
  const root = await mkdtemp(join(tmpdir(), "studio alternatives "));
  try {
    await runFfmpeg([
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=160x90:r=24:d=2",
      "-c:v",
      "libx264",
      join(root, "take.mp4"),
    ]);
    const registry = createToolRegistry();
    const context = await loadProjectContext(root);
    expect(
      await registry.get("init").run({ privacy: "local" }, context),
    ).toMatchObject({ ok: true });
    expect(await registry.get("index").run({}, context)).toMatchObject({
      ok: true,
      failed: 0,
    });
    const first = { shot: 1, inUs: 0, outUs: 800_000 };
    const second = { shot: 1, inUs: 1_000_000, outUs: 1_800_000 };
    const save = (title: string, clips: (typeof first)[], draftOnly: boolean) =>
      registry
        .get("plan")
        .run({ title, beats: [{ label: "Story", clips }], draftOnly }, context);
    expect(await save("Chronological", [first, second], false)).toMatchObject({
      ok: true,
      version: 1,
    });
    expect(
      await save("Consequence first", [second, first], true),
    ).toMatchObject({ ok: true, version: 2, draftOnly: true });
    expect(await planState(context)).toMatchObject({
      current: 1,
      unrendered: true,
    });

    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.mocked(input).mockResolvedValueOnce(root);
    vi.mocked(select)
      .mockResolvedValueOnce("alternates")
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce("right")
      .mockResolvedValueOnce("use-right")
      .mockResolvedValueOnce("use-right")
      .mockResolvedValueOnce("quit");
    vi.mocked(confirm)
      .mockResolvedValueOnce(false)
      .mockImplementationOnce(() =>
        Object.assign(
          planState(context).then((state) => {
            expect(state).toMatchObject({ current: 1 });
            return true;
          }),
          { cancel: vi.fn() },
        ),
      );
    expect(await runStudio(registry)).toBe(0);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(runInteractive).toHaveBeenCalledWith(
      "ffplay",
      expect.arrayContaining([
        join(root, ".kuleshov", "previews", "plan-2.mp4"),
      ]),
      root,
    );
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining(
        "+ video 1 (V1) | timeline 00:00:00.000\u201300:00:00.800 | shot 1 source 00:00:01.000\u201300:00:01.800",
      ),
    );
    expect(await planState(context)).toMatchObject({
      current: 2,
      unrendered: false,
    });
    expect(await readPlanVersion(context, 1)).toMatchObject({
      title: "Chronological",
    });
    const active = await readPlanVersion(context, 2);
    const passage = planSequence(active).tracks[0]?.items[0];
    expect(passage?.kind).toBe("clip");
    vi.mocked(select)
      .mockResolvedValueOnce(passage)
      .mockResolvedValueOnce("protect")
      .mockResolvedValueOnce("payoff");
    vi.mocked(input).mockResolvedValueOnce("Escape");
    await editPassage(context, active);
    vi.mocked(select)
      .mockResolvedValueOnce(passage)
      .mockResolvedValueOnce("range");
    vi.mocked(input).mockResolvedValueOnce("1.2").mockResolvedValueOnce("1.8");
    vi.mocked(confirm).mockResolvedValueOnce(true);
    await editPassage(context, active);
    expect(await planState(context)).toMatchObject({ current: 2 });
    const edited = await readPlanVersion(context, 3);
    expect(edited.beats?.[0]?.clips[0]).toMatchObject({
      inUs: 1_200_000,
      outUs: 1_800_000,
    });
    const db = openIndex(join(context.metadataDirectory, "index.sqlite"));
    try {
      expect(storyCoverage(db, active)).toMatchObject([
        { beat: "Escape", role: "payoff", status: "covered" },
      ]);
      expect(storyCoverage(db, edited)).toMatchObject([
        { beat: "Escape", role: "payoff", status: "partial" },
      ]);
    } finally {
      db.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 30000);

it("opens a bounded Tamil speech moment from the studio without starting Codex", async () => {
  const root = await mkdtemp(join(tmpdir(), "studio moments "));
  const phrase = "\u0bb5\u0ba3\u0b95\u0bcd\u0b95\u0bae\u0bcd";
  try {
    const registry = createToolRegistry();
    const context = await loadProjectContext(root);
    expect(
      await registry.get("init").run({ privacy: "local" }, context),
    ).toMatchObject({ ok: true });
    const source = join(root, "stream.mp4");
    // Use indexed timing and intercept the player launch so this test can simulate an hour instantly.
    await writeFile(
      context.projectFile,
      JSON.stringify({
        name: "Stream",
        createdAt: new Date().toISOString(),
        privacy: "local",
        videos: [{ path: "stream.mp4", durationSeconds: 3600 }],
      }),
    );
    const db = openIndex(join(context.metadataDirectory, "index.sqlite"));
    try {
      db.exec(`INSERT INTO assets(path) VALUES('stream.mp4');
        INSERT INTO asset_versions(asset,fingerprint,size,mtime,duration) VALUES (1,'x',1,1,3600);
        INSERT INTO shots(asset_version,start_us,end_us,confidence,threshold,detector_version)
        VALUES (1,0,3600000000,1,1,'fixture');`);
      db.prepare(
        "INSERT INTO transcripts(asset_version,start_us,end_us,text,language,model) VALUES (1,2100000000,2102000000,?,'ta','ggml-base.bin')",
      ).run(phrase);
    } finally {
      db.close();
    }

    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.mocked(input).mockResolvedValueOnce(root).mockResolvedValueOnce(phrase);
    vi.mocked(select)
      .mockResolvedValueOnce("moments")
      .mockResolvedValueOnce("words")
      .mockResolvedValueOnce("stream.mp4")
      .mockResolvedValueOnce({ startUs: 1_800_000_000, endUs: 3_600_000_000 })
      .mockResolvedValueOnce({
        file: "stream.mp4",
        startUs: 2_100_000_000,
        endUs: 2_102_000_000,
      })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce("quit");
    expect(await runStudio(registry)).toBe(0);
    expect(select).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "Preview a moment",
        choices: expect.arrayContaining([
          expect.objectContaining({
            name: expect.stringContaining("00:35:00.000"),
            description: phrase,
          }),
        ]),
      }),
    );
    expect(runInteractive).toHaveBeenCalledExactlyOnceWith(
      "ffplay",
      ["-autoexit", "-loglevel", "error", "-ss", "2100", "-t", "2", source],
      root,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 30000);
