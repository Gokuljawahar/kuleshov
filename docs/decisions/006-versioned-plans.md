# 006 · Preserve each approved cut

**Status** — Proposed for the January demo, 21 December 2026.

## Context

A note about a particular pause must remain meaningful after the next edit.

## Decision

Save a new JSON revision with a parent ID, approved beats, ordered clips, source versions and look settings. Use original timestamps for source cuts and integer frames for the timeline. Keep the out point exclusive. Undo selects a parent and records the event.

## Consequences and verification

Check a 48-frame extension, linked camera sound, revision comparison and undo. Reject stale parents. Compare a variable-rate phone clip with its proxy at the same presentation times. Undo cannot recover an overwritten master.
