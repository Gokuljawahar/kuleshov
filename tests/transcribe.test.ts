import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { createToolRegistry } from "../src/commands/register-tools.js";
import { loadProjectContext } from "../src/project/context.js";
import { openIndex } from "../src/project/database.js";
import { runJobs, stageCounts } from "../src/project/jobs.js";
import { recognize } from "../src/whisper/runner.js";
import { appendChunk, parseSegments } from "../src/whisper/segments.js";
import { runFfmpeg } from "../src/ffmpeg/runner.js";
vi.mock("../src/whisper/runner.js", () => ({ recognize: vi.fn() }));
vi.mock("../src/ffmpeg/runner.js", () => ({ runFfmpeg: vi.fn() }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

// Segment and token excerpt from the recorded jfk.wav CLI output in
// https://github.com/ggml-org/whisper.cpp/discussions/3698
const recording = {
  result: { language: "en" },
  transcription: [
    {
      timestamps: { from: "00:00:00,000", to: "00:00:11,000" },
      offsets: { from: 0, to: 11000 },
      text: " And so my fellow Americans, ask not what your country can do for you, ask what you can do for your country.",
      tokens: [
        { text: "[_BEG_]", p: 0.842062 },
        { text: " And", p: 0.711617 },
        { text: " so", p: 0.985344 },
      ],
    },
  ],
};

it("converts recorded millisecond offsets and averages speech token probabilities", () => {
  const [segment] = parseSegments(recording, 595_000_000, 610_000_000);
  expect(segment).toMatchObject({
    start: 595_000_000,
    end: 606_000_000,
    language: "en",
    confidence: (0.711617 + 0.985344) / 2,
  });
  expect(segment?.text).toBe(recording.transcription[0]!.text.trim());
});

it("deduplicates overlap while retaining new speech and later repetitions", () => {
  const first = {
    start: 596e6,
    end: 599e6,
    text: "A quiet road.",
    language: "en",
    confidence: null,
  };
  const segments = [first];
  appendChunk(segments, [{ ...first, end: 597e6, text: "A quiet" }], 600e6);
  expect(segments).toEqual([first]);
  appendChunk(
    segments,
    [
      { ...first, start: 596.1e6 },
      { ...first, start: 598e6, end: 601e6, text: "road ahead" },
      { ...first, start: 602e6, end: 604e6 },
    ],
    600e6,
  );
  expect(segments.map((s) => s.text)).toEqual([
    "A quiet road.",
    "ahead",
    "A quiet road.",
  ]);
});

it("skips unavailable transcription and resumes it after installation without replaying prior stages", async () => {
  const root = await mkdtemp(join(tmpdir(), "transcribe-"));
  const dir = join(root, ".kuleshov");
  await mkdir(dir);
  const db = openIndex(join(dir, "index.sqlite"));
  try {
    const model = join(root, "model.bin");
    await writeFile(model, "test model");
    await mkdir(join(dir, "cache", "proxies"), { recursive: true });
    await writeFile(join(dir, "cache", "proxies", "1.mp4"), "mock proxy");
    vi.stubEnv("KULESHOV_WHISPER_MODEL", model);
    vi.stubEnv("KULESHOV_WHISPER_BIN", join(root, "missing"));
    db.exec(`INSERT INTO assets(path) VALUES ('clip.mp4');
      INSERT INTO asset_versions(asset,fingerprint,size,mtime,duration) VALUES (1,'a',1,0,605);
      INSERT INTO jobs(asset_version,stage) VALUES (1,'probe');
      UPDATE jobs SET status='done',attempts=1 WHERE stage!='transcribe'`);
    const skipped = await runJobs(dir, false);
    expect(skipped).toEqual({ done: 7, pending: 0, failed: 0, skipped: 1 });
    expect(stageCounts(db).transcribe?.skipped).toBe(1);
    expect(
      db.prepare("SELECT error FROM jobs WHERE stage='transcribe'").get()
        ?.error,
    ).toBe("transcription unavailable");
    expect(vi.mocked(runFfmpeg)).not.toHaveBeenCalled();
    expect(await runJobs(dir, true)).toEqual(skipped);
    vi.stubEnv("KULESHOV_WHISPER_BIN", process.execPath);
    vi.mocked(recognize).mockResolvedValue(recording);
    const controller = new AbortController();
    expect(
      await runJobs(dir, true, {
        signal: controller.signal,
        onProgress: ({ stage, stagePercent }) => {
          if (
            stage === "Transcribing audio" &&
            stagePercent !== undefined &&
            stagePercent < 100
          )
            controller.abort();
        },
      }),
    ).toEqual({ done: 7, pending: 1, failed: 0, skipped: 0 });
    expect(
      db
        .prepare(
          "SELECT count(*) AS n FROM transcript_fts WHERE transcript_fts MATCH 'Americans'",
        )
        .get()?.n,
    ).toBe(1);
    expect(
      await createToolRegistry()
        .get("index")
        .run({ status: true }, await loadProjectContext(root)),
    ).toMatchObject({
      sections: [
        { file: "clip.mp4", stage: "transcribe", throughUs: 600_000_000 },
      ],
    });
    expect(recognize).toHaveBeenCalledTimes(1);
    expect(await runJobs(dir, true)).toEqual({
      done: 8,
      pending: 0,
      failed: 0,
      skipped: 0,
    });
    expect(recognize).toHaveBeenCalledTimes(2);
    expect(runFfmpeg).toHaveBeenCalledWith(
      expect.arrayContaining(["-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le"]),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(
      db
        .prepare("SELECT start_us,end_us FROM transcripts ORDER BY start_us")
        .all(),
    ).toEqual([
      { start_us: 0, end_us: 11e6 },
      { start_us: 595e6, end_us: 605e6 },
    ]);
    expect(
      db
        .prepare(
          "SELECT sum(attempts) AS n FROM jobs WHERE stage!='transcribe'",
        )
        .get()?.n,
    ).toBe(8);
    await runJobs(dir, true);
    expect(recognize).toHaveBeenCalledTimes(2);
  } finally {
    db.close();
    await rm(root, { recursive: true, force: true });
  }
});
