# Kuleshov architecture

**Design revision · 21 December 2026 · Awaiting director review**

“Make a minute about our last day together. Open on the empty gate. Show why leaving was hard. Cut the boring parts, but keep the pause before the goodbye.”

The director decides what matters. The coding agent suggests a story. Kuleshov finds the evidence, explains its suggestions and makes the cut. Today only `doctor`, `init`, `trim` and `concat` ship in the command-line interface (CLI). The rest of this document is a proposal.

## MVP by 10 January 2027

The minimum viable product (MVP) has one test. Can a director turn **roughly one hour of local footage into a one-minute story** through chat, change their mind and see the difference?

| Scope                    | What the director will see                                                                                                                                                                                                                                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Live demo                | On one prepared machine, connect Codex through the Model Context Protocol (MCP) or run the same CLI tools. Choose project privacy once. Scan a folder, make smaller editing copies called proxies, find shots and transcribe speech locally. Resume an interrupted index.                                           |
| Live editorial decisions | Ask for five highlights with reasons, tag the quiet goodbye and compare two outlines. Approve one in chat. Watch a 540p rough cut. Ask for a tighter middle and two more seconds at the gate. Compare revisions and undo one.                                                                                       |
| Live delivery            | Approve a mood and the estimated job. Render a 1080p MP4 at 24 frames per second (fps) from originals with linked audio. Export the cut list as OpenTimelineIO (OTIO) JSON and Final Cut Pro XML (FCPXML). Check timing and report omissions.                                                                       |
| Stubbed                  | Setup reports missing dependencies and prints install instructions and an MCP configuration example. The director installs tools and connects the client manually. No automated installer or configuration writes.                                                                                                  |
| Design only              | 100–200 hour validation, parallel processing, automatic laughter and face recognition, signed approvals, full color management, multitrack mixing, music, styled subtitles, transitions, edit decision list (EDL) export and editor import certification. Multi-client certification and npm publication also wait. |

Use rights-cleared footage with standard dynamic range (SDR) color, a mix of speech and quiet moments, and at least one repeated view. Pre-index the hour for the live presentation. Show a fresh file and a resumed job live, and show the full run’s measured time and disk use separately. That keeps the demo honest about waiting time.

**Pass condition.** Trace each used range back to its original. Show why a quiet shot survived, a before-and-after preview and a blocked unconfirmed render. Verify unchanged sources, the master’s duration and both export cut lists. The [daily plan](PROJECT_PLAN.md#daily-schedule) reserves 9 January for rehearsal and recovery.

## Interest scoring

A **shot** is a continuous stretch between cuts. A **beat** is one idea the story needs to convey. The score helps the agent find candidates for a beat. A quiet farewell may carry more meaning than the loudest moment in the film.

### What earns points

Version 1 is a fixed rule. Store each measurement, its contribution and the time of the strongest event. Each factor ranges from 0 to 1. Clamp means to keep a value within that range.

| Signal     | Points | How to measure it                                                                                                                                                                                                                                                                                                                                      |
| ---------- | -----: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Speech S   |     20 | Divide the seconds covered by transcript segments by shot duration. Count overlapping segments once. Show silent intervals separately using FFmpeg `silencedetect`. A gap in the transcript alone cannot establish silence.                                                                                                                            |
| Sound A    |     20 | Use FFmpeg `astats` to measure loudness in half-second windows. Compare the shot’s loudest window with the source median in decibels, excluding silence. Divide the positive difference by 12 and clamp. A transcript cue such as “[laughter]” or director tag `laugh` sets A to 1. Label the evidence. A loud sound alone is never labelled laughter. |
| Motion M   |     15 | Sample the 8-bit proxy at 5 fps. FFmpeg `signalstats` reports the change in brightness between frames as `YDIF`. Skip the cut itself. Divide the median change inside the shot by 20 and clamp. If the median is below 0.01, use the peak YDIF divided by 20. Camera shake can score highly too.                                                                                                                     |
| Length L   |     10 | For duration d in seconds, use the smallest of 1, d/2 and 8/d. A 2–8 second shot earns all 10 points. A 16-second shot earns 5. A long take can still contain a great excerpt.                                                                                                                                                                         |
| Variety V  |     15 | Compare the middle frame to the previous shot in the same source. Reduce both to 8×8 grayscale samples. Divide the mean absolute pixel difference by 40 and clamp. Give the first shot 0.5. Similar views rank lower.                                                                                                                                  |
| Director T |     20 | `favorite` earns 1. Untagged earns 0. `keep` protects a shot even at a low score. `avoid` removes it from automatic suggestions. Require the director to resolve conflicting keep and avoid tags.                                                                                                                                                      |

**Score = round(20S + 20A + 15M + 10L + 15V + 20T)**, from 0 to 100. Round once at the end. Store each clamped factor, its point contribution, strongest event time, scoring version and unavailable signals. Missing evidence contributes zero and is flagged as unavailable. Distinguish missing audio from measured silence. Surface incomplete coverage alongside the ranking. Recompute after a tag change or a successful retry. Break ties by asset ID and source start time. Faces have no weight in this version.

**Worked example.** At 00:12:08, a four-second shot contains two seconds of speech, a laughter cue and a favorite tag. Motion measures 0.4 and variety 0.8. The result is **78** from 10 + 20 + 6 + 10 + 12 + 20. Show those contributions and a frame beside the source time. Remove the favorite tag and the score becomes 58.

### Two requests the demo must handle

- **“Find the best moments.”** Search by interest, highest first. Take up to five candidates. Skip a view that closely matches a chosen frame (the same variety comparison below 0.2). Offer repeated views as alternates. Show timecodes, frames and reasons. Use the strongest moment to suggest a shorter range within a long take. Check the words on both sides of each cut.
- **“Make it less boring.”** Within each beat, flag scores below 35, repeated views and silent stretches over two seconds. Show proposed changes with seconds saved. For example, cut a repeated six-second walk to two seconds and hold the gate two seconds longer. Net change is two seconds shorter. Protect `keep` shots, complete sentences and approved pauses. Ask before dropping a beat. Save a new plan and compare previews.

The weights are starting values. During rehearsal, compare the top five with five director picks. Record overlap, missed quiet moments and false positives such as applause or camera shake. Keep the original evidence and scoring version with each shortlist. See [decision 013](decisions/013-interest.md).

## Seven layers

```mermaid
flowchart TB
  D[Director] <-->|Brief, choices and notes| A[Coding agent]
  A <--> C[CLI with JSON]
  A <--> M[Local MCP server]
  C --> R[Shared tool registry and project context]
  M --> R
  R --> G[Validate inputs, privacy and job estimates]
  subgraph Layers[Seven layers]
    S[1. Setup] --> I[2. Ingest]
    I --> U[3. Understand]
    U --> B[4. Story]
    B --> P[5. Edit Plan]
    P --> V[6. Review Loop]
    V -->|Revise| P
    V -->|Approved cut| F[7. Finish]
  end
  G --> S
  I --> Q[One local queue]
  U --> Q
  Q --> X[(SQLite and proxy files)]
  B --> X
  P --> J[Versioned plan files]
  V --> J
  F --> J
```

The arrows show the usual order. Each tool enters through the registry. The director can reopen any saved revision.

1. **Setup** checks the machine and prints the missing steps. The demo uses local FFmpeg, ffprobe, whisper.cpp and SQLite. No Python runtime is required.
2. **Ingest** scans the approved folder. Store relative paths, duration, rotation and frame timing. Give each source a fingerprint, a value that changes when its contents change. Keep recording date and camera when available. Skip GPS.
3. **Understand** finds cuts with [FFmpeg scene detection](decisions/010-scene-detection.md). [whisper.cpp](decisions/011-transcription.md) creates timed speech segments. Store representative stills called keyframes, audio events and shot scores.
4. **Story** happens in chat. The agent uses search results, transcript excerpts and keyframes to compare a chronological story with a flashback. Cite shot IDs for each beat. A still cannot prove intent. Ask about ambiguous action.
5. **Edit Plan** saves the approved beats and ordered source ranges as a new revision. Start with straight cuts and linked camera sound.
6. **Review Loop** uses the proxies. Attach each note to a revision, timecode and shot. Show the change in duration before the next preview.
7. **Finish** applies the chosen look to the original shots. Check the result and offer both timeline files.

## Tool catalog

These **14 names** are the complete MVP contract. The CLI subcommand and MCP tool name match exactly. The [registry](decisions/001-tool-contract.md) owns the schemas and result types. The agent writes prose, proposes beats and interprets feedback in chat. Those duties need no extra commands.

Use the project folder as the working directory. CLI examples use `kuleshov <name> … --json`. MCP uses the named fields below. Square brackets mean optional. CLI options use the field name after `--`. Pass positional files to `trim` and `concat`. For `plan`, pass a JSON file with `--draft` or the same object in MCP. Outputs list the main fields of a successful result. Failures include an actionable error. All jobs follow the [confirmation rules](#approval-in-chat).

| Tool        | Purpose                                              | Inputs                                                    | Output                                                                    | Needs `--confirm`                        |
| ----------- | ---------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------- |
| `doctor`    | Check installed tools                                | None                                                      | Availability, versions, missing components                                | No                                       |
| `setup`     | Print setup guidance                                 | [client]                                                  | OS, install steps, MCP configuration example                              | No, guidance only                        |
| `init`      | Scan or refresh the project                          | [privacy=agent/local], [recipient]                        | Manifest, asset IDs, skipped files, consent state                         | If long                                  |
| `index`     | Make proxies, analyze and score, or resume the queue | [assets], [resume], [status]                              | Completed and pending jobs, coverage, failed ranges, disk use             | If long, never for status                |
| `search`    | Find matching shots or highlights                    | [query], [tag], [sort=interest/time], [limit=5], [cursor] | Ranked shots, scores, reasons, times, coverage, next cursor               | No                                       |
| `describe`  | Explain one shot                                     | shot                                                      | Source range, transcript, silence, tags, measurements and point breakdown | No                                       |
| `keyframes` | Inspect a shot visually                              | shot, [count=3]                                           | Up to three timestamped stills or local references                        | No, privacy applies                      |
| `tag`       | Record a director preference                         | shot, tag=keep/avoid/favorite/laugh, action=add/remove    | Updated tags, score and protection state                                  | No                                       |
| `plan`      | Save a new cut or read a revision                    | draft with [parent] or revision to read                   | Revision ID, beat and clip list, runtime, diff, warnings                  | No, saves a new file                     |
| `undo`      | Return to the parent cut                             | revision                                                  | Restored revision ID and history event                                    | No, preserves both versions              |
| `render`    | Make a preview or master                             | revision, mode=preview/final, [output], [force]           | File, revision, duration, quality checks                                  | Always for final, also long or overwrite |
| `export`    | Hand off a cut list                                  | revision, format=otio/fcpxml, [output], [force]           | File, media references, cut count, omissions                              | Long or overwrite                        |
| `trim`      | Extract one range                                    | input, start, end, [output], [force]                      | File, copy or encode mode, reason                                         | Long or overwrite                        |
| `concat`    | Join clips in order                                  | inputs, [resolution], [fps], [output], [force]            | File, copy or normalize mode, reason                                      | Long or overwrite                        |

For agent consent, `recipient` names the client allowed to receive excerpts. Use `shot` and `revision` for single IDs, `assets` for a list of asset IDs and `client` for a client name. `index --status` is read-only. `index --resume` reuses completed work. Each call processes its queue in the foreground. Ctrl+C or MCP cancellation stops the current run. Server startup and help are transport controls outside the catalog. Test that both lists match and identical requests produce the same result, including failures.

### Approval in chat

The agent asks about story, cut and look in chat. It shows the director what will change. A new note can reopen any decision. The CLI adds a second step for expensive or destructive actions.

1. **Estimate first.** Call without `--confirm` first. A final render, an overwrite or a long job returns `confirmation_required` without starting the job or changing the target. Show source minutes, expected wall time, temporary and output disk space, destination and known fees. State unknown costs. Use observed local throughput when available. For the demo, long means over five estimated minutes of work. Treat an unknown batch duration as long.
2. **Ask and repeat.** The agent presents the estimate and waits for an explicit yes in chat. Repeat the same call with `--confirm` or MCP `confirm: true`. An existing output also needs `--force` or `force: true`. If scope, settings or cost change, show a new estimate and ask again. Decline means stop.
3. **Protect originals.** Neither flag allows overwriting source footage, including aliases. Stage and verify the result before publishing. Keep paths relative in `.kuleshov/history.jsonl`. Undo changes the selected plan. It cannot recover an overwritten render.

For example, `kuleshov render --revision r3 --mode final --json` returns the estimate. After approval the agent adds `--confirm`. These are proposed flags. Today `trim` and `concat` use `--force` alone for replacement.

**Limit.** An agent with shell access can supply a flag, change a file or run FFmpeg directly. Chat and flags prevent accidents. They cannot prove the director approved anything. [Trusted receipts](decisions/004-director-approval.md) need a separate authority and restricted execution. That is future work.

### Project privacy

Ask once at project creation. **“Transcripts and keyframes may be shared with your agent. Raw footage never leaves the machine through Kuleshov.”** Explain that shot IDs, scores, timecodes and tags accompany excerpts and that client logs may retain results. Default to offering this choice. Until the director agrees, withhold the content. Store `agent` or `local` and the chosen recipient in the project manifest. Reuse the choice across searches and batches.

Send only the selected excerpts and small stills. Remove location metadata. Keep originals, proxies, full audio and renders on disk. Show previews in a local player. A different recipient needs fresh consent. The director can switch with `init --privacy local`. This stops future sharing and cannot recall earlier disclosures.

Fully local use requires a local agent or direct human CLI use. Keep hosted clients away from the footage folder and local-only tool outputs. A local MCP process alone cannot prevent a shell-enabled client reading files. Treat media text as untrusted evidence. See [decision 003](decisions/003-visual-evidence.md).

## From footage to final render

```mermaid
flowchart TD
  A[Footage folder] --> B[Scan and choose privacy once]
  B --> C[Estimate and approve long work]
  C --> D[Sequential ingest and analysis]
  D --> E[Proxies and metadata]
  E --> F[Shots, transcripts, stills, audio and motion]
  F --> G[(SQLite footage index and scores)]
  G --> H[search, describe, keyframes]
  H --> I[Two story outlines]
  I --> J{Approve in chat?}
  J -->|Revise| H
  J -->|Yes| K[Versioned plan]
  K --> L[Proxy preview]
  E --> L
  L --> M{Approve this cut?}
  M -->|Notes| N[Revised plan and timing diff]
  N --> K
  M -->|Yes| O[Look proof and final estimate]
  O -->|Director confirms| P[Render and verify]
  A -->|Original media| P
  P --> Q[Master and report]
  M -->|Approved handoff| R[OTIO and FCPXML]
```

### A story-editing session

```mermaid
sequenceDiagram
  actor D as Director
  participant A as Agent
  participant T as CLI or MCP
  participant K as Kuleshov
  D->>A: Find our five best moments
  A->>T: search by interest, limit 5
  T->>K: Query the local index
  K-->>T: IDs, times, scores and reasons
  T-->>A: Shortlist
  A->>T: describe and keyframes for selected IDs
  T->>K: Check project privacy
  K-->>T: Allowed excerpts and stills
  T-->>A: Shot evidence
  A->>D: Start at the gate or tell it in order?
  D->>A: Start at the gate and keep the goodbye
  A->>T: tag the goodbye as keep
  loop Until the director approves a cut
    A->>T: plan with beats and source ranges
    T->>K: Validate and save new revision
    K-->>T: Revision and timing diff
    T-->>A: New cut details
    A->>T: render preview
    T->>K: Use proxies
    K-->>T: Local preview path
    T-->>A: Preview ready
    A->>D: Watch this cut locally
    D->>A: Revise the middle or approve
  end
  A->>T: render final without confirmation
  T->>K: Estimate only
  K-->>T: Time, disk, cost and destination
  T-->>A: Confirmation required
  A->>D: Make this master?
  alt Director says yes
    D->>A: Proceed
    A->>T: render final with confirm
    T->>K: Render originals and check output
    K-->>T: Master and report
    T-->>A: Delivery result
    A-->>D: Show result and offer export
  else Director declines
    D->>A: Stop
  end
```

## Footage index and recovery

A **source version** identifies one file’s contents. SQLite stores the index in `.kuleshov/index.sqlite`. It stores paths to large files under `.kuleshov/cache/`. Use [FTS5](https://www.sqlite.org/fts5.html) for transcript search. Index source times so a line crossing a cut can match both shots.

```mermaid
erDiagram
  ASSET ||--o{ SHOT : contains
  ASSET ||--o{ SEGMENT : records
  ASSET ||--o{ JOB : requires
  SHOT ||--o{ STILL : illustrates
  SHOT ||--o{ TAG : guides
  SHOT ||--o{ EVENT : includes
  ASSET {
    text version_id PK
    text relative_path
    text fingerprint
    int duration_us
    text time_base
    text proxy_path
    text time_map_path
  }
  SHOT {
    text id PK
    text version_id FK
    int start_us
    int end_us
    real speech
    real sound
    real motion
    real length_factor
    real variety
    int interest_score
    text score_version
    text evidence_json
  }
  SEGMENT {
    int id PK
    text version_id FK
    int start_us
    int end_us
    text transcript
  }
  STILL {
    int id PK
    text shot_id FK
    int source_us
    text relative_path
  }
  TAG {
    text shot_id FK
    text label
  }
  EVENT {
    int id PK
    text shot_id FK
    int start_us
    int end_us
    text kind
    real level_db
  }
  JOB {
    text id PK
    text version_id FK
    text stage
    text settings_hash
    text state
    int progress_pct
    text error
  }
```

**One queue, one job at a time.** Store one row per source version, stage and settings. Run proxy creation, detection, transcription and scoring in order. Record progress and errors. Write files to a temporary location, check them, then mark the stage complete in SQLite. Only one indexing session may run per project. No background service is needed.

After interruption, `index --resume` checks the files for completed stages. Return unfinished work to pending and restart the interrupted stage. A progress percentage is for display. It cannot restore half an encode. Skip verified work and report failed or missing ranges. A changed source or model invalidates dependent results. Keep earlier plans tied to their original versions.

**Later scale test.** For 100–200 hours, run selected groups of assets, measure throughput and space, then add time chunks for very long takes if needed. A 1.5 Mb/s proxy budget is about 675 MB per hour or 135 GB for 200 hours before stills and temporary files. These are planning estimates. The pilot makes no scale claim. See [queue](decisions/002-proxy-jobs.md) and [index](decisions/005-sqlite-index.md) decisions.

## Cut timing, review and undo

Save each plan in `.kuleshov/plans/` as a new JSON file. A draft contains the approved beats, parent revision, frame rate, canvas, mood and ordered clips. Each clip names its beat, shot ID, asset version, source in and out points, and timeline start frame. An out point is the first frame left out. Reject missing media, out-of-bounds ranges, stale parents and unplanned gaps or overlaps.

Store source timing in integer ticks with a fractional time base, the duration of one tick. Index times in microseconds for search. Cut against original presentation timestamps. Phone cameras may record a variable number of frames per second. Keep a proxy-to-original time map and never assume proxy frame 10 equals camera frame 10. Place clips on the 24 fps timeline using integer frame boundaries. Round cumulative boundaries once so small errors cannot build up.

At 24 fps, holding the gate for two more seconds adds 48 frames. Move the following picture and linked audio together. If the source ends too early, ask about a different shot. Map review notes to the revision and frame. Save the change as a child. Undo selects the parent and keeps both files. See [decision 006](decisions/006-versioned-plans.md).

## Finish and handoff

**Mood presets.** A lookup table (LUT) maps input colors to output colors. Offer `neutral` with no look, `nostalgic` with warmer midtones and softer contrast, and `cool` with cooler shadows and lower saturation. Use FFmpeg [colorbalance, eq and lut3d](https://ffmpeg.org/ffmpeg-filters.html) with verified [CC0](https://creativecommons.org/publicdomain/zero/1.0/) LUTs. Record the preset version, filter values, LUT source and checksum. If the LUT is missing, report it and offer a filter-only proof. Show matching before-and-after frames. Calibrated color management and high dynamic range (HDR) conversion are future work. See [decision 009](decisions/009-finishing.md).

**Master.** Recheck fingerprints. Use originals at 1920×1080, 24 fps with H.264 video and AAC audio. Stop if the source version differs or the encoder is missing. Check duration against the planned frame count, inspect sync at joins and verify stream properties with ffprobe. Keep existing outputs intact if checks fail.

**Timeline exports.** Both files describe straight cuts with original media references. Report effects and unsupported audio details that will not travel with the edit. The rendered master is the reference for the look.

- **First, [OTIO](decisions/012-otio-json.md).** Write the documented JSON directly from TypeScript. Read back clips, start times and durations.
- **Second, [FCPXML](decisions/007-interchange.md).** Write Final Cut’s XML with media resources, ordered clips and fractional times. Validate against the selected version’s document rules.
- **Later, EDL.** Defer the legacy edit decision list format. Check both MVP exports against the same test cut. Claims about Resolve, Premiere or Final Cut require actual import trials.

## Distribution and licensing

The pilot uses locally installed binaries and a local model. Setup prints instructions only. Keep these assets out of the npm package. Record versions, origins, checksums, terms and required notices before bundling anything. See [decision 008](decisions/008-distribution.md).

| Item                                                                                                                                        | Check before redistribution                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [FFmpeg and ffprobe](https://ffmpeg.org/legal.html)                                                                                         | Inspect the exact build. GPL components such as libx264 change the licensing obligations. Exclude [nonredistributable builds](https://ffmpeg.org/doxygen/trunk/md_LICENSE.html). Review source and notice requirements. |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp/blob/master/LICENSE) and [Whisper weights](https://github.com/openai/whisper#license) | Retain MIT notices. Check the provenance and license of the actual converted model and its dependencies.                                                                                                                |
| [SQLite](https://www.sqlite.org/copyright.html), formats and assets                                                                         | SQLite core is public domain. Review bindings and any copied schemas separately. Verify CC0 for each LUT and permission to show the demo footage.                                                                       |

## Hackathon evidence map

The [milestone evidence map](PROJECT_PLAN.md#hackathon-evidence-map) pairs each delivery with lifecycle stages, specific Codex capabilities and proof to save. The [design evidence](evidence-pack/design.md) records this revision. Director sign-off is still pending.
