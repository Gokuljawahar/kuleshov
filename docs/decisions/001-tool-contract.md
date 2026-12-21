# 001 · Share one catalog across CLI and MCP

**Status** — Proposed for the January demo, 21 December 2026.

## Context

The same cut should behave consistently whether an agent uses the terminal or a connected tool.

## Decision

The [14-tool catalog](../ARCHITECTURE.md#tool-catalog) is the complete January interface. Register each tool once. The CLI and local MCP server translate arguments, validate the same schema and use the same project context. Agent instructions describe the workflow.

## Consequences and verification

Compare discovery, success, failure and confirmation responses for every name. Setup only prints guidance. Codex is the demo client. Test other agent clients after the deadline.
