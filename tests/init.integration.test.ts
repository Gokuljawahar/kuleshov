import { execFile, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
  "checks FFmpeg availability and indexes a two-second testsrc video in JSON and text",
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
      await writeFile(join(directory, "corrupt.mp4"), "not a video");

      const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
      const { stdout: doctorJson } = await exec(
        process.execPath,
        ["--import", import.meta.resolve("tsx"), cli, "doctor", "--json"],
        { cwd: directory },
      );
      expect(JSON.parse(doctorJson)).toMatchObject({
        ok: true,
        ffmpeg: {
          available: true,
          version: expect.stringContaining("ffmpeg version"),
        },
        ffprobe: {
          available: true,
          version: expect.stringContaining("ffprobe version"),
        },
      });
      const { stdout: doctorText } = await exec(
        process.execPath,
        ["--import", import.meta.resolve("tsx"), cli, "doctor"],
        { cwd: directory },
      );
      expect(doctorText).toContain("ffmpeg version");
      expect(doctorText).toContain("ffprobe version");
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
      expect(result.skipped).toEqual([
        { path: "corrupt.mp4", reason: expect.any(String) },
      ]);
      expect(result.skipped[0].reason).not.toContain(directory);
      expect(result.skipped[0].reason.length).toBeGreaterThan(0);
      expect(result.skipped[0].reason.length).toBeLessThanOrEqual(200);
      expect(
        JSON.parse(
          await readFile(join(directory, ".agentcut", "project.json"), "utf8"),
        ),
      ).toEqual(result.project);

      const { stdout: humanOutput } = await exec(
        process.execPath,
        ["--import", import.meta.resolve("tsx"), cli, "init"],
        { cwd: directory },
      );
      expect(humanOutput).toContain("Indexed 1 video(s).");
      expect(humanOutput).toContain("Skipped 1 video(s).");
      expect(humanOutput).toContain(`corrupt.mp4: ${result.skipped[0].reason}`);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
  30_000,
);
