# Kuleshov

Kuleshov is a TypeScript CLI that wraps FFmpeg so coding agents such as Codex can edit videos through chat. Put your footage in a folder, run `kuleshov init`, and ask your agent to do things such as trim the first ten seconds or join clips. The agent calls Kuleshov commands, which run FFmpeg safely and reproducibly.

The name comes from the Kuleshov effect. Change the shot next to a face and you can change what the audience thinks that person is feeling.

- `src/` contains the CLI, command implementations, and FFmpeg wrapper.
- `tests/` contains Vitest unit and integration tests.
- [Repository guidelines](AGENTS.md)
- [Project plan](docs/PROJECT_PLAN.md)
- [Codex Evidence Pack](docs/evidence-pack/README.md)

## Getting started

Install Node.js 20 or newer (20.19+ for development tooling) and ensure `ffmpeg` and `ffprobe` are available on PATH. Run these commands from a fresh checkout.

```sh
npm install
npm run build
node dist/cli.js doctor
```

Run the built CLI from the folder containing your footage, using the absolute path to `dist/cli.js` in this checkout.

```sh
node /path/to/kuleshov/dist/cli.js init --json
```

The npm package and command are both named `kuleshov`. After installing the package locally, run `npx kuleshov doctor` or `npx kuleshov init`. On first use, Kuleshov automatically renames the legacy project folder to `.kuleshov/`, preserving the manifest and converting recognized edit history paths relative to the current root. Open the project in its original location before moving it. If both folders exist, back them up and reconcile them before retrying.

`init` scans regular video files in the current directory, using supported video extensions such as MP4, MOV, MKV, AVI, and WebM. It writes `.kuleshov/project.json` with the project name, creation date, and a sorted list of relative video paths, durations in seconds, resolutions in pixels, and codecs. Unavailable durations are represented by `null`. Rerun `init` to refresh the list while preserving the project's name and creation date. Unreadable or corrupt files are skipped and reported with their relative paths and reasons (in the `skipped` array when using `--json`). A completed scan succeeds even when files are skipped. Unexpected errors, such as a missing ffprobe executable, leave the previous manifest intact.

All commands accept `--json` for a single machine-readable result on standard output, including errors. CLI exit code 0 indicates success (including an init scan that skips unreadable files). Exit code 1 indicates an unavailable dependency, invalid command or input, cancellation, or other execution failure. FFmpeg operations with a known input duration show an updating progress line on standard error in human mode. `--json` emits only the final result. Press Ctrl+C to cancel a running operation.

## Connect to Codex

Run `npm run build` in the Kuleshov checkout. Add this entry to
`~/.codex/config.toml`, adjusting the CLI path for your checkout and setting
`cwd` to the footage folder you want to edit.

```toml
[mcp_servers.kuleshov]
command = "node"
args = ["D:/codex_hackathon/dist/cli.js", "mcp"]
cwd = "D:/path/to/footage"
```

Open a new Codex session and ask it to call Kuleshov's `doctor` tool.
See the [Codex MCP configuration guide](https://developers.openai.com/codex/mcp/).

## Editing footage

```sh
kuleshov trim "first clip.mp4" --start 00:00:02.500 --end 10
kuleshov concat "first clip.mp4" "second clip.mp4" --output renders/joined.mp4 --json
kuleshov concat wide.mp4 detail.mp4 --resolution 1920x1080 --fps 30000/1001
```

Trim accepts non-negative seconds or `HH:MM:SS(.ms)`. The end time must be after the start and within the source duration. Cuts are accurate to the available video frame timestamps.

- **Stream copy** preserves the encoded streams when copying the entire clip into a compatible container, or when both partial-cut boundaries are verified keyframes (or the end is EOF) and packet timing is safe. Partial cuts with audio, B-frames, or nonzero start timestamps are re-encoded to avoid unsafe packet boundaries.
- **Re-encode** decodes and trims the requested range for other cuts. The result reports which mode was used and why.
- **Concat** joins clips in the supplied order using stream copy when their stream parameters and output container are compatible. For mixed streams, the clip with the most pixels sets the canvas (wider wins ties, dimensions round up to even). The highest reported average frame rate wins independently, using the nominal rate when needed and 30 fps if all rates are unknown. Scaling and padding fit each clip into that canvas with square pixels. Override either setting with `--resolution WIDTHxHEIGHT` (positive even dimensions) or `--fps` (positive integer, decimal or fraction). Either flag forces re-encoding. Upscaling and duplicating frames cannot recover missing detail. When any input contains audio, it normalizes audio to stereo at 48 kHz and supplies silence for clips with no audio.

The editing tools use the primary video and first audio stream. Re-encoded MP4/MOV/MKV outputs use H.264 and AAC. WebM uses VP9 and Opus, and AVI uses MPEG-4 and MP3.

Default renders are MP4 files under `renders/`, named for the input and trim range or the first concat input and clip count. `--output <file>` selects a different output path. An existing output requires `--force` to replace it. Selected inputs and indexed project footage are protected from overwrite, including file aliases. Successful edits append a JSON Lines record containing the timestamp, tool, input paths (and trim times if applicable), and final output path to `.kuleshov/history.jsonl`. History uses forward slashes and paths relative to the project root. Keep footage and renders inside the project when moving it. External files must stay in the same relative location and on the same volume as the project. CLI results still report the absolute output path.

## Architecture

```text
CLI (src/cli.ts) -> ToolRegistry (Zod input schemas)
                         |
                         v
                   Tool implementations
                    |                 |
                    v                 v
               MediaEngine      ProjectContext
                    |           (project paths, manifest,
                    v            progress, cancellation)
                FfmpegEngine           |
                    |                  v
           FFmpeg / ffprobe     staged renders + JSONL history
```

Each command implements the generic `Tool<Input, Result>` interface and registers its input schema, CLI arguments, and result presentation through `src/commands/register-tools.ts`. The registry validates inputs before invoking the tool. Tools depend on the `MediaEngine` interface, which the FFmpeg adapter implements. The streaming runner reports progress and supports cancellation. Editing utilities stage output, protect source files, publish the finished render, and append project history. The planned MCP server can use the same registry and tool execution path.

## Development

```sh
npm run dev -- doctor --json
npm run lint
npm run typecheck
npm test
npm run build
npm run format
```

The integration tests generate their own test footage and skip when the required FFmpeg executable is missing. Render tools can call the streaming runner with the input's `durationSeconds`, `context.execution` (progress callback and cancellation signal), and a configurable `timeoutMs`. FFmpeg defaults to no timeout and FFprobe defaults to 30 seconds. Set `timeoutMs: 0` to disable a timeout.

## Build Challenge submission

- [ ] Public GitHub repository with visible, meaningful commits
- [x] Root AGENTS.md
- [ ] Evidence Pack covering all eight official lifecycle stages, with model and reasoning effort logged per task
- [ ] Live URL or runnable release
- [ ] Entry submitted through the Submit Your Build Google Form

Owner — Gokul Jawahar. GitHub username: [Gokuljawahar](https://github.com/Gokuljawahar).

Deadline — One month after the workshop date. Calendar date pending.

License — Pending owner selection.
