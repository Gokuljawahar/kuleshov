import { createHash } from "node:crypto";
import { open } from "node:fs/promises";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { VideoMetadata } from "../media/media-engine.js";
import { sourceColorTags } from "../media/color.js";

export async function sample(
  path: string,
): Promise<{ size: number; mtimeMs: number; fingerprint: string }> {
  const file = await open(path, "r");
  try {
    const { size, mtimeMs } = await file.stat();
    const length = Math.min(size, 1024 * 1024);
    const hash = createHash("sha256").update(String(size) + ":");
    const buffer = Buffer.alloc(length);
    for (const offset of new Set([0, size - length])) {
      let read = 0;
      while (read < length) {
        const { bytesRead } = await file.read(
          buffer,
          read,
          length - read,
          offset + read,
        );
        if (!bytesRead) throw new Error(`File changed during ingest: ${path}`);
        read += bytesRead;
      }
      hash.update(buffer);
    }
    return { size, mtimeMs, fingerprint: hash.digest("hex") };
  } finally {
    await file.close();
  }
}

const cachedStream = z.object({
  id: z.number(),
  fingerprint: z.string(),
  duration: z.number().nullable(),
  codec: z.string(),
  width: z.number(),
  height: z.number(),
  color_json: z.string().nullable(),
});

export async function ingestAsset(
  db: DatabaseSync,
  path: string,
  absolute: string,
  probe: () => Promise<VideoMetadata>,
): Promise<VideoMetadata> {
  const { size, mtimeMs, fingerprint } = await sample(absolute);
  const row = db
    .prepare(
      `SELECT v.id, v.fingerprint, v.duration, s.codec, s.width, s.height, s.color_json
    FROM assets a JOIN asset_versions v ON a.id=v.asset JOIN streams s ON s.asset_version=v.id
    WHERE a.path=? ORDER BY v.id DESC LIMIT 1`,
    )
    .get(path);
  if (row?.fingerprint === fingerprint) {
    const cached = cachedStream.parse(row);
    let color = cached.color_json;
    if (color === null) {
      color = JSON.stringify((await probe()).color ?? {});
      db.prepare("UPDATE streams SET color_json=? WHERE asset_version=?").run(
        color,
        cached.id,
      );
    }
    const tags = sourceColorTags.parse(JSON.parse(color));
    return {
      durationSeconds: cached.duration,
      codec: cached.codec,
      resolution: { width: cached.width, height: cached.height },
      ...(Object.keys(tags).length && { color: tags }),
    };
  }
  const metadata = await probe();
  db.prepare(
    "INSERT INTO assets(path) VALUES (?) ON CONFLICT(path) DO NOTHING",
  ).run(path);
  const version = db
    .prepare(
      `INSERT INTO asset_versions(asset,fingerprint,size,mtime,duration)
    SELECT id,?,?,?,? FROM assets WHERE path=?`,
    )
    .run(
      fingerprint,
      size,
      mtimeMs,
      metadata.durationSeconds,
      path,
    ).lastInsertRowid;
  db.prepare(
    "INSERT INTO streams(asset_version,codec,width,height,color_json) VALUES (?,?,?,?,?)",
  ).run(
    version,
    metadata.codec,
    metadata.resolution.width,
    metadata.resolution.height,
    JSON.stringify(metadata.color ?? {}),
  );
  db.prepare("INSERT INTO jobs(asset_version,stage) VALUES (?,'probe')").run(
    version,
  );
  return metadata;
}
