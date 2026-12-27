# Sampled keyframes verification

Status on 27 December 2026: implemented and verified locally under the [frozen protocol](keyframe-sampling-proposal.md). The changes are awaiting PR approval and are not part of the public release.

## Local checks

The initial local feature verification passed Windows lint, typecheck, build, and 202 tests across 37 files. After splitting the integration and MCP consent cases by behavior, Windows lint, typecheck, build, and **209 tests across 37 files** passed at test-split commit `fbfa949ab706334006313233bb7cfaf36e3445f1`. The sampling integration test used irregular frame timestamps and a nonzero-start original. It independently probed the source and proxy timestamps, decoded the matching proxy frames, and compared their RGB output with the returned JPEGs. Assertions covered a narrow one-frame window, invalid range and count inputs, cache hits and repair, a changed original, a missing proxy, concurrent identical callers, writes from a second SQLite connection during FFmpeg, and cleanup after failure and cancellation. The MCP tests verified that a matching recipient could reach sample validation and other recipients could not. Existing midpoint and describe behavior passed in the full suite.

## Timing on a long recording

A 6:05:39 local gameplay recording was used only as a timing source. No story anchors or rankings were inspected or reported. Each of three disposable projects reused the previously indexed source and proxy, began with an empty sample cache, and requested 12 stills across the recording. Each immediately repeated the same request. Timing began after Node, project context, and the registry were initialized. Each call returned 12 stills.

| Trial | Cold extraction | Cached repeat |
| --- | ---: | ---: |
| 1 | 4.243 s | 12.42 ms |
| 2 | 4.156 s | 9.04 ms |
| 3 | 4.386 s | 7.69 ms |

All six measures passed the frozen limits of 10 seconds cold and 1 second cached. This measures the existing local proxy on this host. It excludes index creation and is not an estimate for other codecs or machines.

## Real Codex through MCP

A real authenticated Codex CLI session used a disposable NASA project with explicit consent for the Codex MCP client. Its first MCP call requested six samples across shot 311, from 1,212,694,753 to 2,658,956,160 microseconds. Codex opened all six with its image-view tool. It chose the third and fourth still times as zoom bounds, 1,815,313,405 to 2,056,354,192 microseconds, requested three new stills through MCP, and opened all three. The narrower request returned actual timestamps 1,855,486,869, 1,935,833,798 and 2,016,180,727 microseconds. This demonstrates the tool workflow and does not establish that a person made a better edit. The raw acceptance transcript remains local.

## Limits

A request is capped at 12 and may return fewer stills when bins lack decoded frames. Long seeks depend on the proxy's decoder and keyframe structure. The file cache has manual cleanup instructions and no automatic eviction. Concurrent cold requests can do duplicate extraction work, but only complete results are published. Three-platform CI, formal PR review, and human editorial testing remain pending.
