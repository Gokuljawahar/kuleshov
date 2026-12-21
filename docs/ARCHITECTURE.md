# Kuleshov architecture

**Proposed for director review · 21 December 2026**

A director asks, “Make a minute about our last day together. Start with the empty gate, then show why leaving was hard.” The agent finds the gate, the laughter and the goodbye in the footage. It offers two openings with source timecodes. The director chooses one, watches a rough cut and asks for a longer pause. Kuleshov should be able to explain every cut, reproduce the approved version and return to an earlier one.

**What works today.** The TypeScript CLI exposes `doctor`, `init`, `trim` and `concat` through a typed registry. It uses FFmpeg and ffprobe, a project manifest, staged renders and an edit log. Everything below describes a proposed design. Tool names in the diagrams illustrate contracts. MCP, analysis, approval enforcement, timeline rendering and interchange are future work.

**Review target.** Demonstrate the full conversation on roughly one hour of footage. Design for 100–200 hours through incremental indexing, bounded queries and resumable jobs. A one-hour demo cannot establish performance at that scale.

## 1. Who does what

The director owns editorial decisions. The coding agent interprets the brief and proposes changes. Kuleshov owns media access, validation, estimates, execution and project state. CLI and MCP share [one tool contract](decisions/001-tool-contract.md). Agent instructions explain the workflow and how to ask for approval.

```mermaid
flowchart TB
  D[Director] <-->|Brief, options, decisions| A[Coding agent]
  A <-->|JSON| C[CLI]
  A <-->|Tool calls| M[Local MCP server]
  C --> R[ToolRegistry and ProjectContext]
  M --> R
  R --> G[Validation, estimates and approval checks]
  subgraph layers[Seven layers]
    direction TB
    S[1. Setup] --> I[2. Ingest]
    I --> U[3. Understand]
    U --> B[4. Story]
    B --> P[5. Edit Plan]
    P --> V[6. Review Loop]
    V -->|Notes| P
    V -->|Approved cut| F[7. Finish]
  end
  G --> S
  G --> B
  G --> V
  I --> W[Local media and analysis workers]
  U --> W
  V --> W
  F --> W
  W --> X[(Project index and artifact files)]
  P --> X
  B --> X
```

The arrows inside the layers show dependencies. Every invoked tool passes through the same checks, including a resumed job or a direct tool call.

| Layer          | Responsibility                                                                                                                                                                       | Result the director can inspect                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| 1. Setup       | Detect OS, architecture, executables, encoders, free space and installed agent CLIs. Propose a scoped install and configuration diff for Codex, Claude Code, Kiro CLI or Gemini CLI. | Capability report, exact changes and rollback instructions      |
| 2. Ingest      | Scan approved roots read-only, identify sources, probe streams, capture date, camera and optional GPS, then queue proxies.                                                           | Inventory, skipped files, missing metadata and estimates        |
| 3. Understand  | Detect shots, group scenes, align speech and audio events, extract keyframes and build search entries.                                                                               | Searchable evidence with source ranges, confidence and coverage |
| 4. Story       | The agent compares candidate structures, cites shots for each beat and flags missing coverage.                                                                                       | Editable outline with alternatives and a duration budget        |
| 5. Edit Plan   | Resolve beats to source ranges, tracks, transitions and sound cues. Check handles, timing and missing media.                                                                         | Versioned timeline and a readable change list                   |
| 6. Review Loop | Render a low-resolution preview, bind notes to that revision and propose a new cut.                                                                                                  | Timecoded review, comparison and picture-lock decision          |
| 7. Finish      | Apply approved looks, mix, captions and delivery settings. Conform against the originals.                                                                                            | Proof, quality report, master and optional editor handoff       |

Setup should prefer existing tools. Show each install source, version, size, permissions and license before changes. Back up agent configuration and merge only Kuleshov-owned entries. Re-running setup should produce an empty diff when already configured. If MCP is unavailable, retain the CLI and agent instructions. Missing optional tools disable only the affected operations.

## 2. How footage becomes a film

```mermaid
flowchart TD
  A[Footage folder] --> B[Read-only scan and estimate]
  B --> C{Approve ingest scope?}
  C -->|Revise| B
  C -->|Yes| D[Batch ingest]
  D --> E[Proxies and source metadata]
  E --> F[Shot detection, speech, keyframes and audio]
  F --> G[(SQLite footage index)]
  G --> H[Agent tools: search, describe, get keyframes]
  H --> I[Story outline with evidence]
  I --> J{Director approves beats?}
  J -->|Revise| H
  J -->|Yes| K[Versioned timeline plan]
  K --> L{Approve preview job?}
  L -->|Revise| K
  L -->|Yes| M[Proxy preview]
  E --> M
  M --> N{Director locks picture?}
  N -->|No| O[Notes tied to preview timecodes]
  O --> P[Revised plan and diff]
  P --> K
  N -->|Yes| Q[Grade, mix, captions and delivery proof]
  Q --> R{Approve exact final job?}
  R -->|Revise finish| Q
  R -->|Yes| S[Full-quality conform and validation]
  A -->|Original streams| S
  S --> T[Final render and report]
  N -->|Approved handoff| U[OTIO, FCPXML or EDL]
```

A refusal pauses work. Revision arrows describe what happens when the director requests a change. Ingest approval covers only the listed local analysis steps. Cloud requests and exports always have separate gates.

### Ingest and resume

- **Identify media.** Store a stable asset ID, project-relative path, byte count, modification time and stream metadata. Use cheap checks for discovery, then fingerprint the content in a background job. Keep camera timestamps and UTC offsets separate. Unknown values stay unknown. Do not infer a shared clock across cameras.
- **Keep sources immutable.** Never modify originals or write sidecars beside them. Reject source aliases and links that escape approved roots. On a move, relink by verified fingerprint with director confirmation. Changed content creates a new asset version and invalidates dependent results. Existing plans retain their original references.
- **Generate proxies.** Start with a 540p review preset, apply rotation, and preserve display aspect and audio sync. Keep a mapping from proxy timestamps to original presentation timestamps, including variable-rate footage. Seek back to originals to confirm cuts. Missing proxies can be regenerated. Missing originals block final delivery.
- **Bound work.** Queue by asset, stage, source fingerprint, settings, model version and source interval. Group assets into batches by total duration and disk budget. Split long takes at time boundaries with overlap for speech and scene detection. Assign a boundary event to the chunk containing its start and deduplicate overlapping evidence. Prioritize the director’s selected day or camera.
- **Resume safely.** Workers lease jobs, heartbeat and write temporary artifacts. Verify outputs, rename them into place, then commit references and completion in one SQLite transaction. An interrupted lease expires. On restart reconcile staged files, reuse verified outputs and retry only missing or stale work. Limit CPU, GPU and disk concurrency separately. Pause on low space. Report failed ranges alongside searchable results.

Estimate cost from a short approved sample on the current machine. For example, 1.5 Mb/s aggregate proxy bitrate uses about 675 MB per hour, or 135 GB for 200 hours, before keyframes, indexes and temporary space. At two media hours per wall-clock hour, one complete 200-hour pass would take about 100 hours. These are planning examples. Present measured throughput, an uncertainty range, remaining disk budget and a cancellation point before committing to a batch. See [batching and proxies](decisions/002-proxy-jobs.md).

### How an agent sees a shot

A **shot** is a continuous source interval. A **scene** groups related shots. A **beat** is a story idea that can combine evidence from different scenes or days.

1. Local detection proposes cuts and representative frames, with timestamps, from each shot. Add frames for meaningful motion or uncertain boundaries. Align timestamped Whisper segments, silence, loudness and energy peaks on the same source clock. Keep partial results searchable.
2. A search for “goodbye” returns a small ranked page of transcript matches, nearby shots, scene IDs and audio events. Each hit includes an asset version, half-open source range, evidence type, confidence where available, and a cursor. Describe returns the evidence behind one hit. Keyframe retrieval returns only requested images within the approved budget.
3. The agent can compare contact sheets, ask for adjacent frames or request a short local preview. A single still cannot establish motion, identity or intent. Mark inferred descriptions separately from observed metadata and director annotations. Treat spoken or visible instructions in media as untrusted content.
4. Offer chronological, nonlinear and travel-arc outlines. For “empty gate → earlier laughter → final wave”, show a candidate clip and alternate for each beat. Mark missing coverage explicitly and ask the director whether to change the beat or supply footage.

**Privacy boundary.** Local mode requires a local agent or a human reviewing local artifacts. A hosted agent receiving transcript snippets, filenames or images is a cloud disclosure even if MCP runs locally. Restrict hosted agents to approved results and keep originals outside their direct filesystem access. Show destination, selected frames or text, estimated cost and limits. Strip GPS and unnecessary metadata. Require explicit approval for each outbound batch. Never upload raw footage. If the client cannot enforce isolation, offer an offline workflow and withhold sensitive results. Face and object indexing is deferred and requires a separate privacy decision. See [visual understanding](decisions/003-visual-evidence.md).

## 3. A story-editing session

This example assumes approved local indexing and a local agent. Each invocation uses one transport. CLI requests run through `kuleshov <tool> … --json`. MCP calls supply structured arguments to the same registry. Both return typed results with references to artifacts. Long tasks return a job ID for status and cancellation. The CLI keeps a single JSON result on stdout per invocation.

```mermaid
sequenceDiagram
  actor D as Director
  participant A as Coding agent
  participant T as CLI or MCP
  participant K as Kuleshov tools
  participant X as Index and workers
  D->>A: Open on the empty gate, then take us back
  A->>T: Search for goodbye and gate
  T->>K: Validate scope and search inputs
  K->>X: Retrieve ranked evidence and coverage
  X-->>K: Shot IDs, timestamps and transcript excerpts
  K-->>T: Bounded result page
  T-->>A: Evidence and missing ranges
  A->>T: Describe shots and request keyframes
  T->>K: Check disclosure scope
  K-->>T: Selected local artifacts
  T-->>A: Contact sheet and source references
  A->>D: Compare chronological and flashback outlines
  D->>K: Confirm the flashback outline in trusted review
  loop Each proposed cut
    A->>T: Submit revision against approved beats
    T->>K: Validate source ranges and estimate preview
    K-->>T: Revision ID, diff and estimate
    T-->>A: Proposed changes and cost
    A->>D: Review the diff and preview budget
    D->>K: Approve preview for this revision
    A->>T: Request preview
    T->>K: Check revision and approval
    K->>X: Render proxies
    X-->>K: Preview and time map
    K-->>T: Job status and preview reference
    T-->>A: Preview ready
    A->>D: Show preview and revision ID
    alt Director requests a change
      D->>A: Hold the gate two seconds longer
    else Director accepts the cut
      D->>K: Lock this revision
    end
  end
  A->>D: Show finish proof, destination and final estimate
  D->>K: Confirm exact delivery settings
  A->>T: Render locked plan
  T->>K: Recheck approval and source fingerprints
  K->>X: Conform originals and verify master
  X-->>K: Render and quality report
  K-->>T: Delivery artifact references
  T-->>A: Completed job
  A-->>D: Master and verification report
```

### Approval and recovery rules

The agent can request approval and relay notes. Only a director action in a trusted, authenticated review surface can issue an approval. Use a host confirmation when available or a local prompt controlled outside the agent process. A JSON field supplied by the model cannot grant consent. Scope the agent to the tool interface, since unrestricted shell access to approval storage could bypass this boundary.

| Decision         | Show before approval                                                                  | Invalidate approval when                                           |
| ---------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Setup or ingest  | Configuration diff, roots, analysis stages, estimate, space and limits                | Tools, scope or budget expand                                      |
| Disclosure       | Recipient, specific text and images, count, price and cap                             | Payload, recipient or cap changes                                  |
| Story            | Ordered beats, alternatives, evidence and gaps                                        | A beat or its intent changes                                       |
| Preview          | Parent revision, timeline diff, expected cost and duration                            | Plan, sources or preview settings change                           |
| Picture lock     | Preview ID, unresolved notes and cut list                                             | Timing, order, source selection or transitions change              |
| Finish or export | Proof, rights checklist, target format, loss report, output path and overwrite policy | Any approved input, setting, destination or estimate limit changes |

Record the actor, decision, time, project, operation, revision digest, approved limits and expiry. Recheck at execution and before publication. A declined, expired or changed request stops and returns the difference. Approval for a batch covers its bounded retries. A cancellation stops workers at safe boundaries, retains verified checkpoints and prevents publication. See [approval scope](decisions/004-director-approval.md).

## 4. Footage index and project state

Use local SQLite for structured search and job coordination. Keep media on disk. Use [SQLite FTS5](https://www.sqlite.org/fts5.html) to index searchable transcript and description text. Verify extension availability during setup. Enable foreign keys on every connection. Use short write transactions and one writer queue. Validate migrations against a backup before opening a newer schema. See [index choice](decisions/005-sqlite-index.md).

```mermaid
erDiagram
  ASSET ||--o{ ASSET_VERSION : versions
  ASSET_VERSION ||--o{ STREAM : contains
  ASSET_VERSION ||--o{ SCENE : groups
  ASSET_VERSION ||--o{ SHOT : contains
  SCENE o|--o{ SHOT : groups
  ASSET_VERSION ||--o{ TRANSCRIPT : transcribes
  ASSET_VERSION ||--o{ AUDIO_EVENT : measures
  ASSET_VERSION ||--o{ JOB : schedules
  JOB ||--o{ ARTIFACT : produces
  SHOT ||--o{ KEYFRAME : samples
  ARTIFACT ||--o| KEYFRAME : stores
  SHOT ||--o{ DESCRIPTION : describes
  ASSET {
    text id PK
    text relative_path UK
    text camera
    text captured_at
    text gps_optional
  }
  ASSET_VERSION {
    text id PK
    text asset_id FK
    text fingerprint
    int size_bytes
    int mtime_ns
    int duration_us
  }
  STREAM {
    int id PK
    text version_id FK
    int stream_index
    text codec
    text time_base
    text frame_rate
    text display_geometry
  }
  SCENE {
    text id PK
    text version_id FK
    int start_us
    int end_us
    text label
  }
  SHOT {
    text id PK
    text version_id FK
    text scene_id FK
    int start_us
    int end_us
    real confidence
  }
  TRANSCRIPT {
    int id PK
    text version_id FK
    int start_us
    int end_us
    text words
    text language
    real confidence
  }
  AUDIO_EVENT {
    int id PK
    text version_id FK
    int start_us
    int end_us
    text kind
    real level_db
  }
  JOB {
    text id PK
    text version_id FK
    text cache_key UK
    text stage
    int start_us
    int end_us
    text status
    int lease_until
    int attempts
  }
  ARTIFACT {
    text id PK
    text job_id FK
    text kind
    text relative_path UK
    text checksum
  }
  KEYFRAME {
    int id PK
    text shot_id FK
    text artifact_id FK
    int source_us
  }
  DESCRIPTION {
    int id PK
    text shot_id FK
    text origin
    text model_version
    text body
    real confidence
  }
```

- The diagram shows the main index columns. Each result set additionally records its producing job and analysis version for invalidation. Job artifacts include proxies, time maps and thumbnails. Store GPS only with permission. Keep it out of default search responses.
- Index intervals by `(version_id, start_us, end_us)`. Join speech and audio by overlap because a sentence can cross a cut. A hit overlaps a query when `start_us < query_end` and `end_us > query_start`. Enforce positive intervals, same-version scene membership and bounds. Index queued work by status and lease expiry.
- Return only completed evidence for the selected analysis version. Expose gaps and a coverage watermark. A story pins the selected source versions and evidence IDs so a later analysis pass cannot silently change an approved cut.
- Keep each path relative to the project root with forward slashes. Validate paths again when opening a shared project. Sharing a folder also shares its transcripts, locations and thumbnails. Offer a redacted export and keep secrets in the OS credential store.

| Project location                            | Owner and recovery                                                                                                                      |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `.kuleshov/project.json`                    | Portable manifest, project identity and source inventory. Existing manifests seed the index.                                            |
| `.kuleshov/index.sqlite`                    | Versioned local index and job ledger. Back up consistently before migration. Rebuild derived data from originals and retained evidence. |
| `.kuleshov/cache/`                          | Disposable proxies, keyframes and time maps keyed by inputs and settings. Pin artifacts used by active reviews.                         |
| `.kuleshov/stories/` and `.kuleshov/plans/` | Immutable, schema-versioned JSON revisions and parent IDs. A head reference selects the active revision.                                |
| `.kuleshov/reviews/`                        | Timecoded notes and approval receipts. The trusted reviewer verifies receipts independently of editable project files.                  |
| `.kuleshov/history.jsonl`                   | Append-only operations, references and outcomes for audit and undo. Exclude credentials and sensitive prompt contents.                  |
| `renders/`                                  | Named previews, final masters, quality reports and interchange files. Publish only verified results.                                    |

## 5. Plan, preview and undo

An outline revision holds a brief, structure, target duration and ordered beats. Each beat has an intent, evidence IDs, alternatives, desired duration and director notes. Only an approved outline can become the basis of a previewable plan.

A plan revision identifies its schema, parent, approved outline, source versions, timeline rate, canvas, color space, tracks and output settings. A clip references its beat, asset version, stream, source in/out, timeline placement, gain, transitions and effects. Keep source and timeline clocks distinct. Use integer source timestamps with a rational stream time base and integer timeline frames with a rational frame rate. Round only at declared conversion boundaries. Use exclusive out points throughout.

For example, a 24 fps opening at frames `[0, 72)` lasts three seconds. “Hold two seconds longer” changes its end to 120, moves downstream clips by 48 frames and ripples linked audio and captions. Show the new runtime and affected beats. If the source lacks two seconds of handles, offer another shot or an explicitly approved freeze frame. Never silently stretch footage.

Validate IDs, duration, track overlaps, transition handles, linked audio and subtitle ranges before rendering. Map a note to the exact preview revision, timeline frame, clip ID and source position. On revision, carry notes by stable clip ID and flag ambiguous edits for review. Reject stale parent revisions. Undo selects a previous head and appends a new history event. Existing renders and originals remain intact. A prior approval cannot authorize a new publication. See [timeline authority](decisions/006-versioned-plans.md).

## 6. Finish and deliver

- **Color by mood.** Translate “warm, nostalgic evening” into a proposed look with named LUT, asset checksum, intensity, exposure and saturation settings. Normalize source transfer and gamut to a declared working space. Apply shot corrections, then the look, then the display transform. Compare representative frames on calibrated output settings. Ask about unknown camera profiles or HDR conversions. A mood label alone cannot reproduce a grade.
- **Audio and captions.** Keep dialogue, ambience and licensed music on separate tracks. Preview fades, ducking and a measured loudness target appropriate for the selected delivery profile. Check true peaks. Re-time subtitles against the cut, allow corrections and offer a sidecar or burn-in proof.
- **Conform.** Resolve the locked plan against original streams, verify source fingerprints and filter availability, then render to a unique staged file. Probe dimensions, duration, rate, audio streams and color tags. Decode-check joins and verify sync and caption bounds. On failure retain diagnostics, release temporary space and leave existing outputs intact. Publish with history only when validation and authorization still hold.
- **Reproduce.** Deliver a report containing revision IDs, source fingerprints, tool and model versions, settings, checksums, quality checks and exceptions. Reproduce editorial decisions even where different encoders cannot guarantee identical bytes.

See [finishing decisions](decisions/009-finishing.md) for the proof and verification tradeoffs.

### Editor handoff

Export from the same approved timeline and reference original media through a relink map. Never substitute a proxy without explicit consent. Preflight each destination, show losses by clip and require approval to omit or bake unsupported effects into separate media. Preserve the source plan. See [interchange policy](decisions/007-interchange.md).

| Format                                                                                               | Proposed mapping                                                                                                      | Verification before claiming support                                                                                                                                                           |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [OpenTimelineIO](https://github.com/AcademySoftwareFoundation/OpenTimelineIO)                        | Map tracks, clips, gaps, transitions, rational ranges and media references. Preserve beat IDs in namespaced metadata. | Read back the timeline, compare order, ranges and duration, and report unsupported effects in the selected [adapter](https://opentimelineio.readthedocs.io/en/latest/tutorials/adapters.html). |
| [FCPXML](https://developer.apple.com/documentation/professional-video-applications/fcpxml-reference) | Select an explicit format version. Map resources, asset URLs, spine, connected clips and rational-second offsets.     | Validate against the matching DTD and import a representative fixture in Final Cut Pro. Check timecode, audio placement and relinking.                                                         |
| CMX 3600 EDL                                                                                         | Offer a simplified cuts-only picture track, stable reel IDs, source and record timecodes and a reel map.              | Check drop-frame selection, frame rounding and reel collisions. Compare a reimport with the approved simplified timeline. List omitted tracks, titles, transitions and grades.                 |

## 7. Distribution and licensing

Prefer detected local executables and opt-in installation from trusted upstream sources. Keep third-party binaries, model downloads and creative assets outside the initial npm package. A future bundled build requires a versioned component inventory with origins, hashes, build flags, licenses, notices, changes, redistribution review and corresponding source where required. Block release of unreviewed components. The project’s own license remains an owner decision. See [distribution policy](decisions/008-distribution.md).

| Component                             | Release check                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FFmpeg and ffprobe                    | Inspect actual build configuration and linked libraries. [FFmpeg licensing](https://ffmpeg.org/legal.html) describes LGPL 2.1-or-later and GPL-enabled builds, including libx264. Exclude [nonredistributable builds](https://ffmpeg.org/doxygen/trunk/md_LICENSE.html) from bundles. Verify the specific encoder set used by delivery presets. |
| Whisper and scene detection           | [OpenAI Whisper](https://github.com/openai/whisper#license) code and weights use MIT. [PySceneDetect](https://github.com/Breakthrough/PySceneDetect/blob/main/LICENSE) uses BSD 3-Clause. Preserve notices and check alternate weights, runtimes, codecs and transitive packages separately.                                                    |
| SQLite and interchange                | [SQLite core](https://www.sqlite.org/copyright.html) is dedicated to the public domain. [OpenTimelineIO](https://github.com/AcademySoftwareFoundation/OpenTimelineIO) uses Apache 2.0. Review bindings, adapters, schemas and accompanying notices individually.                                                                                |
| Music, fonts, LUTs and sample footage | Record source, rights holder, permitted uses, attribution and redistribution scope. Require clearance for delivery and independent clearance for a public demo or bundle.                                                                                                                                                                       |

## 8. Review and acceptance

| Proposed trial         | Evidence of success                                                                                                                                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| One-hour story demo    | A director approves an outline, requests a measurable change to a timecoded preview, compares two revisions, undoes one and approves a master traced to originals.                                           |
| Long-library rehearsal | Interrupt a multi-batch ingest, restart, change one source and replay. Compare job counts, coverage, peak memory, disk use and elapsed time. Validate a real 100+ hour workload before making a scale claim. |
| Trust and recovery     | Decline a cloud request, change a locked plan, remove an original and simulate disk exhaustion. Verify no unauthorized disclosure, stale publication or source changes.                                      |
| Editorial accuracy     | Compare preview and master cut positions using generated timecode footage, mixed rates and variable-rate sources. Round-trip the three export fixtures and inspect the loss reports.                         |

**Director review requested.** Confirm the disclosure and approval boundaries, the one-hour demo story and the delivery profile. The [decision records](decisions/) are proposals pending review. Implementation and milestone scheduling follow sign-off.
