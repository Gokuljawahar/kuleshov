import { randomUUID } from "node:crypto";
import {
  link,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { ProjectContext } from "./context.js";
import type { ConfirmationRequired } from "../tools/tool.js";
import {
  planAssets,
  planSchema,
  planShots,
  validatePlan,
  type EditPlan,
} from "./edit-plan.js";
import { connect } from "./database.js";
import { commitWithHistory } from "./history.js";

function missing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}
const versionId = z.int().positive();
const selection = z.object({
  tool: z.enum(["plan", "undo"]),
  input: z.object({ version: versionId, previous: versionId.nullable() }),
});
const rendered = z.object({
  tool: z.literal("render"),
  input: z.object({ version: versionId }),
});
const previewReceipt = z.object({
  input: z.object({ planHash: z.string() }),
  preview: z.object({
    durationSeconds: z.number().positive(),
    elapsedSeconds: z.number().nonnegative(),
    fingerprint: z.string(),
  }),
});
type Receipt = z.infer<typeof previewReceipt>;
// The latest committed plan/undo history event is the current selection.
export async function planState(context: ProjectContext): Promise<{
  current: number | null;
  unrendered: boolean;
  previews: Map<number, Receipt>;
}> {
  const previews = new Map<number, Receipt>();
  let history: string;
  try {
    history = await readFile(
      join(context.metadataDirectory, "history.jsonl"),
      "utf8",
    );
  } catch (error) {
    if (missing(error)) return { current: null, unrendered: false, previews };
    throw error;
  }
  let current: number | null = null;
  const renderedVersions = new Set<number>();
  for (const line of history.split("\n")) {
    if (!line.trim()) continue;
    const record: unknown = JSON.parse(line);
    const type = z.object({ tool: z.string() }).parse(record).tool;
    if (type === "plan" || type === "undo")
      current = selection.parse(record).input.version;
    if (type === "render") {
      const event = rendered.safeParse(record);
      if (event.success) {
        const version = event.data.input.version;
        renderedVersions.add(version);

        const receipt = previewReceipt.safeParse(record);
        if (receipt.success) previews.set(version, receipt.data);
      }
    }
  }
  return {
    current,
    previews,
    unrendered: current !== null && !renderedVersions.has(current),
  };
}
export function versionPath(version: number): string {
  return `.kuleshov/plans/${version}.json`;
}
export function confirmSelection(
  current: number,
  destination: string,
  bytes: number,
): ConfirmationRequired {
  return {
    ok: false,
    status: "confirmation_required",
    error: `Plan version ${current} has unrendered changes. Repeat with --confirm to change the current plan.`,
    estimate: {
      destination,
      sourceMinutes: 0,
      wallTimeSeconds: 0,
      temporaryBytes: bytes,
      outputBytes: bytes,
      fees: "None (local plan metadata)",
    },
  };
}

export async function selectVersion(
  context: ProjectContext,
  tool: "plan" | "plan-draft" | "undo",
  previous: number | null,
  version: number,
  publish: () => Promise<() => Promise<void>>,
): Promise<void> {
  await commitWithHistory(
    context,
    {
      timestamp: new Date().toISOString(),
      tool,
      input: { previous, version },
      output: versionPath(version),
    },
    () => {},
    async () => {
      if ((await planState(context)).current !== previous)
        throw new Error(
          "Current plan changed. Review the current version and retry.",
        );
      return publish();
    },
  );
}

export async function listPlanVersions(
  context: ProjectContext,
): Promise<number[]> {
  try {
    const entries = await readdir(join(context.metadataDirectory, "plans"), {
      withFileTypes: true,
    });
    return entries
      .filter((entry) => entry.isFile() && /^[1-9]\d*\.json$/.test(entry.name))
      .map((entry) => Number(entry.name.slice(0, -5)))
      .filter(Number.isSafeInteger)
      .sort((a, b) => b - a);
  } catch (error) {
    if (missing(error)) return [];
    throw error;
  }
}

export async function activateVersion(
  context: ProjectContext,
  previous: number | null,
  version: number,
): Promise<void> {
  await selectVersion(context, "plan", previous, version, async () => {
    const plan = await readPlanVersion(context, version);
    const db = connect(join(context.metadataDirectory, "index.sqlite"), true);
    try {
      validatePlan(
        planSchema.strip().parse(plan),
        planShots(db),
        planAssets(db),
      );
    } finally {
      db.close();
    }
    return async () => {};
  });
}

export async function saveVersion(
  context: ProjectContext,
  plan: EditPlan,
  confirm: boolean,
  parent?: number | null,
  draftOnly = false,
): Promise<{ ok: true; version: number } | ConfirmationRequired> {
  const { current, unrendered } = await planState(context);
  if (parent !== undefined && current !== parent)
    throw new Error("Stale plan parent. Review the current version and retry.");
  const dir = join(context.metadataDirectory, "plans");
  const version = ((await listPlanVersions(context))[0] ?? 0) + 1;
  const body =
    JSON.stringify({ version, parent: current, ...plan }, null, 2) + "\n";
  if (!draftOnly && current !== null && unrendered && !confirm)
    return confirmSelection(
      current,
      versionPath(version),
      Buffer.byteLength(body),
    );
  await selectVersion(
    context,
    draftOnly ? "plan-draft" : "plan",
    current,
    version,
    async () => {
      await mkdir(dir, { recursive: true });
      const staged = join(dir, randomUUID() + ".tmp"),
        target = join(context.root, versionPath(version));
      try {
        await writeFile(staged, body, { flag: "wx" });
        await link(staged, target);
      } finally {
        await rm(staged, { force: true });
      }
      return () => rm(target);
    },
  );
  return { ok: true, version };
}

export async function readPlanVersion(
  context: ProjectContext,
  version: number,
): Promise<EditPlan & { version: number; parent: number | null }> {
  const body = await readFile(join(context.root, versionPath(version)), "utf8");
  return planSchema
    .extend({
      version: z.literal(version),
      parent: z.int().positive().lt(version).nullable(),
    })
    .parse(JSON.parse(body));
}
