# agentcut

agentcut is a TypeScript CLI that wraps FFmpeg so coding agents such as Codex can edit videos through chat. Put your footage in a folder, run `agentcut init`, and ask your agent to do things such as trim the first ten seconds or join clips. The agent calls agentcut commands, which run FFmpeg safely and reproducibly.

The initial scaffold provides two commands to check your FFmpeg installation and index your footage. Editing commands are planned for subsequent milestones.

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
node /path/to/agentcut/dist/cli.js init --json
```

The CLI is also exposed as `agentcut` through the npm package's executable entry point. Once installed locally, use `npx agentcut doctor` and `npx agentcut init`.

`init` scans regular video files in the current directory, using supported video extensions such as MP4, MOV, MKV, AVI, and WebM. It writes `.agentcut/project.json` with the project name, creation date, and a sorted list of relative video paths, durations in seconds, resolutions in pixels, and codecs. Unavailable durations are represented by `null`. Rerun `init` to refresh the list while preserving the project's name and creation date. Unreadable or corrupt files are skipped and reported with their relative paths and reasons (in the `skipped` array when using `--json`). A completed scan succeeds even when files are skipped. Unexpected errors, such as a missing ffprobe executable, leave the previous manifest intact.

Both commands accept `--json` for a single machine-readable result on standard output, including errors. Failures exit with a nonzero status.

## Development

```sh
npm run dev -- doctor --json
npm run lint
npm run typecheck
npm test
npm run build
npm run format
```

The integration test generates its own two-second test video and skips if FFmpeg or ffprobe is missing.

## Build Challenge submission

- [ ] Public GitHub repository with visible, meaningful commits
- [x] Root AGENTS.md
- [ ] Evidence Pack covering all eight official lifecycle stages, with model and reasoning effort logged per task
- [ ] Live URL or runnable release
- [ ] Entry submitted through the Submit Your Build Google Form

Owner — Gokul Jawahar. GitHub username: [Gokuljawahar](https://github.com/Gokuljawahar).

Deadline — One month after the workshop date. Calendar date pending.

License — Pending owner selection.
