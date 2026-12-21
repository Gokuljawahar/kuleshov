# 013 · Explain why each shot made the shortlist

**Status** — Proposed for the January demo, 21 December 2026.

## Context

A loud shot may distract from a quiet goodbye. A director needs to see what a suggestion is based on and be able to change it.

## Decision

Use the [six weighted signals](../ARCHITECTURE.md#interest-scoring). Store raw measurements, availability, points and version. Show the breakdown and source time. Deduplicate similar views in the shortlist. Keep director protection separate from ranking. The agent proposes changes for each beat.

## Consequences and verification

Verify the 78-point worked example, missing audio, repeated frames, a false loudness cue and a protected quiet shot. Compare top-five results with director picks before tuning. Add face recognition only after a later privacy review.
