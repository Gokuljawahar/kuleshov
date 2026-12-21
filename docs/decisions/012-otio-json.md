# 012 · Write OpenTimelineIO JSON directly in TypeScript

**Status** — Proposed for the January demo, 21 December 2026.

## Context

The first handoff only needs straight cuts and source references. A separate conversion runtime would add setup and failure modes.

## Decision

Use the [serialized OTIO schema](https://opentimelineio.readthedocs.io/en/latest/tutorials/otio-serialized-schema.html). Pin schema versions in a reference fixture. Write a timeline, stack, track, clips, external references and rational time ranges directly as JSON. Use original media and keep beat IDs in metadata. No Python adapter is required.

## Consequences and verification

Compare a two-clip fixture with a known-good document. Read back source positions, rates, duration and order. Escape paths with spaces and Unicode. Report unsupported effects. JSON validity alone cannot demonstrate editor import support.
