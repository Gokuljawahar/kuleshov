# Repository Guidelines

## Project Structure

agentcut is a TypeScript CLI that lets coding agents edit video through FFmpeg. Keep the entry point in `src/cli.ts`, commands in `src/commands/`, FFmpeg and ffprobe wrappers in `src/ffmpeg/`, and tests in `tests/`. Build output goes in `dist/`. Milestones live in `docs/PROJECT_PLAN.md` and challenge evidence in `docs/evidence-pack/`. Keep footage, generated previews, `.agentcut/` project state, and credentials out of Git.

## Build, Test, and Development Commands

Use Node.js 20 or newer (20.19+ for development tooling), with FFmpeg and ffprobe on PATH. Run these commands from the repository root.

- `npm install` installs dependencies from the lockfile.
- `npm run dev -- doctor` runs the CLI directly from TypeScript.
- `npm run build` compiles the CLI to `dist/`.
- `node dist/cli.js doctor` runs the compiled CLI. In a footage folder, run `node /path/to/agentcut/dist/cli.js init --json`.
- `npm test` runs Vitest, including the generated-footage integration test when FFmpeg is installed.
- `npm run lint` runs ESLint, `npm run typecheck` checks TypeScript, and `npm run format` formats files using Prettier.

CI runs lint, typecheck, test, and build using these same commands. Keep these instructions current when adding tooling.

## Coding Style and Testing

Use strict TypeScript, ESM imports with `.js` extensions for local modules, two-space indentation, and descriptive camelCase names. Follow ESLint and Prettier. Use Vitest files named `*.test.ts` and name tests for the behavior they check, including failure cases. Mock external calls in unit tests and use generated footage in integration tests. Coverage thresholds are pending.

## Commits and Pull Requests

Use short, imperative commit subjects such as `Add input validation`. Keep commits focused on one change. In a pull request, explain the behavior change, list the checks you ran and their results, and link the related issue if one exists. Include screenshots for visible interface changes.

## Agent Startup and Evidence

Read this guide and the project plan at session start. Read and apply the mandatory [typescript-quality skill](.agents/skills/typescript-quality/SKILL.md) on every task in this repository. Every task must be logged in `docs/evidence-pack/model-effort-log.md` with its date, workshop stage, exact model, reasoning effort, rationale, and verification evidence. Obtain the model and reasoning effort from Codex `/status` or the current session's turn metadata before logging a task. Add stage outcomes to the matching Evidence Pack file once the official names are supplied. Workshop-specific startup steps are pending the workshop notes.
