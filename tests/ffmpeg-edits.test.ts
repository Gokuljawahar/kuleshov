import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { concatVideos } from "../src/ffmpeg/concat.js";
import {
  ffmpegTime,
  hasKeyframeBoundaries,
  inspectEditMedia,
  type EditMediaInfo,
} from "../src/ffmpeg/edit-probe.js";
import { canCopyToOutput, encodingArgs } from "../src/ffmpeg/encoding.js";
import { runExecutable } from "../src/ffmpeg/process.js";
import { trimVideo } from "../src/ffmpeg/trim.js";
import { MediaEditError } from "../src/media/editing.js";

vi.mock("../src/ffmpeg/process.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/ffmpeg/process.js")>()),
  runExecutable: vi.fn(),
}));

const video = {
  codec_type: "video",
  codec_name: "mpeg4",
  width: 160,
  height: 120,
  pix_fmt: "yuv420p",
  avg_frame_rate: "10/1",
  time_base: "1/10240",
  has_b_frames: 0,
  start_time: "0.000000",
  extradata_hash: "SHA256:video",
};
const audio = {
  codec_type: "audio",
  codec_name: "aac",
  sample_rate: "44100",
  channels: 1,
  start_time: "0.000000",
};
function metadata(streams: unknown[] = [video], duration = "3.000000"): string {
  return JSON.stringify({
    streams,
    format: { duration, start_time: "0.000000" },
  });
}

describe("FFmpeg editing modules", () => {
  const run = vi.mocked(runExecutable);
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "kuleshov-ffmpeg-unit-"));
    run.mockReset();
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("parses video and audio stream properties, falling back to the video duration", async () => {
    run.mockResolvedValueOnce(
      metadata([{ ...video, duration: "2.750000" }, audio], "N/A"),
    );
    const controller = new AbortController();
    await expect(
      inspectEditMedia("clip.mp4", { signal: controller.signal }),
    ).resolves.toMatchObject({
      durationSeconds: 2.75,
      startTime: 0,
      video,
      audio,
    });
    expect(run).toHaveBeenCalledWith(
      "ffprobe",
      expect.arrayContaining([
        "-show_streams",
        "-show_format",
        "-show_data_hash",
        "sha256",
        "-i",
        "clip.mp4",
      ]),
      { signal: controller.signal },
    );
  });

  it.each([
    { response: "not JSON", message: "Invalid ffprobe metadata" },
    { response: metadata([audio]), message: "No usable video stream" },
    {
      response: metadata([video], "N/A"),
      message: "Could not determine the video duration",
    },
  ])(
    "rejects invalid editing metadata with $message",
    async ({ response, message }) => {
      run.mockResolvedValueOnce(response);
      await expect(inspectEditMedia("clip.mp4")).rejects.toThrow(message);
    },
  );

  it("preserves the underlying error and gives install guidance for a missing probe", async () => {
    const error = Object.assign(new Error("spawn ffprobe ENOENT"), {
      code: "ENOENT",
    });
    run.mockRejectedValueOnce(error);
    await expect(inspectEditMedia("clip.mp4")).rejects.toMatchObject({
      name: "MediaEditError",
      message: expect.stringContaining("ffprobe is missing"),
      cause: error,
    });
  });

  it("requires every requested keyframe and ignores non-keyframe packets", async () => {
    const packets = JSON.stringify({
      packets: [
        { pts_time: "1.000000", flags: "K_" },
        { pts_time: "2.000000", flags: "__" },
        { pts_time: "3.000000", flags: "K_" },
        { pts_time: "N/A", flags: "K_" },
      ],
    });
    run.mockResolvedValue(packets);
    await expect(hasKeyframeBoundaries("clip.mp4", [1, 3])).resolves.toBe(true);
    await expect(hasKeyframeBoundaries("clip.mp4", [1, 2])).resolves.toBe(
      false,
    );
    await expect(hasKeyframeBoundaries("clip.mp4", [1.0005])).resolves.toBe(
      false,
    );
    expect(run).toHaveBeenCalledWith(
      "ffprobe",
      expect.arrayContaining([
        "-read_intervals",
        "0.900000%1.100000,2.900000%3.100000",
      ]),
      undefined,
    );
    expect(ffmpegTime(1.25)).toBe("1.250000");
  });

  it("chooses encoders for containers and rejects incompatible stream copy", () => {
    const info: EditMediaInfo = {
      durationSeconds: 3,
      startTime: 0,
      video,
      audio,
      streams: [video, audio],
    };
    expect(canCopyToOutput(info, "clip.MP4")).toBe(true);
    expect(canCopyToOutput(info, "clip.webm")).toBe(false);
    expect(
      canCopyToOutput(
        { ...info, video: { ...video, codec_name: "vp9" } },
        "clip.mov",
      ),
    ).toBe(false);
    expect(
      canCopyToOutput(
        {
          ...info,
          video: { ...video, codec_name: "rawvideo", pix_fmt: "rgb24" },
        },
        "clip.mkv",
      ),
    ).toBe(false);
    expect(encodingArgs("clip.mov")).toEqual(
      expect.arrayContaining(["libx264", "aac"]),
    );
    expect(encodingArgs("clip.webm")).toEqual(
      expect.arrayContaining(["libvpx-vp9", "libopus"]),
    );
    expect(encodingArgs("clip.avi")).toEqual(
      expect.arrayContaining(["mpeg4", "libmp3lame"]),
    );
  });

  it("copies aligned trim ranges and passes the requested duration to the streaming runner", async () => {
    const request = {
      input: "clip.mp4",
      output: "render.mp4",
      startSeconds: 1,
      endSeconds: 2,
    };
    run
      .mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(
        JSON.stringify({
          packets: [
            { pts_time: "1.000000", flags: "K_" },
            { pts_time: "2.000000", flags: "K_" },
          ],
        }),
      )
      .mockResolvedValueOnce("")
      .mockResolvedValueOnce(metadata([video], "1.000000"));
    const onProgress = vi.fn();
    await expect(trimVideo(request, { onProgress })).resolves.toMatchObject({
      mode: "copy",
    });
    expect(run).toHaveBeenCalledWith(
      "ffmpeg",
      expect.arrayContaining([
        "-n",
        "-ss",
        "1.000000",
        "-t",
        "1.000000",
        "-c",
        "copy",
        "render.mp4",
      ]),
      { onProgress, durationSeconds: 1 },
    );
  });

  it("re-encodes a partially trimmed audio clip without attempting keyframe copy", async () => {
    run
      .mockResolvedValueOnce(metadata([video, audio]))
      .mockResolvedValueOnce("")
      .mockResolvedValueOnce(metadata([video, audio], "1.500000"));
    await expect(
      trimVideo({
        input: "clip.mp4",
        output: "render.mp4",
        startSeconds: 0.25,
        endSeconds: 1.75,
      }),
    ).resolves.toMatchObject({ mode: "reencode" });
    const args = run.mock.calls[1]?.[1];
    expect(args).toEqual(
      expect.arrayContaining([
        "-ss",
        "0.250000",
        "-t",
        "1.500000",
        "-c:v",
        "libx264",
        "-c:a",
        "aac",
      ]),
    );
    expect(args?.join(" ")).toContain("trim=end=1.500000,setpts=PTS-STARTPTS");
    expect(
      run.mock.calls.some(([, args]) => args.includes("-show_packets")),
    ).toBe(false);
  });

  it("re-encodes a whole clip when the output container cannot copy its codec", async () => {
    run
      .mockResolvedValueOnce(metadata([{ ...video, codec_name: "vp9" }]))
      .mockResolvedValueOnce("")
      .mockResolvedValueOnce(metadata([{ ...video, codec_name: "h264" }]));
    await expect(
      trimVideo({
        input: "clip.webm",
        output: "render.mov",
        startSeconds: 0,
        endSeconds: 3,
      }),
    ).resolves.toMatchObject({ mode: "reencode" });
    expect(run.mock.calls[1]?.[1]).toEqual(
      expect.arrayContaining(["-c:v", "libx264"]),
    );
  });

  it("rejects an end time beyond the probe duration before rendering", async () => {
    run.mockResolvedValueOnce(metadata());
    await expect(
      trimVideo({
        input: "clip.mp4",
        output: "render.mp4",
        startSeconds: 0,
        endSeconds: 4,
      }),
    ).rejects.toBeInstanceOf(MediaEditError);
    expect(run).toHaveBeenCalledOnce();
  });

  it("copies matching streams in order using an escaped concat list and cleans the list afterward", async () => {
    const inputs = [
      join(directory, "one.mp4"),
      join(directory, "two's clip.mp4"),
    ];
    const output = join(directory, "render.mp4");
    let listFile = "";
    run
      .mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(metadata())
      .mockImplementationOnce(async (executable, args) => {
        expect(executable).toBe("ffmpeg");
        expect(args).toEqual(
          expect.arrayContaining([
            "-f",
            "concat",
            "-safe",
            "0",
            "-c",
            "copy",
            output,
          ]),
        );
        listFile = args[args.indexOf("-i") + 1] ?? "";
        const normalized = inputs.map((path) =>
          process.platform === "win32" ? path.replaceAll("\\", "/") : path,
        );
        expect(await readFile(listFile, "utf8")).toBe(
          normalized
            .map((path) => `file '${path.replaceAll("'", "'\\''")}'\n`)
            .join(""),
        );
        return "";
      })
      .mockResolvedValueOnce(metadata([video], "6.000000"));
    await expect(concatVideos({ inputs, output })).resolves.toMatchObject({
      mode: "copy",
    });
    expect(run.mock.calls[2]?.[2]).toEqual({ durationSeconds: 6 });
    await expect(access(listFile)).rejects.toThrow();
  });

  it("normalizes mismatched streams with even dimensions and silence for missing audio", async () => {
    run
      .mockResolvedValueOnce(
        metadata([
          {
            ...video,
            width: 161,
            height: 121,
            avg_frame_rate: "0/0",
            r_frame_rate: "25/1",
          },
        ]),
      )
      .mockResolvedValueOnce(
        metadata(
          [{ ...video, codec_name: "h264", width: 120, height: 160 }, audio],
          "2.000000",
        ),
      )
      .mockResolvedValueOnce("")
      .mockResolvedValueOnce(metadata([video, audio], "5.000000"));
    const output = join(directory, "render.mp4");
    const options = { signal: new AbortController().signal };
    await expect(
      concatVideos({ inputs: ["one.mp4", "two.mp4"], output }, options),
    ).resolves.toMatchObject({ mode: "normalize" });
    const args = run.mock.calls[2]?.[1] ?? [];
    const filter = args[args.indexOf("-filter_complex") + 1] ?? "";
    expect(filter).toContain("scale=162:122");
    expect(filter).toContain("fps=25/1");
    expect(filter).toContain(
      "anullsrc=r=48000:cl=stereo,atrim=duration=3.000000",
    );
    expect(filter).toContain("[1:a:0]aresample=48000");
    expect(filter).toContain("[v0][a0][v1][a1]concat=n=2:v=1:a=1");
    expect(args.slice(0, 6)).toEqual([
      "-hide_banner",
      "-n",
      "-i",
      "one.mp4",
      "-i",
      "two.mp4",
    ]);
    expect(run.mock.calls[2]?.[2]).toEqual({ ...options, durationSeconds: 5 });
  });

  it.each([
    { options: {}, size: "640:360", rate: "30000/1001" },
    { options: { fps: "29.97" }, size: "640:360", rate: "29.97" },
    {
      options: { resolution: { width: 320, height: 240 } },
      size: "320:240",
      rate: "30000/1001",
    },
  ])(
    "chooses resolution and rate independently with $options",
    async ({ options, size, rate }) => {
      run
        .mockResolvedValueOnce(metadata([{ ...video, avg_frame_rate: "0/0" }]))
        .mockResolvedValueOnce(
          metadata([
            { ...video, width: 640, height: 360, avg_frame_rate: "24/1" },
          ]),
        )
        .mockResolvedValueOnce(
          metadata([{ ...video, avg_frame_rate: "30000/1001" }]),
        )
        .mockResolvedValueOnce("")
        .mockResolvedValueOnce(metadata());
      await concatVideos({
        inputs: ["first.mp4", "largest.mp4", "fastest.mp4"],
        output: "out.mp4",
        ...options,
      });
      const args = run.mock.calls[3]?.[1] ?? [];
      const filter = args[args.indexOf("-filter_complex") + 1];
      expect(filter).toContain(`scale=${size}`);
      expect(filter).toContain(`fps=${rate},`);
    },
  );

  it("removes the concat list after a failed stream-copy invocation", async () => {
    let listFile = "";
    run
      .mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(metadata())
      .mockImplementationOnce(async (_executable, args) => {
        listFile = args[args.indexOf("-i") + 1] ?? "";
        expect(await readFile(listFile, "utf8")).toContain("one.mp4");
        throw new Error("ffmpeg interrupted");
      });
    await expect(
      concatVideos({
        inputs: ["one.mp4", "two.mp4"],
        output: join(directory, "render.mp4"),
      }),
    ).rejects.toThrow("ffmpeg interrupted");
    await expect(access(listFile)).rejects.toThrow();
  });
});
