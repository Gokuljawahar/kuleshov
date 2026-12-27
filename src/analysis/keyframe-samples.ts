import { createHash } from "node:crypto";
import { existsSync, renameSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { DatabaseSync } from "node:sqlite";
import { runFfmpeg } from "../ffmpeg/runner.js";
import { throwIfMediaCancelled } from "../media/media-engine.js";
import { sample } from "../project/assets.js";
import type { ProjectContext } from "../project/context.js";
import { resolveSource } from "../project/edit-files.js";

export const maxSamples = 12;

export interface SampleRequest {
  shot?: number;
  file?: string;
  startUs?: number;
  endUs?: number;
  count?: number;
}

const sampleFile = z.object({
  requestedTimeUs: z.int().nonnegative(),
  sourceTimeUs: z.int().nonnegative(),
  filename: z.string().regex(/^\d+\.jpg$/),
});
const sampleManifest = z.object({
  samples: z.array(sampleFile).min(1).max(maxSamples),
  duplicateCount: z.int().nonnegative(),
});
type SampleManifest = z.infer<typeof sampleManifest>;

async function readSamples(directory: string): Promise<SampleManifest | null> {
  try {
    const result = sampleManifest.safeParse(
      JSON.parse(await readFile(join(directory, "samples.json"), "utf8")),
    );
    if (!result.success) return null;
    const valid = await Promise.all(
      result.data.samples.map(async ({ filename }) => {
        const info = await stat(join(directory, filename));
        return info.isFile() && info.size > 0;
      }),
    );
    return valid.every(Boolean) ? result.data : null;
  } catch (error) {
    if (
      error instanceof SyntaxError ||
      (error instanceof Error && "code" in error && error.code === "ENOENT")
    )
      return null;
    throw error;
  }
}

async function extract(
  proxy: string,
  target: number,
  path: string,
  context: ProjectContext,
): Promise<number | null> {
  const output = await runFfmpeg(
    [
      "-nostdin",
      "-y",
      "-v",
      "error",
      "-copyts",
      "-start_at_zero",
      "-ss",
      (target / 1e6).toFixed(6),
      "-i",
      proxy,
      "-map",
      "0:v:0",
      "-vf",
      "settb=AVTB,select=eq(n\\,0),metadata=mode=add:key=kuleshov.sample:value=1,metadata=mode=print:file=-",
      "-frames:v",
      "1",
      "-q:v",
      "2",
      "-update",
      "1",
      path,
    ],
    { signal: context.execution?.signal, timeoutMs: 15_000 },
  );
  const match = /^frame:\s*0\s+pts:\s*(-?\d+)\s/m.exec(output);
  if (!match && !output.trim()) return null;
  const time = Number(match?.[1]);
  if (!Number.isSafeInteger(time) || time < target)
    throw new Error(
      "Could not establish the still's source presentation time. Re-index the proxy and retry.",
    );
  return time;
}

export async function sampleKeyframes(
  db: DatabaseSync,
  context: ProjectContext,
  input: SampleRequest,
) {
  const shot =
    input.shot === undefined
      ? undefined
      : db
          .prepare("SELECT asset_version,start_us,end_us FROM shots WHERE id=?")
          .get(input.shot);
  if (input.shot !== undefined && !shot)
    throw new Error("Unknown shot ID: " + input.shot);
  const row = db
    .prepare(
      `
    SELECT a.path, v.id, v.duration, v.fingerprint, v.mtime, p.path AS proxy, p.checksum
    FROM assets a JOIN asset_versions v ON v.id=(SELECT max(id) FROM asset_versions WHERE asset=a.id)
    LEFT JOIN jobs j ON j.asset_version=v.id AND j.stage='proxy' AND j.status='done'
    LEFT JOIN artifacts p ON p.job=j.id AND p.kind='proxy'
    WHERE (? IS NULL OR a.path=?) AND (? IS NULL OR v.id=?)
  `,
    )
    .get(
      input.file ?? null,
      input.file ?? null,
      shot?.asset_version ?? null,
      shot?.asset_version ?? null,
    );
  if (!row)
    throw new Error(
      shot
        ? "The shot belongs to an older source version. Re-index and choose a current shot."
        : "Unknown indexed source. Run kuleshov init and kuleshov index --resume.",
    );
  const first = Number(shot?.start_us ?? 0);
  const last = Number(shot?.end_us ?? Math.round(Number(row.duration) * 1e6));
  const startUs = input.startUs ?? first;
  const endUs = input.endUs ?? last;
  if (
    !Number.isSafeInteger(last) ||
    startUs < first ||
    endUs > last ||
    startUs >= endUs
  )
    throw new Error(
      "Choose a nonempty range inside the indexed shot or source.",
    );
  const count = input.count ?? 6;
  const source = await resolveSource(context, String(row.path));
  const original = await sample(source.path);
  if (
    original.fingerprint !== row.fingerprint ||
    original.mtimeMs !== row.mtime
  )
    throw new Error(
      "Original footage changed. Run kuleshov init and kuleshov index --resume, then retry.",
    );
  const missingProxy =
    "Missing proxy for this source. Restore it or rebuild the index with kuleshov index, then retry.";
  if (typeof row.proxy !== "string") throw new Error(missingProxy);
  const proxy = await resolveSource(context, row.proxy).catch(
    (cause: unknown) => {
      throw new Error(missingProxy, { cause });
    },
  );
  const proxyStamp = await sample(proxy.path);
  const key = createHash("sha256")
    .update(
      JSON.stringify([
        1,
        row.id,
        original,
        row.proxy,
        row.checksum,
        proxyStamp,
        startUs,
        endUs,
        count,
      ]),
    )
    .digest("hex");
  const cache = join(context.metadataDirectory, "cache", "keyframe-samples");
  const destination = join(cache, key);
  const signal = context.execution?.signal;
  throwIfMediaCancelled(signal);
  let result = await readSamples(destination);
  if (!result) {
    await mkdir(cache, { recursive: true });
    const temporary = await mkdtemp(join(cache, ".tmp-"));
    try {
      const samples: SampleManifest["samples"] = [];
      let duplicateCount = 0;
      const bins = Math.min(count, endUs - startUs);
      for (let i = 0; i < bins; i++) {
        const begin = startUs + Math.floor(((endUs - startUs) * i) / bins);
        const end = startUs + Math.floor(((endUs - startUs) * (i + 1)) / bins);
        const requestedTimeUs = begin + Math.floor((end - begin) / 2);
        const filename = `${i}.jpg`;
        const path = join(temporary, filename);
        let actual = await extract(proxy.path, requestedTimeUs, path, context);
        if ((actual === null || actual >= end) && begin < requestedTimeUs)
          actual = await extract(proxy.path, begin, path, context);
        if (actual === null || actual >= end) {
          await rm(path, { force: true });
          continue;
        }
        if (samples.some((item) => item.sourceTimeUs === actual)) {
          duplicateCount++;
          await rm(path, { force: true });
          continue;
        }
        samples.push({ requestedTimeUs, sourceTimeUs: actual, filename });
      }
      if (!samples.length)
        throw new Error(
          "No video frames in this range. Choose a wider range inside the source.",
        );
      const identity = await Promise.all([
        sample(source.path),
        sample(proxy.path),
      ]);
      if (JSON.stringify(identity) !== JSON.stringify([original, proxyStamp]))
        throw new Error(
          "Source or proxy changed during extraction. Re-index and retry.",
        );
      result = { samples, duplicateCount };
      await writeFile(join(temporary, "samples.json"), JSON.stringify(result));
      throwIfMediaCancelled(signal);
      try {
        renameSync(temporary, destination);
      } catch (error) {
        if (!existsSync(destination)) throw error;
        const winner = await readSamples(destination);
        if (winner) {
          result = winner;
        } else {
          // Repair an incomplete cache directory using files from the completed extraction.
          // Every publisher for this key generates the same paths and timestamps.
          throwIfMediaCancelled(signal);
          for (const { filename } of samples)
            renameSync(join(temporary, filename), join(destination, filename));
          renameSync(
            join(temporary, "samples.json"),
            join(destination, "samples.json"),
          );
        }
      }
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }
  throwIfMediaCancelled(signal);
  return {
    ...(input.shot !== undefined && { shot: input.shot }),
    file: String(row.path),
    startUs,
    endUs,
    samples: result.samples.map(({ filename, ...times }) => ({
      ...times,
      path: `.kuleshov/cache/keyframe-samples/${key}/${filename}`,
    })),
    duplicateCount: result.duplicateCount,
    ...(result.samples.length < count && {
      note: `Found ${result.samples.length} distinct in-range frames of ${count} requested. Duplicate frames: ${result.duplicateCount}.`,
    }),
    zoom: "Repeat keyframes with narrower startUs and endUs bounds (--start-us and --end-us on the CLI).",
  };
}
