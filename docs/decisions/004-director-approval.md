# 004 · Ask in chat and confirm costly actions

**Status** — Proposed for the January demo, 21 December 2026.

## Context

A director should understand the cost and consequence before work begins. A coding agent can edit ordinary project files.

## Decision

Approve beats, revisions and the look in chat. Request an estimate before final renders, overwrites and jobs over five estimated minutes. Treat unknown batch duration as long. Require `--confirm` or MCP `confirm: true` to proceed. Overwrites also require `--force`. Source protection always applies.

## Consequences and verification

Test a refusal, a missing flag, both overwrite flags and a source alias. Shell access lets an agent supply flags or bypass the CLI. Future signed receipts would require an independent trusted reviewer, protected keys and execution isolated from that shell.
