# Automate

## Task

Make verification repeatable and allow a coding agent to operate the editing tools through a project-scoped interface.

## Codex use

Codex added a GitHub Actions matrix for Windows, Ubuntu and macOS and applied the repository's TypeScript quality skill. The workflow installs FFmpeg, installs the locked npm dependencies, checks project documentation, and runs lint, typecheck, tests and build. Kuleshov exposes the shared registry over MCP with project consent, and CLI JSON output supports scripting.

## Outcome and verification

The application merge passed all three platform jobs. Generated integration fixtures exercise the real FFmpeg path. The rehearsal also verified index resumption and reuse of a completed encode after an interrupted render.

[Workflow](../../.github/workflows/ci.yml) ? [Passing matrix run](https://github.com/Gokuljawahar/kuleshov/actions/runs/52055297664) ? [TypeScript quality skill](../../.agents/skills/typescript-quality/SKILL.md) ? [Rehearsal](rehearsal.md)
