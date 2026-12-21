# Design

**21 December 2026 · Proposed for director review**

## Task and outcome

Design the path from a folder of original footage to an approved story, preview, master and editor handoff. The [architecture](../ARCHITECTURE.md) separates the current CLI from proposed capabilities. Its four diagrams cover component responsibilities, media flow, the director and agent session, and the SQLite footage index.

## How Codex contributed

Codex inspected the existing TypeScript registry, project context, history and FFmpeg execution path. It used those boundaries to propose shared CLI and MCP access, checked licensing and format details against the primary references linked in the design, and rendered each Mermaid block in a local headless browser. The [effort log](model-effort-log.md) records the model, reasoning effort and rationale.

## Decisions awaiting review

| Decision                                                         | Review question                                              |
| ---------------------------------------------------------------- | ------------------------------------------------------------ |
| [001 · Tool contract](../decisions/001-tool-contract.md)         | Can the supported agents share one execution path?           |
| [002 · Proxy jobs](../decisions/002-proxy-jobs.md)               | How should a long ingest resume after interruption?          |
| [003 · Visual evidence](../decisions/003-visual-evidence.md)     | Which frames and text may leave the machine?                 |
| [004 · Director approval](../decisions/004-director-approval.md) | Which changes require fresh approval?                        |
| [005 · SQLite index](../decisions/005-sqlite-index.md)           | What can be rebuilt without losing editorial work?           |
| [006 · Versioned plans](../decisions/006-versioned-plans.md)     | Can a note be traced to an exact cut and undone?             |
| [007 · Interchange](../decisions/007-interchange.md)             | What information can each handoff preserve?                  |
| [008 · Distribution](../decisions/008-distribution.md)           | Which dependencies can be distributed or installed?          |
| [009 · Finishing](../decisions/009-finishing.md)                 | How does an approved mood become a repeatable grade and mix? |

## Verification and limits

Mermaid 11 rendered two flowcharts, a sequence diagram and an entity relationship diagram to nonempty SVGs in headless Edge. The design changes are confined to documentation. The one-hour conversation, 100+ hour workload, export round trips and approval enforcement remain proposed acceptance trials. No runtime performance or editor compatibility results are claimed.
