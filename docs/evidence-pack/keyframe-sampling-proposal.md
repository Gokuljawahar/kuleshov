# Proposed bounded keyframe sampling

Status: proposed on 27 December 2026. Implementation awaits approval.

## Interface

Keep `keyframes --shot ID` and its existing midpoint path response. Sampling opts in with `--count N` on a shot, or with a pair of `--start-us` and `--end-us` bounds. A shot request may narrow its indexed range. To scan across cuts, use `--file PATH --start-us N --end-us N` instead of a shot. Resolve a project-relative file to its latest indexed asset version. Reject ambiguous selectors, incomplete or out-of-bounds ranges, and noninteger or out-of-range counts. Treat ranges as half-open source-relative intervals. Default to six stills in sampling mode; maximum 12. The range may span the entire indexed source.

Return the resolved range and chronological samples of `{path, sourceTimeUs}`. Include a short explanation if the source has fewer distinct in-range frames than requested. If there are no in-range frames, return an actionable error. The legacy midpoint response remains unchanged.

## Extraction and cache

Divide the requested interval into equal bins, reducing the bin count if the range has fewer whole microseconds than the requested count. Seek to each bin's midpoint in the seekable proxy and choose the first decoded frame at or after it inside the bin. If there is no such frame, try the first decoded frame from the bin start. Omit empty bins. Keep a bounded seek per attempt. Return timestamps obtained from the exact frame written by FFmpeg, with its presentation time converted to the indexed source timeline. Keep that time separate from the target midpoint and do not estimate it from frame rate. Verify the origin mapping on nonzero-start and variable-frame-rate fixtures. If the mapping cannot be established, fail with an actionable error.

Reuse the FFmpeg runner, proxy lookup, existing source fingerprint checks and staged JPEG artifact handling. Keep sampled stills separate from the legacy midpoint cache. Cache a completed request by indexed asset version, source fingerprint and file stamp, proxy identity and file stamp, range, count, and sampling version. Store the actual timestamps and paths with the cached result. Verify the proxy is present before serving a hit. Reject stale shot IDs and changed originals with instructions to re-index. Recheck source and proxy identity before publishing fresh samples. A partial or cancelled extraction must not publish a reusable cached result. The original is only read for verification and is never written.

Keep the same MCP tool name and excerpt-access flag. A matching recipient and agent consent are required before returning paths or timestamps. Local CLI rules remain the same. Missing or stale proxies should name the problem and direct the user to `kuleshov index --resume` or, for changed originals, `kuleshov init` followed by indexing.

## Rejected alternative

A single full-range FFmpeg contact sheet is convenient to view but may decode an entire long take, makes individual timestamps and cache reuse harder, and adds a second output format. Bounded stills let callers inspect individual frames and request a narrower range using the same tool.

## Acceptance fixed before coding

| Check | Pass condition |
| --- | --- |
| Legacy | Existing CLI and MCP shot-only request and its midpoint cache behavior are unchanged. |
| Timestamp accuracy | Independently probe presentation timestamps and the source-to-proxy timeline. Every returned time matches the selected frame to microsecond rounding, lies inside the requested range, and is paired with the JPEG for that frame. Include nonzero-start media. |
| Range and cap | Both selectors work. Shot requests cannot extend beyond their shots. File ranges can cross cuts. Reject reversed or empty bounds, partial bounds, unknown files or shots, stale shot versions, and count 0 or 13. At most 12 stills and no out-of-range frames. |
| Short and long takes | A very short take or sparse range returns only distinct in-range frames, possibly fewer than requested. A long single take produces frames across its bins and a narrow follow-up range can zoom in. |
| Variable frame rate | Generate irregular timestamps with a gap that triggers the fallback, compare emitted timestamps to ffprobe values, and check the extracted images against known fixture frames. |
| Cache and originals | Identical valid requests reuse the cached paths and times with no second extraction. Missing cache files are rebuilt. Changed original or proxy identity cannot serve stale stills. Re-indexing a changed source uses a new cache identity. Original SHA-256 stays unchanged. |
| Consent and errors | Unconsented or mismatched MCP clients receive neither preview paths nor timestamps. The configured recipient succeeds. Missing or stale proxy and untrustworthy timing data return clear recovery instructions. |
| Real recording timing | Use an independent, rights-cleared real recording at least 30 minutes long, separate from NASA and the gameplay holdout. On this machine, capture three cold requests and three warm repeats for 12 stills across the full recording. Record all elapsed times, proxy properties, frame count and sample timestamps. Target every cold request within 30 seconds and every warm request within 2 seconds after indexing. If no eligible recording is available, leave this check open. |

NASA may demonstrate scanning and zooming after the tests. It is not a generalization fixture or evidence of better edits. An editorial claim needs an actual person to test the workflow.
