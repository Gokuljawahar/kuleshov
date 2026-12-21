import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runExecutable } from "../src/ffmpeg/process.js";
import { parseProbeOutput, probeVideo } from "../src/ffmpeg/probe.js";

vi.mock("../src/ffmpeg/process.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/ffmpeg/process.js")>()),
  runExecutable: vi.fn(),
}));

const stream = { width: 1920, height: 1080, codec_name: "h264" };

describe("parseProbeOutput", () => {
  it("parses the video dimensions, codec and container duration", () => {
    const output = JSON.stringify({
      streams: [stream],
      format: { duration: "2.125" },
    });
    expect(parseProbeOutput(output)).toEqual({
      durationSeconds: 2.125,
      resolution: { width: 1920, height: 1080 },
      codec: "h264",
    });
  });

  it("uses the stream duration when the container duration is unavailable", () => {
    const output = JSON.stringify({
      streams: [{ ...stream, duration: "4.25" }],
      format: { duration: "N/A" },
    });
    expect(parseProbeOutput(output).durationSeconds).toBe(4.25);
  });

  it("reports unknown duration as null", () => {
    expect(
      parseProbeOutput(JSON.stringify({ streams: [stream] })).durationSeconds,
    ).toBeNull();
  });

  it("rejects files with no video stream", () => {
    expect(() => parseProbeOutput('{"streams":[]}')).toThrow("no video stream");
  });

  it("rejects invalid video dimensions or codec", () => {
    expect(() =>
      parseProbeOutput(JSON.stringify({ streams: [{ ...stream, width: 0 }] })),
    ).toThrow("valid video resolution and codec");
  });

  it("rejects malformed JSON", () => {
    expect(() => parseProbeOutput("invalid json")).toThrow(SyntaxError);
  });
});

describe("probeVideo", () => {
  const run = vi.mocked(runExecutable);
  const filename = resolve("corrupt.mp4");

  beforeEach(() => {
    run.mockReset();
  });

  it("reports a short file-specific reason for an unsuccessful probe", async () => {
    run.mockRejectedValue(
      Object.assign(new Error("Command failed"), {
        code: 1,
        stderr: `Warning\n${filename}: Invalid data found when processing input\n`,
      }),
    );

    await expect(probeVideo(filename)).rejects.toMatchObject({
      name: "FileProbeError",
      message: "Invalid data found when processing input",
    });
  });

  it("reports probe timeouts as file-specific failures", async () => {
    run.mockRejectedValue(
      Object.assign(new Error("Command killed"), {
        code: null,
        killed: true,
      }),
    );

    await expect(probeVideo(filename)).rejects.toMatchObject({
      name: "FileProbeError",
      message: "ffprobe timed out.",
    });
  });

  it("treats a missing ffprobe executable as an unexpected failure", async () => {
    run.mockRejectedValue(
      Object.assign(new Error("spawn ffprobe ENOENT"), { code: "ENOENT" }),
    );

    await expect(probeVideo(filename)).rejects.toMatchObject({
      name: "Error",
      message: expect.stringContaining("ffprobe is missing"),
    });
  });
});
