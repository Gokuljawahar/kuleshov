import { z } from "zod";
import type { ProjectContext } from "../project/context.js";
import { ToolRegistryError, type ToolRegistry } from "../tools/registry.js";
import type { Tool, ToolFailure } from "../tools/tool.js";
import { resultLines, shotTags, withShotIndex } from "./retrieval.js";

const schema = z.strictObject({
  query: z.string().trim().optional(),
  minScore: z.number().min(0).max(100).optional(),
  tag: z.enum(["keep", "favorite", "laugh"]).optional(),
  limit: z.number().int().positive().optional(),
});
type Input = z.infer<typeof schema>;
interface Hit {
  shot: number;
  file: string;
  startUs: number;
  endUs: number;
  score: number | null;
  tags: string[];
  snippet: string | null;
}
type Result = { ok: true; shots: Hit[] } | ToolFailure;

// Materialize snippets while the FTS cursor is active, then choose the best segment per shot.
const matches = `WITH hits AS MATERIALIZED (
  SELECT rowid,rank,snippet(transcript_fts,0,'','','…',20) AS snippet
  FROM transcript_fts WHERE transcript_fts MATCH $query
), ranked AS (
  SELECT s.id, h.rank,h.snippet,
    row_number() OVER (PARTITION BY s.id ORDER BY h.rank,t.start_us,t.id) AS choice
  FROM hits h JOIN transcripts t ON t.id=h.rowid JOIN shots s
    ON s.asset_version=t.asset_version AND s.start_us<t.end_us AND s.end_us>t.start_us
)`;

class SearchTool implements Tool<Input, Result> {
  readonly sharesExcerpts = true;
  readonly name = "search";
  readonly description =
    "Find transcript matches or list indexed shots by interest score";
  readonly inputSchema = schema;
  async run(input: Input, context: ProjectContext): Promise<Result> {
    return withShotIndex(context, (db) => {
      const query = input.query;
      const rows = db
        .prepare(
          `${query ? matches : ""} SELECT s.id AS shot,a.path AS file,
       s.start_us AS startUs,s.end_us AS endUs,s.score,${query ? "r.snippet" : "NULL AS snippet"}
       FROM shots s JOIN asset_versions v ON v.id=s.asset_version JOIN assets a ON a.id=v.asset
       ${query ? "JOIN ranked r ON r.id=s.id AND r.choice=1" : ""}
       WHERE v.id=(SELECT max(id) FROM asset_versions WHERE asset=a.id)
         AND ($minScore IS NULL OR s.score >= $minScore)
         AND ($tag IS NULL OR EXISTS(SELECT 1 FROM director_tags d WHERE d.shot=s.id AND d.tag=$tag))
       ORDER BY ${query ? "r.rank," : ""} s.score DESC,a.id,s.start_us LIMIT $limit`,
        )
        .all({
          ...(query && { $query: '"' + query.replaceAll('"', '""') + '"' }),
          $minScore: input.minScore ?? null,
          $tag: input.tag ?? null,
          $limit: input.limit ?? 20,
        });
      return {
        shots: rows.map((row) => ({
          shot: Number(row.shot),
          file: String(row.file),
          startUs: Number(row.startUs),
          endUs: Number(row.endUs),
          score: row.score === null ? null : Number(row.score),
          snippet: row.snippet === null ? null : String(row.snippet),
          tags: shotTags(db, Number(row.shot)),
        })),
      };
    });
  }
}
export function registerSearchTool(registry: ToolRegistry): void {
  registry.register(new SearchTool(), {
    text: resultLines,
    cli: {
      usage:
        '["<text>"] [--min-score N] [--tag keep|favorite|laugh] [--limit N]',
      options: {
        "min-score": { type: "string" },
        tag: { type: "string" },
        limit: { type: "string" },
      },
      input(positionals, values) {
        if (positionals.length > 1)
          throw new ToolRegistryError("Quote a multiword search.");
        return {
          query: positionals[0],
          tag: values.tag,
          minScore:
            values["min-score"] === undefined
              ? undefined
              : Number(values["min-score"]),
          limit: values.limit === undefined ? undefined : Number(values.limit),
        };
      },
    },
  });
}
