import { confirm, input, select } from "@inquirer/prompts";
import { mkdir, readdir, stat } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectContext } from "../project/context.js";
import { planState } from "../project/plan-versions.js";
import { hasFts5 } from "../project/database.js";
import { runCommand } from "../cli/execute.js";
import { reviewPreview } from "./review.js";
import { reviewAlternateCuts } from "./alternate-cuts.js";
import { browseMoments } from "./moment-browser.js";
import type { ToolRegistry } from "../tools/registry.js";
import {
  editorArgs,
  findCodex,
  runInteractive,
  studioConnection,
} from "./agent.js";

const recipient = "codex-mcp-client";
const cli = fileURLToPath(
  new URL(
    import.meta.url.endsWith(".ts") ? "../cli.ts" : "../cli.js",
    import.meta.url,
  ),
);
async function files(folder: string): Promise<string[]> {
  return (
    await readdir(folder, { withFileTypes: true }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return [];
        throw error;
      },
    )
  )
    .filter((entry) => entry.isFile() && entry.name.endsWith(".mp4"))
    .map((entry) => join(folder, entry.name))
    .sort();
}
export async function runStudio(registry: ToolRegistry): Promise<number> {
  const cwd = process.cwd();
  let suggested =
    basename(cwd).toLowerCase() === "content" ||
    (await stat(join(cwd, ".kuleshov")).catch(() => undefined))?.isDirectory()
      ? cwd
      : join(cwd, "content");
  console.log("\n\x1b[1;36mKULESHOV\x1b[0m   Editing studio\n");
  try {
    while (true) {
      const choice = await input({
        message: "Content folder",
        default: suggested,
        validate: async (value) => {
          const path = resolve(value);
          try {
            return (await stat(path)).isDirectory() || "Choose a directory.";
          } catch (error) {
            return (
              (error as NodeJS.ErrnoException).code === "ENOENT" ||
              "Cannot access this folder."
            );
          }
        },
      });
      const root = resolve(choice);
      await mkdir(root, { recursive: true });
      suggested = root;
      const run = async (name: string, args: object = {}) => {
        const result = await runCommand(
          registry.get(name),
          root,
          false,
          (text) => process.stderr.write(text),
          args,
        );
        for (const line of result.lines) console.log(line.text);
        return result.exitCode === 0;
      };
      let change = false;
      while (!change) {
        console.log("\nChecking editing tools…");
        const mediaReady = (await run("doctor")) && hasFts5();
        const agent = findCodex();
        console.log(
          agent
            ? "Codex   available"
            : "Codex   missing · install the Codex CLI and sign in to enable chat.",
        );
        while (true) {
          const context = await loadProjectContext(root);
          const manifest =
            context.manifest.status === "loaded"
              ? context.manifest.project
              : undefined;
          const revision = (await planState(context)).current;
          console.log(
            `\n\x1b[1;36m${basename(root)}\x1b[0m   ${manifest?.videos.length ?? 0} source clips   ·   ${revision === null ? "No cut yet" : "Cut v" + revision}\n${root}`,
          );
          const action = await select({
            message: "Studio",
            choices: [
              {
                name: "Edit with Codex",
                value: "edit",
                disabled: !mediaReady || !agent,
              },
              {
                name: "Edit with a reference image",
                value: "reference",
                disabled: !mediaReady || !agent,
              },
              { name: "Connect another MCP agent", value: "connect" },
              {
                name: "Import footage and build index",
                value: "index",
                disabled: !mediaReady,
              },
              {
                name: "Quick index for visual and audio moments",
                value: "moment-index",
                disabled: !mediaReady,
              },
              {
                name: "Find footage moments",
                value: "moments",
                disabled: !mediaReady || !manifest?.videos.length,
              },
              { name: "Review alternate cuts", value: "alternates" },
              { name: "Review previews and masters", value: "review" },
              ...(manifest?.privacy === "agent"
                ? [{ name: "Switch project to local-only", value: "local" }]
                : []),
              { name: "Check tools again", value: "check" },
              { name: "Optional tool setup", value: "setup" },
              { name: "Change content folder", value: "folder" },
              { name: "Quit", value: "quit" },
            ],
          });
          if (action === "quit") return 0;
          if (action === "check") break;
          if (action === "folder") {
            change = true;
            break;
          }
          try {
            if (action === "connect") {
              console.log(
                JSON.stringify(
                  { mcpServers: { kuleshov: studioConnection(root, cli) } },
                  null,
                  2,
                ),
              );
              const client = await input({
                message:
                  "To share excerpts, enter the client's reported MCP name (Enter to return)",
              });
              if (
                client.trim() &&
                (await confirm({
                  message: `Allow ${client.trim()} to retrieve transcripts and keyframe paths for this project? Client logs may retain them.`,
                  default: false,
                }))
              )
                await run("init", {
                  privacy: "agent",
                  recipient: client.trim(),
                });
              continue;
            }
            if (action === "local") {
              await run("init", { privacy: "local" });
              continue;
            }
            if (action === "setup") {
              await run("setup");
              continue;
            }
            if (action === "moments") {
              await browseMoments(context, registry.get("search"));
              continue;
            }
            if (action === "alternates") {
              await reviewAlternateCuts(context, (version) =>
                run("render", { preview: true, version, confirm: true }),
              );
              continue;
            }
            if (action === "review") {
              const previews = await files(join(root, ".kuleshov", "previews"));
              const review = await select({
                message: "Review mode",
                choices: [
                  { name: "Play a render", value: "play" },
                  { name: "Inspect an exact preview frame", value: "frame" },
                  { name: "View luminance waveform", value: "waveform" },
                  { name: "View color vectorscope", value: "vectorscope" },
                  {
                    name: "Compare two revisions side by side",
                    value: "compare",
                  },
                  { name: "Back", value: "back" },
                ],
              });
              if (review === "back") continue;
              if (review !== "play") {
                await reviewPreview(
                  context,
                  previews,
                  review === "compare",
                  review === "waveform" || review === "vectorscope"
                    ? review
                    : undefined,
                );
                continue;
              }
              const outputs = [
                ...previews,
                ...(await files(join(root, "exports"))),
              ];
              if (!outputs.length) {
                console.log(
                  "Render a preview in the edit conversation to review it here.",
                );
                continue;
              }
              const path = await select({
                message: "Play a cut",
                choices: [
                  ...outputs.map((value) => ({ name: basename(value), value })),
                  { name: "Back", value: "" },
                ],
              });
              if (path) {
                console.log(path);
                await runInteractive(
                  "ffplay",
                  ["-autoexit", "-loglevel", "error", path],
                  root,
                );
              }
              continue;
            }
            const importOnly = action === "index" || action === "moment-index";
            let consent: object = manifest?.privacy ? {} : { privacy: "local" };
            if (
              !importOnly &&
              !(
                manifest?.privacy === "agent" &&
                manifest.recipient === recipient
              )
            ) {
              if (
                !(await confirm({
                  message:
                    "Share selected transcripts, shot details and keyframe paths with Codex for this project? Its chat logs may retain them.",
                  default: false,
                }))
              )
                continue;
              consent = { privacy: "agent", recipient };
            }
            if (!(await run("init", consent))) continue;
            const refreshed = await loadProjectContext(root);
            if (
              refreshed.manifest.status !== "loaded" ||
              !refreshed.manifest.project.videos.length
            ) {
              console.log(
                `Add video files directly to ${root}, then choose Import footage.`,
              );
              continue;
            }
            console.log("Indexing footage. Completed analysis is reused.");
            if (
              !(await run("index", {
                resume: true,
                momentPass: action === "moment-index",
              })) ||
              importOnly ||
              !agent
            )
              continue;
            const brief = await input({
              message: "What would you like to make or change?",
              validate: (s) => !!s.trim() || "Describe your edit.",
            });
            let reference: string | undefined;
            if (action === "reference") {
              const path = await input({
                message: "PNG or JPEG to send to Codex as a visual reference",
                validate: async (value) => {
                  const file = resolve(root, value.trim());
                  return (
                    ([".png", ".jpg", ".jpeg"].includes(
                      extname(file).toLowerCase(),
                    ) &&
                      (await stat(file).catch(() => undefined))?.isFile()) ||
                    "Choose an existing PNG or JPEG."
                  );
                },
              });
              reference = resolve(root, path.trim());
            }
            await runInteractive(
              agent.command,
              [...agent.prefix, ...editorArgs(root, cli, brief, reference)],
              root,
            );
          } catch (error) {
            if (error instanceof Error && error.name === "ExitPromptError")
              throw error;
            console.error(
              error instanceof Error ? error.message : String(error),
            );
          }
        }
      }
    }
  } catch (error) {
    if (error instanceof Error && error.name === "ExitPromptError") return 0;
    throw error;
  }
}
