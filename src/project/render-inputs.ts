import { statSync } from "node:fs";
import { join } from "node:path";
import { connect } from "./database.js";
import type { ProjectContext } from "./context.js";
import type { EditPlan } from "./edit-plan.js";
import { sample } from "./assets.js";
import { resolveSource, type SourceFile } from "./edit-files.js";
import type { PreviewClip } from "../media/editing.js";
import { MediaEditError } from "../media/editing.js";

export async function renderInputs(
  context: ProjectContext,
  plan: EditPlan,
  mode: "preview" | "final",
): Promise<{
  clips: PreviewClip[];
  sources: SourceFile[];
}> {
  const db = connect(join(context.metadataDirectory, "index.sqlite"), true);
  try {
    const lookup =
      db.prepare(`SELECT s.start_us,s.end_us,v.id AS version,v.fingerprint,a.path AS source,
 (SELECT f.path FROM artifacts f JOIN jobs j ON j.id=f.job WHERE j.asset_version=v.id AND j.stage='proxy' AND j.status='done' AND f.kind='proxy') AS proxy
 FROM shots s JOIN asset_versions v ON v.id=s.asset_version JOIN assets a ON a.id=v.asset WHERE s.id=?`);
    const sources = new Map<number, SourceFile>(),
      clips: PreviewClip[] = [];
    for (const beat of plan.beats)
      for (const clip of beat.clips) {
        const row = lookup.get(clip.shot);
        if (
          !row ||
          clip.inUs < Number(row.start_us) ||
          clip.outUs > Number(row.end_us) ||
          clip.outUs - clip.inUs < 500000
        )
          throw new MediaEditError("Invalid saved range for shot " + clip.shot);
        const version = Number(row.version);
        let source = sources.get(version);
        if (!source) {
          const proxy =
            mode === "preview" && typeof row.proxy === "string"
              ? join(context.root, row.proxy)
              : undefined;
          if (proxy && statSync(proxy, { throwIfNoEntry: false })?.isFile())
            source = await resolveSource(context, proxy);
          else {
            source = await resolveSource(context, String(row.source));
            if ((await sample(source.path)).fingerprint !== row.fingerprint)
              throw new MediaEditError(
                "Original footage has changed for shot " +
                  clip.shot +
                  ". Restore the indexed version.",
              );
          }
          sources.set(version, source);
        }
        clips.push({
          path: source.path,
          inUs: clip.inUs,
          outUs: clip.outUs,
          finishing: clip.finishing,
        });
      }
    return { clips, sources: [...sources.values()] };
  } finally {
    db.close();
  }
}
