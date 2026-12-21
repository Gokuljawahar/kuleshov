# 010 · Find shot boundaries with FFmpeg

**Status** — Proposed for the January demo, 21 December 2026.

## Context

The pilot already needs FFmpeg for proxies. A separate Python scene detector adds another environment to install.

## Decision

Use FFmpeg’s [scdet filter](https://ffmpeg.org/ffmpeg-filters.html#scdet) on the proxy. Start at a threshold of 10. Map detected times back to source timestamps. Include the start and end of the take. Save the threshold and tool version. Use [signalstats](https://ffmpeg.org/ffmpeg-filters.html#signalstats) inside each shot for motion.

## Consequences and verification

Test hard cuts, a continuous take, a flash and a slow fade. A detector can miss a dissolve or mistake a flash for a cut. Let the director adjust ranges in the plan. Grouping shots into story beats stays with the agent.
