# 008 · Prefer external installations and review every bundle

**Status** — Proposed for director review, 21 December 2026.

## Context

Operating systems, FFmpeg build options, model weights and third-party assets carry different installation and redistribution requirements.

## Decision

Detect existing capabilities first. Offer specific upstream installs with permission and a rollback plan. Initially distribute the CLI without media binaries or weights. Require an inventory, license review, notices and applicable source materials before bundling. See the [licensing checks](../ARCHITECTURE.md#7-distribution-and-licensing).

## Consequences and verification

Setup must test actual encoders and report missing capabilities. Verify a clean install, a repeated run and rollback on each supported OS. Review new component versions and public demo assets before release.
