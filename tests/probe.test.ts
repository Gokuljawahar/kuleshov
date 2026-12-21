import { describe, expect, it } from "vitest";
import { parseProbeOutput } from "../src/ffmpeg/probe.js";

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
