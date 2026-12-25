# Last crossing rehearsal · 24 December 2026

The brief was to tell the story of an evening train from the crossing keeper's point of view in one minute. The user delegated the footage and edit choices. The six original, silent, ten-minute animated sources depict a simulated camera at two frames per second. The same view returns after the train passes.

## Discovery and edit decisions

Five picks were written before indexing. Times are relative to the original file.

| Pick | In point | Reason |
| --- | --- | --- |
| Last light | 04:50 | Establish the crossing before anything moves. |
| Signal changes | 04:58 | The change to red announces the train. |
| Passing train | 05:00 | Show the cause of the signal. |
| Quiet platform | 05:00 | Give the viewer time to register the train's absence. |
| Open gate | 04:58 | End on the return to ordinary traffic. |

The top five covered the five intended sources. The passing train scored 9 and the other four scored 8. Each result covered an entire ten-minute shot. Source-level overlap was five out of five, but the ranking did not localize the five editorial moments. Source six was a repeated platform view. A keep tag protected the low-scoring quiet platform.

The chronological outline moves from dusk through the signal, train, pause and opening gate. The flashback alternative starts at the gate, returns to dusk and the signal, then ends on the empty platform. We used chronology to make the cause of the gate movement visible.

Each beat began at 12 seconds. Revision 2 removed two seconds from the passing train and added 48 master frames to the gate, leaving the quiet platform intact. Undo returned to revision 1. The master and both handoffs explicitly select revision 2.

## Local verification

- A fresh local clone with the candidate changes applied passed offline dependency installation, lint, typecheck, all 181 tests across 35 files, and build. The release tarball was packed from that build. All 14 MCP tool names and input schemas matched the CLI registry. Consent regression tests checked local-only, different recipient, matched recipient and attempted consent changes through MCP. The client name identifies the configured recipient and is self-reported.
- A separate eight-second synthetic variable-frame-rate clip carried a spoken cue generated with Sound. Local whisper.cpp recognized “The train has passed, the crossing gate is open.” Searching for “crossing” returned the clip. All 100 proxy video frame timestamps matched the original. A physical phone recording remains a field check.

- An isolated installation of the packaged CLI indexed the hour in 60.2 seconds including interruption after nine completed jobs and restart. Project metadata and cache occupied 2,042,921 bytes immediately after indexing. This low-frame-rate, silent workload does not measure phone-footage throughput.
- Compared the train proxy and original at 8, 301 and 595 seconds. Mean absolute RGB differences on the same 384×216 grid were 1.98, 2.25 and 2.00 on a 0–255 scale.
- Both previews last 60 seconds. The revised preview has 1,800 frames at 30 fps. The warm 1920×1080 H.264 master has 1,440 frames at 24 fps and a 60-second AAC track. The unconfirmed master request returned an estimate. All six original file hashes matched after rendering.
- The natural, warm and cool proofs use the same source frame at 301 seconds. They use the versioned FFmpeg filters in [looks.ts](../../src/media/looks.ts). No external LUT was used.
- OpenTimelineIO 0.18.1 read the OTIO file. The FCPXML file passed Apple's version 1.6 DTD using lxml. Both handoffs matched revision 2 for original URLs, all five source starts, cut order and 1,440 total frames. The export omits render-time grades, framing, stereo mixing and padding. Desktop editor import remains unverified.

## Rights, package and local evidence

All six story sources were drawn locally. They contain no camera footage of people, recorded speech, music or external stock assets. The graphics use system fonts rasterized into the frames. The separate speech fixture stayed outside the finished story.

The local package is `build/handoff/kuleshov-0.1.0.tgz`. Under `build/handoff/last-crossing/`, open `demo.mp4` for the narrated-by-captions walkthrough, `exports/last-crossing-v2.mp4` for the master, and `exports/plan-2.otio` or `exports/plan-2.fcpxml` for the cut list. The same folder holds both drafts, the two previews under `.kuleshov/previews/`, three still proofs under `proofs/`, and measurement and hash evidence in `verified.json`. These generated artifacts stay local.

The submission candidate awaits owner acceptance, official workshop stage labels and separate publication authorization.
