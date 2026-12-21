---
name: typescript-quality
description: Apply the mandatory agentcut TypeScript coding standards when planning, implementing, reviewing, or testing changes to the CLI, tools, and FFmpeg integrations.
---

# TypeScript Quality

Follow these standards for all agentcut development.

## Design

- Apply KISS, DRY, and YAGNI. Choose the simplest design that meets the current requirements. Avoid speculative abstractions. Extract genuinely duplicated logic on its second occurrence.
- Apply SOLID. Give each module one responsibility, keep interfaces focused, and depend on interfaces for tool dependencies. Implement new tools as classes that satisfy the shared tool interface. Register them through a shared tool registry so new tools can be added without editing a central switch.
- Use a design pattern only when it solves a concrete problem. Add a short comment naming the pattern and explaining why it is useful there.
- Keep files and functions small and focused. Use descriptive names, and remove dead code.

## TypeScript and input validation

- Keep TypeScript in strict mode and prohibit `any`. Use `unknown` for untrusted values and narrow them before use.
- Declare explicit return types on exported functions.
- Represent structured success and failure results with discriminated unions, including typed error variants.
- Validate all external input at the boundary using Zod or an equivalent runtime schema validator. This includes CLI arguments, configuration, project files, and external process output.

## Errors and CLI behavior

- Use typed error classes with actionable messages that identify the failure and, where possible, how to resolve it.
- Never swallow errors. Handle expected failures explicitly and propagate or report unexpected failures. Preserve the underlying cause when wrapping errors.
- Document CLI exit codes and maintain consistent mappings from failures to exit codes.

## Tests and verification

- Give every tool unit tests that mock FFmpeg and cover both success and failure behavior.
- Give every tool at least one real FFmpeg integration test using generated `testsrc` footage. Use temporary test files and clean them up after execution.
- Follow the repository's Vitest, ESLint, Prettier, and TypeScript conventions. Run the lint, typecheck, test, and build checks for code changes.
