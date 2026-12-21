# 009 · Offer three reviewable mood presets

**Status** — Proposed for the January demo, 21 December 2026.

## Context

A request for a nostalgic look needs a quick visual comparison the director can approve.

## Decision

Offer neutral, nostalgic and cool looks on SDR footage. Use FFmpeg color filters and [CC0](https://creativecommons.org/publicdomain/zero/1.0/) lookup tables. Keep the LUT’s source, license evidence, checksum, preset version and filter settings with the cut. Offer a disclosed filter-only proof if an asset is unavailable.

## Consequences and verification

Compare the same frame before and after. Confirm the selected look in chat and check a frame from the master. Leave calibrated monitoring, HDR conversion and advanced audio finishing for later.
