import { execFile, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { expect, it } from "vitest";

const exec = promisify(execFile);
const toolsMissing = ["ffmpeg", "ffprobe"].some((tool) => {
  const { error } = spawnSync(tool, ["-version"], { windowsHide: true });
  return error && "code" in error && error.code === "ENOENT";
});

it.skipIf(toolsMissing)(
  "indexes a two-second testsrc video using the CLI",
  async () => {
    const directory = await mkdtemp(join(tmpdir(), "agentcut-integration-"));
    try {
      await exec("ffmpeg", [
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "testsrc=size=160x120:rate=10",
        "-t",
        "2",
        "-c:v",
        "mpeg4",
        "-pix_fmt",
        "yuv420p",
        join(directory, "test clip.mp4"),
      ]);

      const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
      const { stdout } = await exec(
        process.execPath,
        ["--import", import.meta.resolve("tsx"), cli, "init", "--json"],
        { cwd: directory },
      );

      const result = JSON.parse(stdout);
      expect(result.ok).toBe(true);
      expect(result.project.videos).toEqual([
        {
          path: "test clip.mp4",
          durationSeconds: 2,
          resolution: { width: 160, height: 120 },
          codec: "mpeg4",
        },
      ]);
      expect(
        JSON.parse(
          await readFile(join(directory, ".agentcut", "project.json"), "utf8"),
        ),
      ).toEqual(result.project);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
  30_000,
);
