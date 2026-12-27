# Repository Guidelines

## Project Structure

Kuleshov is a TypeScript CLI that lets coding agents edit video through FFmpeg.

- `src/cli.ts` and `src/cli/` parse registered command arguments, run tools, and present progress and results.
- `src/tools/` defines the typed `Tool` interface and `ToolRegistry`. Register tools through `src/commands/register-tools.ts` with Zod schemas and CLI presentation metadata.
- `src/commands/` contains the doctor, init, trim, and concat tools. Each depends on `MediaEngine` from `src/media/`. Implement concrete FFmpeg and ffprobe operations in `src/ffmpeg/`.
- `src/project/` manages per-invocation `ProjectContext`, manifest loading, staged output publication, source-file protections, and edit history.
- `tests/` contains unit tests and generated-footage integration tests. Build output goes in `dist/`.

The execution flow is CLI → ToolRegistry → Tool → MediaEngine → FfmpegEngine → FFmpeg/ffprobe. Pass project state and execution options through ProjectContext. Stage edits before publishing them and record successful operations in `.kuleshov/history.jsonl` with project-relative, forward-slash paths. Never overwrite selected or indexed source footage.

Milestones live in `docs/PROJECT_PLAN.md` and challenge evidence in `docs/evidence-pack/`. Keep footage, generated renders, `.kuleshov/` project state, and credentials out of Git.

## Build, Test, and Development Commands

Use Node.js 22.13 or newer, with FFmpeg and ffprobe on PATH. Run these commands from the repository root.

- `npm install` installs dependencies from the lockfile.
- `npm start` opens the terminal editing studio. The installed `kuleshov` entry point also opens the studio with no arguments in an interactive terminal. The studio uses the existing tool registry and starts Codex with a project-scoped MCP connection.
- `npm run dev -- doctor` runs the CLI directly from TypeScript.
- `npm run build` compiles the CLI to `dist/`.
- `node dist/cli.js doctor` runs the compiled CLI. In a footage folder, run `node /path/to/kuleshov/dist/cli.js init --json`.
- From a footage folder, run `node /path/to/kuleshov/dist/cli.js trim "clip.mp4" --start 00:00:01 --end 5 --json` or `node /path/to/kuleshov/dist/cli.js concat "clip1.mp4" "clip2.mp4" --output renders/joined.mp4 --json`. Concat uses the largest input by pixel count and the highest frame rate. Override either with `--resolution 1920x1080` or `--fps 24`. Renders default to `renders/`, and existing outputs require `--force`.
- `npm test` runs Vitest, including real FFmpeg/ffprobe integration tests that generate footage and verify trim and concat output durations when the executables are installed.
- `npm run lint` runs ESLint, `npm run typecheck` checks TypeScript, and `npm run format` formats files using Prettier.

CI runs lint, typecheck, test, and build on Windows, Linux, and macOS using these same commands. Keep these instructions current when adding tooling.

## Coding Style and Testing

Use strict TypeScript, ESM imports with `.js` extensions for local modules, two-space indentation, and descriptive camelCase names. Follow ESLint and Prettier. Use Vitest files named `*.test.ts` and name tests for the behavior they check, including failure cases. Mock external calls in unit tests and use generated footage in integration tests. Coverage thresholds are pending.

## Commits and Pull Requests

Use short, imperative commit subjects such as `Add input validation`. Keep commits focused on one change. In a pull request, explain the behavior change, list the checks you ran and their results, and link the related issue if one exists. Include screenshots for visible interface changes.

## Agent Startup and Evidence

Read this guide and the project plan at session start. Read and apply the mandatory [typescript-quality skill](.agents/skills/typescript-quality/SKILL.md) on every task in this repository. Every task must be logged in `docs/evidence-pack/model-effort-log.md` with its date, workshop stage, exact model, reasoning effort, rationale, and verification evidence. Obtain the model and reasoning effort from Codex `/status` or the current session's turn metadata before logging a task. Use the official stage names in the evidence index.

## Challenge rubric

Follow the [challenge rubric](docs/evidence-pack/RUBRIC.md) for remaining challenge work.

- Before a task, name the official stage and criterion it supports.
- Choose a model and reasoning effort that fit the task, and say why.
- After a task, update the official stage page and model-effort log with verified evidence.
- Run the [challenge-score skill](.agents/skills/challenge-score/SKILL.md) after each milestone and before a release.
- Add features only when they help Kuleshov's users.
