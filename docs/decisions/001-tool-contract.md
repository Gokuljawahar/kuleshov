# 001 · Share the registry between CLI and MCP

**Status** — Proposed for director review, 21 December 2026.

## Context

The existing tools validate typed input and operate on an explicit project context. A second implementation for each agent would make the same edit behave differently across clients.

## Decision

Keep ToolRegistry as the entry point. CLI and local MCP adapters translate requests and results. Both invoke the same authorization checks, tool classes and media engine. Setup detects capabilities, presents reversible configuration changes and leaves CLI access available when MCP is missing.

## Consequences and verification

Transport-specific progress and cancellation need adapter tests. Run the same valid and invalid fixtures through both adapters and compare results, side effects and errors.
