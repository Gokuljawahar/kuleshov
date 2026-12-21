# Repository Guidelines

## Project Structure

Video Edit CLI is a planned general-purpose AI editor for turning a folder of footage and an editing brief into a rendered video. Keep implementation in `src/`, tests in `tests/`, milestones in `docs/PROJECT_PLAN.md`, and challenge evidence in `docs/evidence-pack/`. Keep footage, generated previews, and credentials out of Git.

## Build, Test, and Development Commands

When adding tooling, document the exact commands to install dependencies, run locally, build, and test. Note the required runtime version and any setup needed to run the commands from a fresh checkout. Use the same test command locally and in continuous integration once CI is configured.

## Coding Style and Testing

Follow the conventions of the chosen language and use the project's formatter and linter once configured. Keep names descriptive and consistent with nearby files. Add regression tests for behavior changes where practical. Name each test for the behavior it checks, including failure cases that callers need to handle. Document the test runner and any coverage threshold when configured.

## Commits and Pull Requests

Use short, imperative commit subjects such as `Add input validation`. Keep commits focused on one change. In a pull request, explain the behavior change, list the checks you ran and their results, and link the related issue if one exists. Include screenshots for visible interface changes.

## Agent Startup and Evidence

Read this guide and the project plan at session start. Log each task's workshop stage, model, reasoning effort, rationale, and evidence in `docs/evidence-pack/model-effort-log.md`. Mark unavailable metadata as unknown. Add stage outcomes to the matching Evidence Pack file once the official names are supplied. Workshop-specific startup steps are pending the workshop notes.
