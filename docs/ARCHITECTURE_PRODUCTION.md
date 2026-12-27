# Kuleshov production architecture

**Status:** Working architecture, 25 December 2026

## Product boundary

Kuleshov is one project studio with an agent-facing tool surface. The studio gathers creative intent, shows project health, provides review and playback, and connects an MCP client. Coding agents propose edits through validated Kuleshov tools. Media engines perform the work through installed open-source command-line software. Kuleshov owns project state, editorial intent, permissions, validation, process orchestration and recovery. It does not reimplement codecs or image-processing primitives.

Professional readiness is a staged target. The current verified baseline is single-track SDR straight cuts, linked source audio, simple per-clip adjustments, titles, previews, H.264/AAC master output and OTIO/FCPXML cut lists. Each additional capability requires real-media acceptance fixtures and delivery verification.

## Editorial workflows and release gates

The terminal studio is the primary editing surface. The editor can describe a goal in ordinary language, give notes against a specific version, and approve individual changes. The agent can search, propose and preview alternatives independently. The editor controls the active cut, protected material, final delivery and any transfer of media outside the project. The studio shows source and timeline timecodes, the reason for each suggested change, and how much the revision adds or removes. The editor can accept, revise or discard the proposal and return to any saved cut.

When a brief leaves creative choices open, propose two materially different cuts and explain the tradeoffs using source citations. Ask a targeted question when the answer materially affects the edit. For example, propose a chronological opening and an opening that begins with the consequence of an event. Show which information the audience learns at each beat and let the editor preview both cuts. Preserve notes such as keeping a quiet reaction and avoiding an early reveal across revisions.

| Workflow | Acceptance gate |
| --- | --- |
| Nonlinear narrative | From hours of footage, create two independently reviewable assemblies. Reorder scenes, return to an earlier scene, and carry dialogue across a picture cut. Compare revision changes and verify each cut against its source frame and audio placement. A single reversed clip order is a starting fixture. |
| Long-form vlog or feature | Ingest a representative two-hour vlog and a separate five-to-six-hour narrative source set. Propose a cut to the requested duration, even when the finished video is one to two hours. Measure ingest, search, seek and render on documented hardware. Interrupt and resume indexing and rendering, verify sync at the start, middle and end, and check original source hashes after delivery. |
| Vertical short | Publish a separate 9:16 version, initially 1080 × 1920, from the same source selection as the horizontal version. Preview the crop, captions and framing at actual output dimensions. Allow per-shot crop adjustments and flag shots that need a framing decision. Verify duration, frame count and audio against the approved short. |
| Finishing and handoff | Verify color and audio through the approved master profile. Import a representative timeline into the target desktop editors and check relinking, cut points and which effects survive. Exercise terminal playback, recovery and output validation with release fixtures on the supported operating systems. |

Begin with a nonlinear terminal review workflow. Reuse the existing versioned timeline and frame review. Add an editor-approved way to keep alternate assemblies and inspect the exact source and timeline ranges changed between them. Verify it with a short generated fixture that tells the same story in two orders, then qualify with camera originals and long-form material. Add delivery profiles as saved output settings so horizontal and vertical deliverables can be reviewed and rendered independently.

A future browser client can use the same project and editorial contracts. Future MCP integrations can provide VFX or generated assets through explicit provider adapters. A request for a fictional dam-break shot, for example, becomes a timed VFX task with a referenced plate or placeholder, an estimate and a separately approved submission. The editor reviews the returned asset locally and chooses the revision where it belongs. Record media provenance and delivery permissions at import.

## Long-stream editorial qualification

The editor opens the terminal studio, chooses a local project, and browses footage, chats about the cut and reviews alternatives through menus. A future graphical client can open the same local project and use the same editing contracts and revision history.

For the gameplay challenge, ingest the creator recording locally and divide it into source-time blocks. Build a shortlist for each block from timed transcript excerpts, motion peaks and audio peaks. Track the main events across the full recording and request additional evidence only around promising moments. Assemble an approximately two-hour candidate against the editor's duration goal. Review highlight coverage, pacing, source timecodes, preserved speech and audio continuity with the editor. Keep source references and time ranges in the plan so the editor can adjust the cut without re-reading the recording into chat.

Repeat moment discovery and a reviewed edit using a separate Tamil creator recording with a multilingual local model. Evaluate native-language transcript accuracy and retrieval using editor-verified examples. Editor review is the acceptance check for highlight coverage and language accuracy.

## Dependency direction

```mermaid
flowchart TD
  Studio[Terminal studio and review UI] --> App[Application services]
  Clients[Codex and other MCP clients] --> Registry[Tool registry and schemas]
  CLI[CLI automation] --> Registry
  Registry --> App
  App --> Project[Project model and revision store]
  App --> Analysis[Analysis services]
  App --> Timeline[Timeline compiler]
  Timeline --> MediaPort[Media backend interface]
  MediaPort --> FFmpeg[FFmpeg and ffprobe adapter]
  MediaPort --> MLT[MLT adapter, planned]
  App --> Composite[Natron and Blender task adapters, planned]
  Project --> SQLite[SQLite index and job journal]
```

The project model and tool schemas do not depend on a particular renderer. Concrete adapters depend on the model contracts. The composition root selects adapters from project settings and capability checks. There is no global mutable media state.

## Canonical project model

Use integer rational time, not floating-point seconds, for persisted edit decisions. A time is an integer value and a positive numerator/denominator time base. Preserve original presentation timestamps and proxy mappings. A project has a stable ID, schema version, media catalog, sequence settings, revisions, render profiles and provenance.

A sequence contains ordered tracks. Each track declares video, audio or title kind and a sequence of clips, gaps and transitions. A clip references a media asset version, source range, timeline range, enabled state, source audio mapping, effects and notes. A gap occupies a timeline range. A transition explicitly names its neighboring items and overlap. Track ranges must be valid, gaps and overlaps intentional, and linked audio movement atomic.

Effects are typed, versioned data with declared scope and time behavior. Initial types include color adjustment, title, audio gain, opacity and transform. Store effect values in renderer-independent units. A renderer adapter translates these controls into its native graph and reports unsupported features before execution. Avoid putting arbitrary FFmpeg filter strings in saved plans.

Existing beat-based plans remain readable. A versioned migration maps each beat's clips to one sequential video track and preserves beat labels as metadata. Do not rewrite historical revision files in place.

## Application and tool contracts

Tool schemas are the public API shared by CLI and MCP. Tool implementations call application services with a project context, cancellation, progress and an explicit backend capability set. Tool metadata declares excerpt access, cost class and required media capabilities. MCP enforces project consent against that metadata before invocation.

Application services own plan validation, revision selection, estimation, confirmation, timeline compilation, staged publication and history. They call focused ports for probing, rendering, analysis, playback and interchange. Existing source protections and history locking remain shared infrastructure.

Use the Registry pattern for discoverable tools and the Adapter pattern for media engines. Use dependency injection at the composition root so tests and future backends do not alter tool behavior. Keep state transitions explicit and use immutable saved revisions for undo and review. Add a pattern only where it addresses a concrete boundary.

## Media backends

The FFmpeg adapter remains the first backend for probing, proxies, filters, transcodes and deterministic renders. Add MLT when the canonical model needs multitrack sequencing, transitions or keyframe behavior that would otherwise become fragile FFmpeg command assembly. Keep backend selection capability-based and report the exact unsupported operation.

OpenTimelineIO is an interchange adapter, not the project database or media renderer. FCPXML remains a delivery adapter with independently validated output. Natron is a compositing adapter for node-based visual effects. Blender is an optional adapter for 3D and animated graphics. OpenColorIO supplies color-space transforms and display views when the project color pipeline is introduced. GStreamer is reserved for interactive preview or capture needs where its streaming model demonstrates a measurable advantage.

Check each executable and required feature during startup. Record version, resolved path, reported capabilities and a useful failure. A tool may degrade gracefully only when the requested operation remains valid. Package licenses and codec build options are reviewed before redistribution.

## Playback, review and rendering

Use `kuleshov export --revision 1 --format mlt` to write an MLT XML playlist for a straight-cut sequence. Its 1080p24 profile, ordered source ranges and explicit gaps make the timeline available to MLT's `melt` executable. Source positions round to the nearest frame. The exporter reports omitted finishing settings and rejects unsupported compositing and independent audio. Optional tool setup checks for native `melt` and its avformat consumer on PATH. Projects and exports can be created on Windows, Linux and macOS.

The Ubuntu WSL qualification used MLT 7.22.0 and the same generated sequence as FFmpeg. Each output contained 24 red frames, 12 black frames and 24 blue frames. Both audio cues matched at 10 ms measurement resolution. The fixture used generated markers to measure timing. The comparison used WSL-translated source paths and ran MLT directly.

The review surface is separate from batch rendering. It opens proxy or rendered frames, supports seek and playback, compares revisions and reports the active source time. Playback is backed by a tested local open-source player or a dedicated adapter. Timeline compilation produces a deterministic render graph and a manifest of expected duration, frame count, streams, color properties and audio routing.

Render jobs have queued, running, cancelled, failed and completed states. They record tool versions, input fingerprints, plan revision, settings, progress, diagnostics and output checks. Temporary outputs are validated before atomic publication. Cancellation removes incomplete stage output. Recovery preserves evidence if publication and history cannot be rolled back safely.

## Security and consent

Original media is immutable through Kuleshov edit tools. User-selected project roots bound generated writes. Paths are normalized and symlinks checked before publication. Processes receive argument arrays without a shell, bounded diagnostics and cancellation. MCP excerpt access requires the project's explicit recipient. Raw media remains local unless a separately named capability explicitly sends it.

## Incremental delivery

1. **Canonical sequence v2 — implemented foundation.** Add schema-versioned tracks, rational time bases, clips, gaps, transitions and typed effect stacks. Migrate existing beat plans in memory and preserve old files. The FFmpeg renderer supports base picture, explicit gaps, full-frame cutaways, picture dissolves and independent audio. Timeline interchange currently supports straight cut lists.
2. **Timeline correctness.** Add linked source/timeline mapping, overlap validation, mixed frame-rate fixtures, VFR timestamps and audio sync checks.
3. **FFmpeg graph compiler.** Compile the existing straight-cut feature set from sequence v2, then add explicit compositing and audio-routing capabilities with early unsupported-feature errors.
4. **Playback and review.** Integrate a local player adapter, frame/timecode inspection, A/B revision comparison and report-only review notes.
5. **MLT adapter spike.** Compile one sequence fixture to both FFmpeg and MLT. Compare frame order, transitions, audio sync, output properties and render stability before adopting MLT.
6. **Color pipeline.** Add OpenColorIO configuration, input/output transforms, scope data and color-tag verification. Test SDR first, then HDR as a separately gated capability.
7. **Graphics and compositing.** Integrate Natron and Blender through explicit task adapters and interchange files. Report round-trip and unsupported feature behavior.
8. **Field qualification.** Test camera originals, long-form projects, recovery, delivery profiles and editor imports with directors and finishing operators.

## Acceptance gates

On the straight-cut path, `linkedAudio: false` mutes a picture clip's embedded audio in previews and masters. The OTIO and FCPXML cut lists retain original media references and report the omitted mute.

Independent audio tracks take audio from indexed shots. Each clip has a source range and a timeline start. It can specify gain in `effects` and fades in `fadeInUs` and `fadeOutUs`. FFmpeg sums those tracks with linked picture audio at 48 kHz stereo using the specified gains. Audio placements must end within the picture timeline. Timeline interchange rejects plans with independent audio tracks.

The first video track defines the picture duration. Later video tracks provide full-frame cutaways in back-to-front order. Clips on these tracks set `linkedAudio: false` and use their explicit timeline start and source duration. Base and independent audio continue underneath. Cutaways must fit inside the base track. Preview and master round their start and end to the output frame grid. Timeline interchange rejects plans with upper video clips.

A base-track `dissolve` connects two adjacent clips. Its duration fits within the outgoing clip and uses the same duration of source footage before the incoming clip's in point. That source range must lie within the incoming indexed shot. The blend ends at the existing cut and applies to picture only. Upper video tracks composite above the blend. Timeline interchange rejects dissolves.

The studio review menu opens saved previews and masters for playback. It can extract a zero-based frame from a rendered 30 fps preview or display that frame from two revisions side by side. Review reports the planned source time and shot ID, or identifies a black gap. The review player uses ffplay, and the studio removes the temporary stills when the player closes.

Ingest records ffprobe color primaries, transfer, matrix and range. Run `init` again to populate these fields in an older project. Preview and master normalize supported SDR input to limited-range Rec.709 before clip grading and titles. Tagged footage that needs conversion and clips with input overrides use originals for preview. Missing tags default to Rec.709 limited range. Set `finishing.inputColor` in beat plans or `effects[].inputColor` in Sequence v2 to override incorrect source tags. FFprobe verifies the output tags before publication. Unsupported transfer functions and color spaces produce an actionable error. HDR tone mapping and custom OpenColorIO configurations are outside this SDR profile.

Choose **View luminance waveform** or **View color vectorscope** in the studio review menu to inspect a rendered preview frame. The scopes use FFmpeg and show the picture after rendering and grading.

Every milestone has unit contract tests plus generated-media integration tests. Renderer comparisons use the same canonical fixture. Delivery checks include exact timeline order, frame count, rational source ranges, audio sync, stream metadata, color tags and source hashes. Performance claims report machine, media characteristics and measured values. Professional readiness is claimed only for the tested project types, codecs and deliverables.
