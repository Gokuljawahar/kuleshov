# Kuleshov project plan

The production architecture and next implementation gates are defined in [the production architecture spec](ARCHITECTURE_PRODUCTION.md). This supersedes the single-track MVP as the long-term product direction. Milestones below record the original January demo scope.

**Target · 10 January 2027**

**Build window · 22 December 2026 to 9 January 2027**

**Status · Proposed for director review**

Turn about an hour of raw footage into a one-minute story through chat. The director chooses the story and approves the cut. Kuleshov gives a coding agent the tools to find moments, explain suggestions and render the result. Codex is the demo client. Claude Code, Kiro CLI and Gemini CLI are future compatibility targets.

The existing CLI has four tools and a working FFmpeg runner. The [MVP boundary](ARCHITECTURE.md#mvp-by-10-january-2027) and [14-tool catalog](ARCHITECTURE.md#tool-catalog) define the proposed build. Defer automatic installation, edit decision list (EDL) export, npm publication and 100+ hour validation.

## Daily schedule

Use one Codex prompt per milestone after sign-off. Each milestone ends with a director check. Stop at that check until the director approves the next prompt. The dates assume same-day reviews. If a check slips, reduce optional polish or use the reserve. Report any missed acceptance test openly.

| Date        | Milestone                  | Deliverable and check                                                                                                                                                          |
| ----------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 22 Dec 2026 | M1 · Contract and consent  | Select rights-cleared footage, write the one-minute brief and mark five director picks. Freeze the 14 tool names and shared result shapes.                                     |
| 23 Dec      | M1                         | Extend doctor and init. Print manual setup guidance. Test one-time project consent and local-only use.                                                                         |
| 24 Dec      | M1                         | Connect the registry to local MCP. Compare CLI and MCP for existing tools. Demonstrate estimates, blocked overwrite and source protection. **Director checks the safeguards.** |
| 25 Dec      | M2 · Local footage index   | Create the SQLite index and sequential queue. Interrupt a two-file run and verify that completed work is reused.                                                               |
| 26 Dec      | M2                         | Create 540p proxies and source time maps. Compare a phone clip with its proxy at three known moments.                                                                          |
| 27 Dec      | M2                         | Detect cuts with FFmpeg. Save keyframes, silence, loudness and motion. Inspect a quiet shot and a fast pan.                                                                    |
| 28 Dec      | M2                         | Add local whisper.cpp transcription. Index the hour, measure time and disk space, then resume after interruption. **Director checks coverage and timing.**                     |
| 29 Dec      | M3 · Find the story        | Implement the [interest score](ARCHITECTURE.md#interest-scoring), director tags and missing-signal rules. Reproduce the 78-point example.                                      |
| 30 Dec      | M3                         | Connect search, describe and keyframes. Compare the top five against the director’s picks. Log duplicates and missed moments.                                                  |
| 31 Dec      | M3                         | Present chronological and flashback outlines using the indexed footage. Explain one protected quiet shot. **Director chooses the beats.**                                      |
| 1 Jan 2027  | M4 · Rough cut             | Save the approved beats as a versioned plan. Validate source ranges, timing, linked audio and parent revisions.                                                                |
| 2 Jan       | M4                         | Render a proxy preview. Check the cut list and review notes against exact frames.                                                                                              |
| 3 Jan       | M4                         | Tighten a repeated shot and add 48 frames at the gate. Show a revision diff, undo and restore. **Director approves the cut.**                                                  |
| 4 Jan       | M5 · Delivery              | Prepare three mood proofs with documented filter settings and cleared CC0 LUTs. Estimate and confirm a master render from originals.                                           |
| 5 Jan       | M5                         | Write OTIO JSON from TypeScript. Compare clip order, source references and frame counts with the locked plan.                                                                  |
| 6 Jan       | M5                         | Add FCPXML and check the same fixture. Compare the master with the preview and document export losses. **Director checks both handoffs.**                                      |
| 7 Jan       | M6 · Verification and demo | Freeze features. Run lint, typecheck, test and build. Compare all 14 names and contracts on CLI and MCP. Check refusals, cancellation and unchanged sources.                   |
| 8 Jan       | M6                         | Rehearse the hour-to-minute story from a clean checkout. Prepare a local runnable package, demo recording, rights checklist and evidence index.                                |
| 9 Jan       | M6                         | Reserve for blockers and final rehearsal. Verify links, collect review decisions and label any gaps. **Director accepts the submission candidate.**                            |

**10 January is the handoff deadline.** Prepare the candidate locally. Publishing, pushing and submitting require separate director authorization.

## Hackathon evidence map

Use the [rubric](evidence-pack/RUBRIC.md) and [scorecard](evidence-pack/SCORECARD.md) to plan the remaining work. Aim to finish before the calculated 10 January deadline.

The [rubric](evidence-pack/RUBRIC.md) allocates 30 marks to lifecycle coverage and 25 to Codex capability use. The eight working labels below are retained to explain the historical milestones. The [submission index](evidence-pack/README.md#lifecycle-evidence-index) uses the official stage names.

1. Discovery
2. Requirements and planning
3. Architecture and design
4. Implementation
5. Testing and verification
6. Review and iteration
7. Packaging and delivery
8. Evaluation and documentation

| Milestone                  | Lifecycle coverage | Planned Codex use and why                                                                                                                      | Evidence to retain                                                                      |
| -------------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| M1 · Contract and consent  | 1, 2, 3, 4         | Use `AGENTS.md` and the `typescript-quality` skill to turn the brief into shared schemas and consent tests. Use MCP to inspect tool discovery. | Brief, director picks, design revision, catalog and blocked operation                   |
| M2 · Local footage index   | 3, 4, 5            | Use CLI auto mode for repeatable local FFmpeg fixtures and interruption tests within the approved workspace.                                   | Queue before and after restart, measured throughput, proxy timing checks                |
| M3 · Find the story        | 1, 4, 5, 6         | Use MCP for retrieval and `/review` to inspect scoring rules, missing evidence and tag precedence.                                             | Ranked five with reasons, false positives, review findings and chosen outline           |
| M4 · Rough cut             | 3, 4, 5, 6         | Use MCP to call plan, render and undo from chat. Use the skill to test frame arithmetic and stale revisions.                                   | Two previews, director note, 48-frame change and undo record                            |
| M5 · Delivery              | 4, 5, 6, 7         | Use CLI auto mode for local output checks. Use an authorized cloud task for independent export fixture review using synthetic data only.       | Estimate and confirmation, master probe, annotated export comparison and review outcome |
| M6 · Verification and demo | 5, 6, 7, 8         | Use `/review` on the release diff, CLI checks for reproducibility and `AGENTS.md` to audit the evidence pack.                                  | Test output, resolved findings, runnable package, rehearsal and accepted limitations    |

These are planned uses. Log only capabilities actually exercised. If a cloud task is unavailable or unauthorized, perform the review locally and record the substitution. Never send private project data to a cloud task.

| Remaining criterion                   | Marks | Evidence                                                                                                                   |
| ------------------------------------- | ----: | -------------------------------------------------------------------------------------------------------------------------- |
| Model and reasoning-effort discipline |    20 | [Per-task log](evidence-pack/model-effort-log.md) with exact session values, rationale and verification                    |
| Working result and engineering craft  |    15 | Reproducible run, real media tests, CLI/MCP parity, crash recovery and verified exports                                    |
| Problem worth solving and originality |    10 | One-hour editing brief, explainable shortlist, director feedback and a meaningful quiet moment that survives a tighter cut |

Record the prompt, capability, artifact, verification and director decision at each check. Preserve private evidence locally and redact shared examples.
