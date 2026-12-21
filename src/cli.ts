#!/usr/bin/env node
import { parseArgs } from "node:util";
import { doctor } from "./commands/doctor.js";
import { initProject } from "./commands/init.js";

const help = [
  "Usage: agentcut <command> [--json]",
  "",
  "Commands:",
  "  doctor  Check FFmpeg and ffprobe availability",
  "  init    Index footage in the current directory",
  "",
  "Options:",
  "  --json  Print machine-readable JSON",
  "  --help  Show help",
].join("\n");

async function main(args: string[]): Promise<number> {
  const json = args.includes("--json");
  try {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { json: { type: "boolean" }, help: { type: "boolean" } },
    });
    if (values.help || positionals.length === 0) {
      console.log(json ? JSON.stringify({ ok: true, help }) : help);
      return 0;
    }
    if (positionals.length > 1) throw new Error("Expected a single command.");

    switch (positionals[0]) {
      case "doctor": {
        const result = await doctor();
        if (json) {
          console.log(JSON.stringify(result));
        } else {
          for (const tool of [result.ffmpeg, result.ffprobe]) {
            if (tool.available) console.log(tool.version);
            else console.error(tool.error);
          }
          if (result.installHint) console.error(result.installHint);
        }
        return result.ok ? 0 : 1;
      }
      case "init": {
        const result = await initProject(process.cwd());
        if (json) {
          console.log(JSON.stringify({ ok: true, ...result }));
        } else {
          console.log(`Project: ${result.project.name}`);
          console.log(`Indexed ${result.project.videos.length} video(s).`);
          console.log(`Skipped ${result.skipped.length} video(s).`);
          for (const file of result.skipped) {
            console.log(`  ${file.path}: ${file.reason}`);
          }
          console.log(`Saved ${result.projectFile}`);
        }
        return 0;
      }
      default:
        throw new Error(
          `Unknown command: ${positionals[0]}. Run agentcut --help.`,
        );
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (json) console.log(JSON.stringify({ ok: false, error: message }));
    else console.error(message);
    return 1;
  }
}

process.exitCode = await main(process.argv.slice(2));
