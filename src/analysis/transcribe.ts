import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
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
    const cache = join(context.directory, "cache", "transcripts");
    await mkdir(cache, { recursive: true });
    const work = await mkdtemp(join(cache, "chunk-"));
    const segments: Segment[] = [];
    try {
      const wav = join(work, "audio.wav");
      for (
        let start = 0;
        start < context.durationUs;
        start += chunkUs - overlapUs
      ) {
        const end = Math.min(start + chunkUs, context.durationUs);
        // Preserve the proxy's timeline, including any delay before its first audio packet.
        await runFfmpeg([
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
        ]);
        await rm(wav + ".json", { force: true });
        const parsed = parseSegments(
          await recognize(binary, model, wav),
          start,
          end,
        );
        appendChunk(segments, parsed, start ? start + overlapUs : 0);
        if (end === context.durationUs) break;
      }
      const insert = context.db.prepare(
        "INSERT INTO transcripts(asset_version,start_us,end_us,text,language,confidence,model) VALUES (?,?,?,?,?,?,?)",
      );
      for (const s of segments)
        insert.run(
          context.version,
          s.start,
          s.end,
          s.text,
          s.language,
          s.confidence,
          basename(model),
        );
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  },
};
