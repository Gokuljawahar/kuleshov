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

The December 24 candidate was awaiting owner acceptance and workshop submission details at this rehearsal.

## December 26 candidate refresh

- The current package passed an independent offline installation and its installed CLI reported working FFmpeg, ffprobe and SQLite FTS5. Windows lint, typecheck, build and all 191 tests passed.
- A fresh project indexed the same six synthetic sources in 61.5 seconds, including interruption after nine completed jobs and resume. The index and cache occupied 2,042,923 bytes. All six source hashes matched after rendering.
- Revision 2 produced a 60-second preview and a 60-second warm master. The rehearsal exposed missing Rec.709 metadata after RGB grading on FFmpeg 9.1. The render graph now converts and tags the graded frames for limited-range Rec.709. An untagged-source regression test exercises the warm look.
- OpenTimelineIO 0.18.1 and the Apple FCPXML 1.6 DTD validation passed. Both exports matched five ordered clips, original file URLs, source starts and 1,440 frames. A two-second ffplay smoke test passed using headless SDL.
- The refreshed tarball is local at `build/handoff/current-candidate/kuleshov-0.1.0.tgz`. The refreshed master, timelines and JSON report are under `build/handoff/current-candidate/fresh-rehearsal/`. The original captioned demo remains at `build/handoff/last-crossing/demo.mp4`.

Camera-original rehearsal, interactive studio playback, editor imports, macOS CI for the current candidate and owner acceptance remain open.

## December 26 field test on NASA spacewalk footage

The source was a 64-minute, 15-second 640 × 360 VP9 transcode of NASA/Terry Virts spacewalk footage from Wikimedia Commons. The file page identifies the footage as U.S. public-domain NASA material. The local download is 343,991,730 bytes. The test used its picture and muted the source audio in the rendered cuts. [Source and license](https://commons.wikimedia.org/wiki/File:US-EVA30-Edited_RAW_XDCAM_720p.webm)

The agent reviewed timestamped stills spanning the recording and chose six ranges to tell a one-minute story about the view and work outside the station. Revision 1 follows the source order. Revision 2 opens at source time 43:00 and jumps back to 01:00 before progressing through the remaining selected ranges. The rendered titles identify the shift and credit the footage. The CLI saved both versions and required confirmation before replacing an unrendered active revision.

FFmpeg rendered both 540p previews at 30 fps and the 1080p master at 24 fps. Independent checks confirmed 1,800 frames in each preview and 1,440 frames in the master, all 60 seconds with a silent audio track and limited-range Rec.709 video. The source SHA-256 matched before and after the edits. OpenTimelineIO and Apple's FCPXML 1.6 DTD confirmed the media URL, cut order and frame count. The timeline files omit the baked titles and audio mutes.

The full proxy took 4 minutes 31 seconds on the Windows test host with an AMD Ryzen 7 8845HS. Shot detection took 40 seconds and returned 530 ranges. The longest detected range was 24 minutes and 6 seconds. The agent used visual review to select moments inside that range. The initial master was blocked by output color validation. Explicit frame color conversion and tagging at re-encode fixed the failure. Windows lint, typecheck, build and 192 tests passed after the fix, including a generated 60 fps VP9 regression fixture.

All eight indexing stages finished in 18 minutes 25 seconds while editing and verification ran on the same machine. The project metadata directory, including the previews, occupied 415,086,366 bytes. Local transcription produced 477 segments, whose accuracy was outside this picture-led test. The six editorial ranges used four distinct shot IDs. Ranked search returned none of those four in its top ten, which exposed a gap between the current interest score and source selection for this story. The CLI also returned an automatic one-minute suggestion for comparison.

The local files are in `build/field-tests/spacewalk/`. Open `exports/working-above-earth-v2.mp4` for the nonlinear master, `master-check.jpg` for review frames and `verification.json` for measurements. This recording tests real camera footage and nonlinear ordering from one source. A dialogue-led vlog, multicamera sync and feature-length delivery remain field checks.

## December 26 moment discovery and alternate-cut review

An isolated copy of the 64-minute NASA project backfilled 562 motion windows in 61.7 seconds by rerunning motion analysis from the existing proxy. Motion and loudness searches each returned eight timestamped ranges in separate eight-second buckets. The source SHA-256 still matched. This check verifies range localization. It does not measure whether a ranked result fits a creative brief.

The chronological and nonlinear cuts were saved as inactive revisions 3 and 4. Both previews rendered to 60 seconds and 1,800 frames, and revision 2 remained active. A generated-footage studio test exercised the review screen, rendered an alternate, checked its exact source and timeline changes, declined activation, and then approved the alternate while retaining the original plan. The studio test intercepted the ffplay launch.

## December 26 long-recording browsing check

The terminal studio can browse spoken words, speech excerpts, motion and audio by source and time section. The generated fixture exercised the Tamil word picker and checked the time and duration sent to the local player. A mocked multilingual transcription verified that resuming after a model change replaces prior transcript rows and their FTS5 entries. The fixture does not measure transcription accuracy on Tamil speech.

On the existing 64-minute NASA recording, three consecutive time-window requests with an eight-result limit each returned eight speech cues. The compiled CLI responses measured 1,380, 1,413 and 1,491 UTF-8 bytes. A ten-second shot evidence request returned 2,321 bytes. These measurements cover one fixture and exclude the surrounding agent prompt and tool protocol. Windows lint, typecheck, build and all 196 tests passed. The creator recordings and two-hour gameplay cut are pending field qualification.

## December 26 gameplay A/B benchmark

A single user-supplied 6:05:39 H.264/AAC gameplay recording was available. The independent edit used 95 visual samples, short local dialogue checks and a 37-block speech digest. It rendered at 58:58.021 from 31 source ranges. The Kuleshov-assisted edit used selected indexed audio peaks and preserved quieter story context. Registered trim and concat produced a 59:12.023 output from 30 source ranges. Both files have 854 × 480 video at 30 fps and AAC audio. The source hash matched afterward, and sample frames near the beginning, middle and end of each cut matched their planned source ranges.

The editorial checklist found 16 of 21 story anchors in the independent cut and 21 of 21 in the assisted cut. Twelve of the latter's ranges used ranked audio cues. The 78 audio cues alone were within 30 seconds of one checklist anchor and the 78 motion cues were within 30 seconds of three. Estimated dialogue-segment intersections at cut boundaries were 46 of 62 and 38 of 60 respectively. These checks describe this source and the selected story, with one editor and no blind comparison.

The standard proxy run was deliberately stopped at 14:35 while still transcoding. The new optional moment pass remuxed the compatible source in 1:34 and made audio evidence available at 6:43. The later system clock change invalidated its total elapsed time. The pass completed metadata, proxy, shots, audio and motion with no failures. It deferred keyframes, transcription and scoring to the full index. The live search first failed with a database lock. Search and shot details now read committed data without acquiring a writer lock, and the same live queries succeeded after that change. Lint, typecheck, build and 197 tests passed.

Twenty-six of the 30 selected passages crossed detected shot boundaries. A shot-bound plan would require 233 fragments, including six below the half-second minimum. The follow-up priorities are asset-based source ranges, dialogue-aware boundary suggestions, and coverage checks for protected story beats. The local report, scripts, videos and verification are under `build/field-tests/speed-ab/`. The six additional recordings are pending.

## December 26 continuous source ranges and dialogue review

The isolated gameplay benchmark saved all 30 passages of the 59:12 cut as 30 asset-version ranges and exported the same 30 entries to OTIO. A 60-second gameplay sample containing a detected cut rendered from one asset range. The previous full-length video stayed as the comparison reference.

The dialogue audit used 5,686 timed transcript segments from the independent benchmark. Of 60 boundaries, 44 were inside a transcript segment and nine lacked nearby transcript evidence. The review offered four nearby alternatives with the required padding. An isolated test plan applying those four reduced the count to 40 at a runtime of 59:11.810. This audit uses strict segment overlap, while the earlier comparison used a tolerance. The remaining cuts need editorial review. The original revision was preserved. The new CLI and terminal actions report suggestions without saving them.

Windows lint, typecheck, build and 199 tests passed. The sample, exported timeline and measured results are local under build/field-tests/speed-ab/range-benchmark/.

## December 26 protected passages and long-job recovery

Three source passages from the gameplay benchmark were marked as editorial setups or payoffs. The model-led plan omitted both hard-drive passages when evaluated against those marks. The assisted plan covered all three. Copying the assisted plan and shortening one passage produced a partial setup warning and saved an inactive draft. A generated-footage studio test also exercised adding protection and adjusting a single range without changing the active revision.

A separate 20:05 gameplay sample tested indexing interruption. Audio stopped after 600 seconds and motion stopped after 600.2 seconds. Searches returned committed results for each paused stage. Both resumed through 1,205.033 seconds. A generated fixture independently verified that completed speech is searchable and resumes from its checkpoint. Whole-source proxy and cut detection still precede this section work.

A real ten-minute preview was cancelled after its first of three segments. The retry reused that segment and rendered 600 seconds. Final assembly restarts on retry. The source-range review also fixed a stale-original path through existing proxies and added a regression that refuses publication when the original changes. Dialogue suggestions remain explicit draft edits.

Windows lint, typecheck, build and all 201 tests passed. Local verification is in build/field-tests/speed-ab/range-benchmark/story-review-verification.json, build/field-tests/speed-ab/recovery-benchmark/results.json and build/field-tests/speed-ab/recovery-benchmark/render-recovery.json.

## December 27 merged release candidate

Built from the source merged in [PR #1](https://github.com/Gokuljawahar/kuleshov/pull/1) at merge commit
`e0f422d`. The local package is `build/handoff/e0f422d/kuleshov-0.1.0.tgz`. From the repository root, install it
with `npm install -g ./build/handoff/e0f422d/kuleshov-0.1.0.tgz`, run `kuleshov doctor`, then run `kuleshov`
in an interactive terminal to open the studio.

The build and npm pack succeeded. An isolated offline installation ran the installed `kuleshov doctor --json`
successfully on Windows with FFmpeg 9.1, ffprobe, and SQLite FTS5. Windows and Ubuntu PR checks passed before merge. The macOS checks passed afterward, and
[main CI](https://github.com/Gokuljawahar/kuleshov/actions/runs/52055297664) passed on all three platforms. The previous
sections document the full footage rehearsals.

The [23-second studio walkthrough](https://github.com/Gokuljawahar/kuleshov/releases/tag/workshop-demo) uses excerpts from the installed Windows terminal session and the actual
synthetic preview. The session opened a six-source project, found timed motion ranges, compared revision 1 with
revision 2, and rendered the inactive revision 2 while revision 1 remained active. FFprobe verified the alternate
preview at 960 ? 540 and 60 seconds. The public walkthrough is silent and contains only synthetic media.

The [public workshop release](https://github.com/Gokuljawahar/kuleshov/releases/tag/v0.1.0-workshop) provides the tested tarball built from application merge `e0f422d`.
