import type { DatabaseSync } from "node:sqlite";
import { momentWindowUs } from "../analysis/motion.js";
import { shotTags } from "./retrieval.js";
import { spreadMotion } from "./spread-motion.js";

interface MomentSearch {
  query?: string;
  spread?: boolean;
  minScore?: number;
  tag?: string;
  limit?: number;
  signal?: "motion" | "audio" | "speech";
  file?: string;
  startUs?: number;
  endUs?: number;
}

const transcript = `
  SELECT s.id AS shot,max(s.start_us,t.start_us) AS startUs,
    min(s.end_us,t.end_us) AS endUs,max(s.start_us,t.start_us) AS cueUs,
    h.rank AS priority,h.snippet,NULL AS measuredValue
  FROM hits h JOIN transcripts t ON t.id=h.rowid JOIN eligible s
    ON s.asset_version=t.asset_version AND s.start_us<t.end_us AND s.end_us>t.start_us
`;

const speech = `
  SELECT s.id AS shot,max(s.start_us,t.start_us) AS startUs,
    min(s.end_us,t.end_us,max(s.start_us,t.start_us)+$window) AS endUs,
    max(s.start_us,t.start_us) AS cueUs,
    -coalesce(t.confidence,0) AS priority,substr(t.text,1,320) AS snippet,
    t.confidence AS measuredValue
  FROM transcripts t JOIN eligible s
    ON s.asset_version=t.asset_version AND s.start_us<t.end_us AND s.end_us>t.start_us
`;

const motion = `
  SELECT s.id AS shot,w.start_us AS startUs,min(s.end_us,w.start_us+$window) AS endUs,
    w.peak_us AS cueUs,-w.peak AS priority,NULL AS snippet,w.peak AS measuredValue
  FROM motion_windows w JOIN eligible s ON s.id=w.shot WHERE w.peak>0
`;

const audio = `
  SELECT shot,startUs,endUs,cueUs,-level AS priority,NULL AS snippet,level AS measuredValue
  FROM (
    SELECT shot,startUs,endUs,cueUs,level,
      row_number() OVER (PARTITION BY shot,startUs ORDER BY level DESC,cueUs) AS choice
    FROM (
      SELECT s.id AS shot,
        s.start_us+(CAST((max(s.start_us,e.start_us)-s.start_us)/$window AS INTEGER))*$window AS startUs,
        min(s.end_us,s.start_us+(CAST((max(s.start_us,e.start_us)-s.start_us)/$window AS INTEGER)+1)*$window) AS endUs,
        max(s.start_us,e.start_us) AS cueUs,e.level_db AS level
      FROM audio_events e JOIN eligible s ON s.asset_version=e.asset_version
        AND s.start_us<e.end_us AND s.end_us>e.start_us
      WHERE e.kind='loudness' AND e.level_db IS NOT NULL AND e.level_db>-50
    )
  ) WHERE choice=1
`;

const eligibleShots = `
      SELECT s.*,a.path AS file FROM shots s
      JOIN asset_versions v ON v.id=s.asset_version JOIN assets a ON a.id=v.asset
      WHERE v.id=(SELECT max(id) FROM asset_versions WHERE asset=a.id)
        AND ($file IS NULL OR a.path=$file)
        AND ($startUs IS NULL OR s.end_us>$startUs)
        AND ($endUs IS NULL OR s.start_us<$endUs)
        AND ($minScore IS NULL OR s.score >= $minScore)
        AND ($tag IS NULL OR EXISTS(SELECT 1 FROM director_tags d WHERE d.shot=s.id AND d.tag=$tag))
`;

export interface Moment {
  shot: number;
  assetVersion: number;
  file: string;
  startUs: number;
  endUs: number;
  cueUs: number;
  signal: "transcript" | "motion" | "audio" | "speech";
  measuredValue: number | null;
  snippet: string | null;
  tags: string[];
}

export function searchMoments(db: DatabaseSync, input: MomentSearch): Moment[] {
  if (input.spread)
    return spreadMotion(
      db,
      eligibleShots,
      {
        $file: input.file ?? null,
        $startUs: input.startUs ?? null,
        $endUs: input.endUs ?? null,
        $minScore: input.minScore ?? null,
        $tag: input.tag ?? null,
      },
      input.limit ?? 20,
    );
  const signal = input.query ? "transcript" : (input.signal ?? "motion");
  const rows = db
    .prepare(
      `
    WITH eligible AS MATERIALIZED (${eligibleShots})
    ${
      input.query
        ? `, hits AS MATERIALIZED (
      SELECT rowid,rank,snippet(transcript_fts,0,'','','…',20) AS snippet
      FROM transcript_fts WHERE transcript_fts MATCH $query
    )`
        : ""
    }
    , candidates AS (
      SELECT moments.*,s.file,s.asset_version
      ${
        signal === "transcript"
          ? ""
          : `, row_number() OVER (
        PARTITION BY s.asset_version,CAST(cueUs/$window AS INTEGER)
        ORDER BY priority,startUs,endUs,shot
      ) AS choice`
      }
      FROM (${{ transcript, motion, audio, speech }[signal]}) moments
      JOIN eligible s ON s.id=moments.shot
      WHERE ($startUs IS NULL OR cueUs >= $startUs)
        AND ($endUs IS NULL OR cueUs < $endUs)
        ${signal === "transcript" ? "" : "AND min(moments.endUs,coalesce($endUs,moments.endUs))-max(moments.startUs,coalesce($startUs,moments.startUs))>=500000"}
    )
    SELECT * FROM candidates ${signal === "transcript" ? "" : "WHERE choice=1"}
    ORDER BY priority,file,startUs,endUs,shot LIMIT $limit
  `,
    )
    .all({
      ...(input.query
        ? { $query: '"' + input.query.replaceAll('"', '""') + '"' }
        : { $window: momentWindowUs }),
      $file: input.file ?? null,
      $startUs: input.startUs ?? null,
      $endUs: input.endUs ?? null,
      $minScore: input.minScore ?? null,
      $tag: input.tag ?? null,
      $limit: input.limit ?? 20,
    });
  return rows.map((row) => ({
    shot: Number(row.shot),
    assetVersion: Number(row.asset_version),
    file: String(row.file),
    startUs: Math.max(Number(row.startUs), input.startUs ?? 0),
    endUs: Math.min(Number(row.endUs), input.endUs ?? Infinity),
    cueUs: Number(row.cueUs),
    signal,
    measuredValue:
      row.measuredValue === null ? null : Number(row.measuredValue),
    snippet: row.snippet === null ? null : String(row.snippet).slice(0, 320),
    tags: shotTags(db, Number(row.shot)),
  }));
}
