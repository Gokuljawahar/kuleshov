# Design

**21 December 2026 · Revised after director feedback · Awaiting review**

## What changed

The first design described a long-term editing product. The director asked what could be shown by 10 January and how the agent would identify an interesting moment. The [revised architecture](../ARCHITECTURE.md) starts with a one-hour editing trial and distinguishes live features, manual setup and future work.

- A worked [interest score](../ARCHITECTURE.md#interest-scoring) and two editing requests show why a clip gets suggested and how a director protects a quiet moment.
- The [tool catalog](../ARCHITECTURE.md#tool-catalog) fixes 14 names across CLI and MCP. The proposal uses chat approval, explicit confirmation, one project consent and a sequential queue.
- The [daily schedule](../PROJECT_PLAN.md#daily-schedule) assigns six director checks. The [evidence map](../PROJECT_PLAN.md#hackathon-evidence-map) links those milestones to provisional lifecycle stages, planned Codex capabilities and all 100 rubric marks.

## Decisions awaiting review

- [001 · Share one catalog across CLI and MCP](../decisions/001-tool-contract.md)
- [002 · Resume one local queue at stage boundaries](../decisions/002-proxy-jobs.md)
- [003 · Ask once per project about agent access](../decisions/003-visual-evidence.md)
- [004 · Ask in chat and confirm costly actions](../decisions/004-director-approval.md)
- [005 · Store searchable evidence beside the project](../decisions/005-sqlite-index.md)
- [006 · Preserve each approved cut](../decisions/006-versioned-plans.md)
- [007 · Make FCPXML the second export and defer EDL](../decisions/007-interchange.md)
- [008 · Keep the demo installation manual](../decisions/008-distribution.md)
- [009 · Offer three reviewable mood presets](../decisions/009-finishing.md)
- [010 · Find shot boundaries with FFmpeg](../decisions/010-scene-detection.md)
- [011 · Run whisper.cpp as a local executable](../decisions/011-transcription.md)
- [012 · Write OpenTimelineIO JSON directly in TypeScript](../decisions/012-otio-json.md)
- [013 · Explain why each shot made the shortlist](../decisions/013-interest.md)

## Codex use and verification

Codex applied `AGENTS.md` and the `typescript-quality` skill to review the existing CLI and trim the design. It checked runtime and format details against the primary references linked in the decisions. The [effort log](model-effort-log.md) records the session model and reasoning effort.

Documentation checks cover four Mermaid renders, local links, a complete 19-day schedule, tool names, scoring examples and the decision inventory. Runtime tests, cloud tasks, MCP parity, one-hour performance and editor import trials have not been performed for this design revision. The project plan describes future evidence to collect.
