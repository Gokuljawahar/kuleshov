# Test

## Task

Verify the real-media workflow and the packaged CLI on the supported platforms.

## Codex use

Codex ran lint, type checks, tests, builds, generated-footage fixtures, and interrupted media jobs. It used GitHub logs to fix platform-specific failures.

## Outcome and verification

The merged Windows, Ubuntu, and macOS CI jobs passed. The rehearsal checked output duration, frame counts, source hashes, and checkpoint recovery.

[Main CI](https://github.com/Gokuljawahar/kuleshov/actions/runs/52055297664) · [Rehearsal](rehearsal.md) · [Model and effort log](model-effort-log.md)

[Motion spread experiment and index-checksum verification](motion-spread-result.md). Spread is excluded from the candidate.

[Local sampled keyframe verification](keyframe-sampling-verification.md) documents timestamp, locking, cache, timing and real MCP checks for the feature branch.
