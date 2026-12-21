# 006 · Use immutable story and timeline revisions

**Status** — Proposed for director review, 21 December 2026.

## Context

The director must be able to compare cuts, request a precise change and recover an earlier decision. Repeatedly editing rendered video would lose provenance and compound encoding losses.

## Decision

Store schema-versioned JSON revisions and parent IDs. Link each timeline clip to a beat, source version and half-open time range. Use rational time bases. Preview and final rendering consume the same plan with distinct media resolution policies. Undo moves the active head and records the event.

## Consequences and verification

Reject stale edits, flag orphaned notes and invalidate affected approvals. Test a two-second ripple edit, linked captions, undo and final frame alignment against variable-rate footage.
