import { createHash } from "node:crypto";
import { createReadStream, lstatSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import type { ProjectContext } from "./context.js";
import { openIndex } from "./database.js";
import { exclusiveCopy, protectedSources, sameIdentity } from "./edit-files.js";
import { commitWithHistory } from "./history.js";
import { renderInputs } from "./render-inputs.js";
import type { EditPlan } from "./edit-plan.js";
import { renderDurationUs } from "./edit-plan.js";
import type { Look } from "../media/looks.js";
import type { MediaEngine } from "../media/media-engine.js";
import { MediaEditError } from "../media/editing.js";
import type { ConfirmationRequired } from "../tools/tool.js";

function exportName(title: string, version: number): string {
  const slug =
    title
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .slice(0, 100)
      .replace(/^-+|-+$/g, "") || "plan";
  return `exports/${slug}-v${version}`;
}
function nextPath(root: string, base: string, reserved: Set<string>): string {
  for (let n = 1; ; n++) {
    const path = base + (n === 1 ? "" : "-" + n) + ".mp4";
    if (
      !reserved.has(path) &&
      !lstatSync(join(root, path), { throwIfNoEntry: false })
    )
      return path;
  }
}
export interface FinalOptions {
  version: number;
  height: 720 | 1080;
  look: Look;
  confirm?: boolean;
}
interface FinalResult {
  ok: true;
  path: string;
  version: number;
  durationSeconds: number;
  elapsedSeconds: number;
  reused: false;
}
export async function finalExport(
  context: ProjectContext,
  engine: MediaEngine,
  plan: EditPlan,
  options: FinalOptions,
): Promise<FinalResult | ConfirmationRequired> {
  const start = performance.now(),
    { version, height, look } = options;
  const base = exportName(plan.title, version);
  const duration = renderDurationUs(plan) / 1e6;
  const outputBytes = Math.ceil(
    duration * (height === 1080 ? 1000000 : 600000),
  );
  if (!options.confirm)
    return {
      ok: false,
      status: "confirmation_required",
      error: "Review the final render estimate and repeat with --confirm.",
      estimate: {
        destination: nextPath(context.root, base, new Set()),
        sourceMinutes: duration / 60,
        wallTimeSeconds: null,
        outputBytes,
        temporaryBytes:
          outputBytes +
          Math.ceil(
            duration * (((height * 16) / 9) * height * 1.5 * 24 + 192000),
          ),
        fees: "None (local FFmpeg)",
      },
    };
  const { sources, clips, audio, cutaways } = await renderInputs(
    context,
    plan,
    "final",
  );
  const protectedFiles = await protectedSources(context, sources);
  const dir = join(context.root, "exports");
  await mkdir(dir, { recursive: true });
  const stage = await mkdtemp(join(dir, ".kuleshov-"));
  try {
    const staged = join(stage, "master.mp4");
    const durationSeconds = await engine.final(
      { clips, audio, cutaways, output: staged, height, look },
      duration >= 600
        ? {
            ...context.execution,
            renderCheckpointDirectory: join(
              context.metadataDirectory,
              "cache",
              "render-segments",
            ),
          }
        : context.execution,
    );
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(staged)) hash.update(chunk);
    const checksum = hash.digest("hex");
    const input = {
      version,
      mode: "final" as const,
      look,
      height,
      subtitles: "none",
    };
    let path = "";
    await commitWithHistory(
      context,
      () => ({
        tool: "render",
        timestamp: new Date().toISOString(),
        input,
        output: path,
      }),
      (stats) => {
        if (protectedFiles.some((source) => sameIdentity(stats, source.stats)))
          throw new MediaEditError("History file aliases source footage.");
      },
      async () => {
        const db = openIndex(join(context.metadataDirectory, "index.sqlite"));
        try {
          const reserved = new Set(
            db
              .prepare("SELECT path FROM export_artifacts")
              .all()
              .map((r) => String(r.path)),
          );
          path = nextPath(context.root, base, reserved);
          const dest = join(context.root, path);
          await exclusiveCopy(staged, dest);
          try {
            db.prepare(
              "INSERT INTO export_artifacts(path,plan_version,look,subtitles,checksum) VALUES(?,?,?,?,?)",
            ).run(path, version, look, input.subtitles, checksum);
          } catch (error) {
            await rm(dest);
            throw error;
          }
          return async () => {
            const rollback = openIndex(
              join(context.metadataDirectory, "index.sqlite"),
            );
            try {
              rollback
                .prepare("DELETE FROM export_artifacts WHERE path=?")
                .run(path);
              await rm(dest);
            } finally {
              rollback.close();
            }
          };
        } finally {
          db.close();
        }
      },
    );
    return {
      ok: true,
      path,
      version,
      durationSeconds,
      elapsedSeconds: (performance.now() - start) / 1000,
      reused: false,
    };
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
