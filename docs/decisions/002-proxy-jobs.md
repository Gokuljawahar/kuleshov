# 002 · Resume one local queue at stage boundaries

**Status** — Proposed for the January demo, 21 December 2026.

## Context

An hour of analysis can outlast a chat session. Losing completed work makes the first edit expensive to repeat.

## Decision

Run one foreground queue per project. Store each file’s stages, settings, progress and result in SQLite. Verify files before marking a stage complete. Generate 540p proxies with a map to the original timestamps. Keep the final render tied to originals.

## Consequences and verification

Stop midway through file two. Resume with `index --resume`. File one should be reused. Only the unfinished stage restarts. A changed fingerprint invalidates dependent work. Defer parallel scheduling and long-take chunking until measured on larger projects.
