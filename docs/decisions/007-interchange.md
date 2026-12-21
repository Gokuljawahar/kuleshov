# 007 · Export from the approved plan with a loss report

**Status** — Proposed for director review, 21 December 2026.

## Context

Editors may need a timeline in another application. The interchange formats differ in how they represent tracks, effects, rates and media references.

## Decision

Use an adapter per target. Start with OpenTimelineIO for structured timelines, a versioned FCPXML mapping for Final Cut Pro and a cuts-only CMX 3600 EDL profile. Export source references and a relink map. List losses and require explicit consent to bake or omit unsupported features.

## Consequences and verification

Each profile needs its own fixtures, read-back checks and editor import trials. A successful file write alone does not establish compatibility. Keep the approved plan authoritative.
