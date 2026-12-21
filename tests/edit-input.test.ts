import { describe, expect, it } from "vitest";
import { createToolRegistry } from "../src/commands/register-tools.js";
import {
  editText,
  filenameSchema,
  timeSchema,
} from "../src/commands/edit-input.js";
import {
  MediaCancelledError,
  throwIfMediaCancelled,
} from "../src/media/media-engine.js";

describe("editing input schemas and CLI arguments", () => {
  it.each([
    [0, 0],
    ["23.125", 23.125],
    [".5", 0.5],
    ["01:02:03.125", 3723.125],
  ])("parses %s into seconds", (input, expected) => {
    expect(timeSchema.parse(input)).toBe(expected);
  });
  it.each(["", "00:60:00", "00:00:60", "-1", "Infinity", "abc", -1])(
    "rejects invalid time %s",
    (input) => {
      expect(timeSchema.safeParse(input).success).toBe(false);
    },
  );

  it("preserves nonempty paths, including surrounding spaces", () => {
    expect(filenameSchema.parse(" clip.mp4 ")).toBe(" clip.mp4 ");
    expect(filenameSchema.safeParse("  ").success).toBe(false);
  });

  it("maps command positionals and options to validated tool inputs", () => {
    const registry = createToolRegistry();
    const trim = registry.get("trim");
    const input = trim.parseCliInput(["clip.mp4"], {
      start: "00:00:01.5",
      end: "2",
      force: true,
    });
    expect(trim.inputSchema.parse(input)).toEqual({
      input: "clip.mp4",
      start: 1.5,
      end: 2,
      force: true,
    });
    const concat = registry.get("concat");
    expect(
      concat.inputSchema.parse(
        concat.parseCliInput(["one.mp4", "two.mp4"], {}),
      ),
    ).toEqual({ inputs: ["one.mp4", "two.mp4"], force: false });
    expect(() =>
      concat.parseCliInput(["one.mp4", "two.mp4"], { start: "1" }),
    ).toThrow("Unknown option --start");
    expect(() =>
      registry.get("doctor").parseCliInput([], { force: true }),
    ).toThrow("Unknown option --force");
    expect(() => trim.parseCliInput(["clip.mp4"], { start: "1" })).toThrow(
      "requires --start and --end",
    );
  });

  it("renders a typed error on stderr and describes a successful edit", () => {
    expect(editText({ ok: false, error: "bad input" })).toEqual([
      { stream: "stderr", text: "bad input" },
    ]);
    expect(
      editText({
        ok: true,
        output: "renders/out.mp4",
        mode: "copy",
        reason: "verified keyframes",
      }),
    ).toEqual([
      { stream: "stdout", text: "Saved renders/out.mp4" },
      { stream: "stdout", text: "Mode: copy. verified keyframes" },
    ]);
  });

  it("preserves abort reasons in a typed media cancellation error", () => {
    const controller = new AbortController();
    const reason = new Error("stop");
    expect(() => throwIfMediaCancelled(controller.signal)).not.toThrow();
    controller.abort(reason);
    try {
      throwIfMediaCancelled(controller.signal);
      expect.unreachable("expected cancellation");
    } catch (error) {
      expect(error).toBeInstanceOf(MediaCancelledError);
      expect(error).toMatchObject({
        cause: reason,
        message: "Media operation cancelled.",
      });
    }
  });
});
