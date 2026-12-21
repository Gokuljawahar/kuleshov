# 007 · Make FCPXML the second export and defer EDL

**Status** — Proposed for the January demo, 21 December 2026.

## Context

The demo needs a handoff an editor can inspect. Every additional format creates another timing and compatibility test.

## Decision

After [OTIO](012-otio-json.md), write a straight-cut [FCPXML](https://developer.apple.com/documentation/professional-video-applications/fcpxml-reference) file from the same plan. Pin one supported XML version in the fixture. Map original media resources, ordered clips and fractional-second offsets. Defer CMX 3600 EDL.

## Consequences and verification

Validate against the chosen document type definition. Compare source ranges and duration with the OTIO fixture. Report omitted grades and unsupported audio features. Defer application-specific import claims until tested in each target editor.
