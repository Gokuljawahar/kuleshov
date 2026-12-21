# 008 · Keep the demo installation manual

**Status** — Proposed for the January demo, 21 December 2026.

## Context

Installing encoders and models automatically adds operating-system and licensing work to a short build.

## Decision

Use installed executables and a local model. Setup prints version checks, missing steps and a configuration example. No downloads or machine changes. Follow the [licensing checklist](../ARCHITECTURE.md#distribution-and-licensing) before proposing a bundle.

## Consequences and verification

Rehearse setup on the demo machine. Check a missing encoder, unavailable model and missing LUT. Record sources and notices. OS-wide installation, dependency bundling and npm publication remain future work.
