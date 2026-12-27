import { mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { throwIfMediaCancelled } from "../media/media-engine.js";
import { runFfmpeg } from "../ffmpeg/runner.js";
import { detectWhisper } from "../whisper/detect.js";
import { recognize } from "../whisper/runner.js";
import {
  appendChunk,
  parseSegments,
  type Segment,
} from "../whisper/segments.js";
import { proxyPath, StageSkipped, type Stage } from "./stage.js";

const chunkUs = 600_000_000;
const overlapUs = 5_000_000;
export const transcribe: Stage = {
  name: "transcribe",
  incremental: true,
  migration: `CREATE TABLE transcripts(id INTEGER PRIMARY KEY,asset_version INTEGER NOT NULL REFERENCES asset_versions,
    start_us INTEGER NOT NULL,end_us INTEGER NOT NULL,text TEXT NOT NULL,language TEXT NOT NULL,confidence REAL,model TEXT NOT NULL);
    CREATE INDEX transcripts_by_time ON transcripts(asset_version,start_us);`,
  async run(context) {
    const { binary, model } = detectWhisper(dirname(context.directory));
    if (!binary || !model) throw new StageSkipped("transcription unavailable");
    if (
      context.db
        .prepare(
          "SELECT 1 FROM audio_events WHERE asset_version=? AND kind='no_audio'",
        )
        .get(context.version)
    )
      return;
    const modelFile = await stat(model);
    const binaryFile = await stat(binary);
    const proxyFile = await stat(proxyPath(context));
    const profile = JSON.stringify([
      1,
      model,
      modelFile.size,
      modelFile.mtimeMs,
      binary,
      binaryFile.mtimeMs,
      proxyFile.size,
      proxyFile.mtimeMs,
    ]);
    const checkpoint = context.db
      .prepare(
        "SELECT profile,through_us FROM transcript_checkpoints WHERE asset_version=?",
      )
      .get(context.version);
    let through =
      checkpoint?.profile === profile ? Number(checkpoint.through_us) : 0;
    if (through >= context.durationUs) return;
    const insert = context.db.prepare(
      "INSERT INTO transcripts(asset_version,start_us,end_us,text,language,confidence,model) VALUES (?,?,?,?,?,?,?)",
    );
    const save = context.db
      .prepare(`INSERT INTO transcript_checkpoints VALUES (?,?,?)
      ON CONFLICT(asset_version) DO UPDATE SET profile=excluded.profile,through_us=excluded.through_us`);
    const cache = join(context.directory, "cache", "transcripts");
    await mkdir(cache, { recursive: true });
    const work = await mkdtemp(join(cache, "chunk-"));
    try {
      const wav = join(work, "audio.wav");
      for (
        let start = through ? through - overlapUs : 0;
        start < context.durationUs;
        start += chunkUs - overlapUs
      ) {
        throwIfMediaCancelled(context.signal);
        const end = Math.min(start + chunkUs, context.durationUs);
        // Preserve the proxy's timeline, including any delay before its first audio packet.
        await runFfmpeg(
          [
            "-nostdin",
            "-y",
            "-v",
            "error",
            "-ss",
            String(start / 1e6),
            "-i",
            proxyPath(context),
            "-t",
            String((end - start) / 1e6),
            "-map",
            "0:a:0",
            "-af",
            "aresample=16000:async=1:first_pts=0",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-c:a",
            "pcm_s16le",
            wav,
          ],
          { signal: context.signal },
        );
        await rm(wav + ".json", { force: true });
        const parsed = parseSegments(
          await recognize(binary, model, wav, context.signal),
          start,
          end,
        );
        throwIfMediaCancelled(context.signal);
        context.db.exec("BEGIN IMMEDIATE");
        try {
          if (!through)
            context.db
              .prepare("DELETE FROM transcripts WHERE asset_version=?")
              .run(context.version);
          const tail: Segment[] = context.db
            .prepare(
              `SELECT start_us AS start,end_us AS end,text,language,confidence
            FROM transcripts WHERE asset_version=? AND end_us>? ORDER BY start_us,id`,
            )
            .all(context.version, start)
            .map((row) => ({
              start: Number(row.start),
              end: Number(row.end),
              text: String(row.text),
              language: String(row.language),
              confidence:
                row.confidence === null ? null : Number(row.confidence),
            }));
          const length = tail.length;
          appendChunk(tail, parsed, start ? start + overlapUs : 0);
          for (const segment of tail.slice(length))
            insert.run(
              context.version,
              segment.start,
              segment.end,
              segment.text,
              segment.language,
              segment.confidence,
              basename(model),
            );
          save.run(context.version, profile, end);
          context.db.exec("COMMIT");
        } catch (error) {
          context.db.exec("ROLLBACK");
          throw error;
        }
        through = end;
        context.onProgress?.((end / context.durationUs) * 100);
        if (end === context.durationUs) break;
      }
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  },
};
