# 002 · Process footage in resumable batches

**Status** — Proposed for director review, 21 December 2026.

## Context

A full-library scan or transcode can outlive a chat session. A failed job halfway through a 200-hour project must preserve useful work.

## Decision

Use leased local jobs keyed by source version, interval, stage, settings and tool version. Generate smaller proxies with timestamp maps. Keep verified artifacts and checkpoint each bounded chunk. Final renders always resolve originals.

## Consequences and verification

The cache needs disk quotas and reconciliation after interruption. Test cancellation, stale leases, changed input, insufficient space and boundary deduplication. Measure throughput on the one-hour pilot before estimating a larger run.
