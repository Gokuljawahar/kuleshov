import type { DatabaseSync } from "node:sqlite";
import { momentWindowUs } from "../analysis/motion.js";
import { shotTags } from "./retrieval.js";
import type { Moment } from "./search-moments.js";

interface Window {
  shot: number;
  assetVersion: number;
  file: string;
  startUs: number;
  endUs: number;
  cueUs: number;
  peak: number;
  midpoint: number;
  region: number;
}

interface Source {
  shotCount: number;
  midpoint: number;
  candidates: Window[];
  selected: Window[];
  regions: Set<number>;
}

export function spreadMotion(
  db: DatabaseSync,
  eligibleShots: string,
  filters: Record<string, string | number | null>,
  limit: number,
): Moment[] {
  const rows = db
    .prepare(
      `
    WITH eligible AS MATERIALIZED (${eligibleShots}),
    extents AS (
      SELECT asset_version, max(min(start_us),coalesce($startUs,0)) AS first,
        min(max(end_us),coalesce($endUs,max(end_us))) AS last, count(*) AS shotCount
      FROM eligible GROUP BY asset_version
    ),
    windows AS (
      SELECT s.id AS shot, s.asset_version AS assetVersion, s.file,
        max(w.start_us,coalesce($startUs,0)) AS startUs,
        min(s.end_us,w.start_us+$window,coalesce($endUs,s.end_us)) AS endUs,
        w.peak_us AS cueUs,w.peak,x.first,x.last,x.shotCount
      FROM eligible s JOIN extents x USING (asset_version) JOIN motion_windows w ON w.shot=s.id
    )
    SELECT * FROM windows WHERE startUs<endUs AND cueUs>=startUs AND cueUs<endUs
    ORDER BY file COLLATE BINARY,peak DESC,startUs,endUs,cueUs,shot
  `,
    )
    .all({ ...filters, $window: momentWindowUs });

  if (
    !rows.length &&
    !db
      .prepare(
        `
    SELECT 1 FROM motion_windows w JOIN shots s ON s.id=w.shot
    JOIN asset_versions v ON v.id=s.asset_version JOIN assets a ON a.id=v.asset
    WHERE v.id=(SELECT max(id) FROM asset_versions WHERE asset=a.id)
      AND ($file IS NULL OR a.path=$file) LIMIT 1
  `,
      )
      .get({ $file: filters.$file ?? null })
  )
    throw new Error(
      "No motion windows are available. Run kuleshov index --resume to add motion windows, then retry spread search.",
    );

  const sources = new Map<string, Source>();
  for (const row of rows) {
    const file = String(row.file);
    const first = Number(row.first);
    const last = Number(row.last);
    const startUs = Number(row.startUs);
    const endUs = Number(row.endUs);
    const midpoint = (startUs + endUs) / 2;
    let source = sources.get(file);
    if (!source) {
      source = {
        shotCount: Number(row.shotCount),
        midpoint: (first + last) / 2,
        candidates: [],
        selected: [],
        regions: new Set(),
      };
      sources.set(file, source);
    }
    source.candidates.push({
      shot: Number(row.shot),
      assetVersion: Number(row.assetVersion),
      file,
      startUs,
      endUs,
      cueUs: Number(row.cueUs),
      peak: Number(row.peak),
      midpoint,
      region: Math.floor(((midpoint - first) * limit) / (last - first)),
    });
  }

  const chosen: Window[] = [];
  while (chosen.length < limit) {
    const before = chosen.length;
    for (const source of sources.values()) {
      const available = source.candidates.filter((candidate) =>
        source.selected.every(
          (prior) =>
            Math.abs(prior.midpoint - candidate.midpoint) >= momentWindowUs,
        ),
      );
      const pick =
        sources.size > 1 && source.shotCount === 1 && !source.selected.length
          ? available.reduce<Window | undefined>(
              (nearest, candidate) =>
                !nearest ||
                Math.abs(candidate.midpoint - source.midpoint) <
                  Math.abs(nearest.midpoint - source.midpoint)
                  ? candidate
                  : nearest,
              undefined,
            )
          : (available.find(
              (candidate) => !source.regions.has(candidate.region),
            ) ?? available[0]);
      if (!pick) continue;
      source.selected.push(pick);
      source.regions.add(pick.region);
      chosen.push(pick);
      if (chosen.length === limit) break;
    }
    if (chosen.length === before) break;
  }

  return chosen.map(
    ({ shot, assetVersion, file, startUs, endUs, cueUs, peak }) => ({
      shot,
      assetVersion,
      file,
      startUs,
      endUs,
      cueUs,
      signal: "motion",
      measuredValue: peak,
      snippet: null,
      tags: shotTags(db, shot),
    }),
  );
}
