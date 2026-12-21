# 005 · Store searchable evidence beside the project

**Status** — Proposed for the January demo, 21 December 2026.

## Context

A sentence can span several shots. A plain file list cannot tell the director which images and sound coincide.

## Decision

Use one local SQLite database with foreign keys, indexed time ranges and [FTS5](https://www.sqlite.org/fts5.html) for text. Join speech to shots by time overlap. Keep tags, signal values, scoring version and queue state in the database. Store media as relative file references. Save plans separately.

## Consequences and verification

Check that a sentence crossing a cut matches both shots. Preserve director tags during analysis retries. Test incomplete coverage and a moved folder. Leave shared network editing for later.
