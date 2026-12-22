import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runFfmpeg } from "../src/ffmpeg/runner.js";
import { inspectEditMedia } from "../src/ffmpeg/edit-probe.js";
import { createToolRegistry } from "../src/commands/register-tools.js";
import { loadProjectContext } from "../src/project/context.js";
import { recognize } from "../src/whisper/runner.js";
vi.mock("../src/whisper/runner.js", () => ({ recognize: vi.fn() }));
import { connect } from "../src/project/database.js";

beforeEach(() => {
  vi.stubEnv("KULESHOV_WHISPER_BIN", "missing-whisper-test-binary");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

it("indexes a hard cut and a silent gap and reuses all completed stages", async () => {
  const root = await mkdtemp(join(tmpdir(), "analysis-"));
  try {
    await runFfmpeg([
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=160x90:rate=20:duration=1[a];color=white:size=160x90:rate=20:duration=1[b];[a][b]concat=n=2:v=1:a=0",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=2,volume=0:enable='between(t,0.5,1.2)'",
      "-c:v",
      "libx264",
      "-c:a",
      "aac",
      join(root, "cut.mp4"),
    ]);
    const context = await loadProjectContext(root);
    const registry = createToolRegistry();
    expect(await registry.get("init").run({}, context)).toMatchObject({
      ok: true,
      skipped: [],
    });
    const index = registry.get("index");
    const result = await index.run({}, context);
    const db = connect(join(context.metadataDirectory, "index.sqlite"), true);
    try {
      expect(
        db.prepare("SELECT stage,error FROM jobs WHERE status='failed'").all(),
      ).toEqual([]);
      expect(result).toMatchObject({ ok: true, done: 7 });
      const shots = db
        .prepare("SELECT start_us,end_us,motion FROM shots ORDER BY start_us")
        .all();
      expect(shots).toHaveLength(2);
      expect(shots[0]?.start_us).toBe(0);
      expect(shots[1]?.start_us).toBe(1000000);
      expect(shots[0]?.motion).toEqual(expect.any(Number));
      expect(shots[1]?.motion).toBe(0);
      const artifacts = db.prepare("SELECT * FROM artifacts ORDER BY id").all();
      expect(artifacts.map((a) => a.kind)).toEqual([
        "proxy",
        "keyframe",
        "keyframe",
      ]);
      for (const artifact of artifacts) {
        const data = await readFile(join(root, String(artifact.path)));
        expect(createHash("sha256").update(data).digest("hex")).toBe(
          artifact.checksum,
        );
        if (artifact.kind === "keyframe")
          expect(data.readUInt16BE(0)).toBe(0xffd8);
      }
      const proxy = await inspectEditMedia(
        join(root, String(artifacts[0]!.path)),
      );
      expect(proxy.video).toMatchObject({
        codec_name: "h264",
        width: 960,
        height: 540,
      });
      expect(proxy.audio).toBeDefined();
      const gap = db
        .prepare(
          "SELECT start_us,end_us FROM audio_events WHERE kind='silence'",
        )
        .get();
      expect(Number(gap?.start_us) / 1e6).toBeCloseTo(0.5, 1);
      expect(Number(gap?.end_us) / 1e6).toBeCloseTo(1.2, 1);
      expect(
        db
          .prepare(
            "SELECT count(*) AS n FROM audio_events WHERE kind='loudness'",
          )
          .get()?.n,
      ).toBe(4);
      expect(await index.run({ resume: true }, context)).toEqual(result);
      expect(
        db.prepare("SELECT sum(attempts) AS attempts FROM jobs").get()
          ?.attempts,
      ).toBe(8);
      vi.stubEnv("KULESHOV_WHISPER_BIN", process.execPath);
      vi.stubEnv("KULESHOV_WHISPER_MODEL", join(root, "cut.mp4"));
      vi.mocked(recognize).mockImplementationOnce(async (_bin, _model, wav) => {
        const bytes = await readFile(wav);
        expect(bytes.toString("ascii", 0, 4)).toBe("RIFF");
        const fmt = bytes.indexOf("fmt ") + 8;
        expect(bytes.readUInt16LE(fmt)).toBe(1);
        expect(bytes.readUInt16LE(fmt + 2)).toBe(1);
        expect(bytes.readUInt32LE(fmt + 4)).toBe(16000);
        expect(bytes.readUInt16LE(fmt + 14)).toBe(16);
        return {
          result: { language: "en" },
          transcription: [
            { offsets: { from: 500, to: 800 }, text: "test speech" },
          ],
        };
      });
      expect(await index.run({ resume: true }, context)).toMatchObject({
        done: 8,
        skipped: 0,
        failed: 0,
      });
      expect(
        db
          .prepare("SELECT start_us,end_us,text,confidence FROM transcripts")
          .all(),
      ).toEqual([
        {
          start_us: 500000,
          end_us: 800000,
          text: "test speech",
          confidence: null,
        },
      ]);
    } finally {
      db.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 30000);

it("records missing audio separately from silence for an uncut clip", async () => {
  const root = await mkdtemp(join(tmpdir(), "analysis-silent-track-"));
  try {
    await runFfmpeg([
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=black:size=96x64:rate=12:duration=1",
      "-c:v",
      "libx264",
      join(root, "no-audio.mp4"),
    ]);
    const context = await loadProjectContext(root);
    const registry = createToolRegistry();
    await registry.get("init").run({}, context);
    expect(await registry.get("index").run({}, context)).toMatchObject({
      done: 7,
      failed: 0,
    });
    const status = await registry.get("index").run({ status: true }, context);
    for (const stage of [
      "probe",
      "proxy",
      "shots",
      "keyframes",
      "audio",
      "motion",
      "score",
    ])
      expect(status).toMatchObject({
        stages: { [stage]: { done: 1, pending: 0, failed: 0 } },
      });
    const db = connect(join(context.metadataDirectory, "index.sqlite"), true);
    try {
      expect(
        db.prepare("SELECT kind,level_db FROM audio_events").all(),
      ).toEqual([{ kind: "no_audio", level_db: null }]);
      expect(db.prepare("SELECT start_us,end_us FROM shots").all()).toEqual([
        { start_us: 0, end_us: 1000000 },
      ]);
    } finally {
      db.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 30000);
