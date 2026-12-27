import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";

interface Launcher {
  command: string;
  prefix: string[];
}

export function findCodex(): Launcher | undefined {
  const candidates: Launcher[] = [];
  if (process.platform === "win32") {
    for (const folder of (process.env.PATH ?? "")
      .split(delimiter)
      .filter(Boolean)) {
      const exe = join(folder, "codex.exe");
      const js = join(
        folder,
        "node_modules",
        "@openai",
        "codex",
        "bin",
        "codex.js",
      );
      if (existsSync(exe)) candidates.push({ command: exe, prefix: [] });
      if (existsSync(js))
        candidates.push({ command: process.execPath, prefix: [js] });
    }
  } else candidates.push({ command: "codex", prefix: [] });
  return candidates.find(
    ({ command, prefix }) =>
      spawnSync(command, [...prefix, "--version"], {
        stdio: "ignore",
        timeout: 5000,
        windowsHide: true,
      }).status === 0,
  );
}

export function studioConnection(
  root: string,
  cli: string,
): { command: string; args: string[] } {
  return {
    command: process.execPath,
    args: [
      ...(cli.endsWith(".ts") ? ["--import", import.meta.resolve("tsx")] : []),
      cli,
      "mcp",
      "--project",
      root,
    ],
  };
}

export function editorArgs(
  root: string,
  cli: string,
  brief: string,
  reference?: string,
): string[] {
  const { command, args } = studioConnection(root, cli);
  return [
    "-C",
    root,
    "--sandbox",
    "read-only",
    "-c",
    "mcp_servers.kuleshov.command=" + JSON.stringify(command),
    "-c",
    "mcp_servers.kuleshov.args=" + JSON.stringify(args),
    "-c",
    "mcp_servers.kuleshov.tool_timeout_sec=3600",
    ...(reference ? ["--image", reference] : []),
    "--",
    "You are the editing partner inside Kuleshov. Use kuleshov search with moments:true to find exact source ranges and explain the evidence for each choice. For long recordings, split each source into time blocks and search with file, startUs, endUs and a small limit. Sample speech moments when you do not yet know which words to search for. Keep a timecoded shortlist for each block, then assemble a cut against the requested runtime. Use assetVersion with inUs and outUs for a passage that spans detected shots. Review candidate dialogue boundaries with plan reviewDialogue:true and validate changes in context before saving. Use describe with atUs for brief transcript evidence near a promising cue. Work from the returned snippets and timecodes, never load an entire transcript or recording into chat. Keep Tamil or other source-language speech intact and ask the editor about subtitle language when it matters. When the brief supports different story orders, save two candidate plans with draftOnly:true and give both revision numbers so the editor can compare them in the studio. Render, undo and export using the Kuleshov tools. Use clip finishing in the plan for color adjustments, titles and audio gain. When given a reference image, discuss the visible palette and composition and propose specific controls. Leave original media untouched. Ask the editor before committing a creative choice or confirming an expensive job or overwrite. Give the preview path after rendering.\n\nEditor's brief:\n" +
      brief,
  ];
}

export async function runInteractive(
  command: string,
  args: string[],
  cwd: string,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: "inherit", shell: false });
    child.once("error", reject);
    child.once("close", (code, signal) =>
      code === 0 || signal === "SIGINT"
        ? resolve()
        : reject(new Error(`Session exited with ${signal ?? code}.`)),
    );
  });
}
