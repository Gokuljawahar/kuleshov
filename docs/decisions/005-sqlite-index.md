# 005 · Keep a project-local SQLite footage index

**Status** — Proposed for director review, 21 December 2026.

## Context

Queries need to combine text, scene boundaries, overlapping time ranges, media versions and job status. Scanning a growing manifest on every request would repeat work.

## Decision

Use SQLite with foreign keys, interval indexes, FTS5 and serialized writes. Store artifact references in the database and large media files in a disposable cache. Keep authored revisions and review records separate from rebuildable analysis.

## Consequences and verification

Verify FTS5 availability and back up before schema upgrades. Test range queries across cuts, recovery after a failed write and index rebuilds that preserve the original editorial references. Shared multi-writer network storage is outside the pilot.
