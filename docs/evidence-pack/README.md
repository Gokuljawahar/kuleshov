# Kuleshov Codex Evidence Pack

[December 24 rehearsal, release candidate and verification](rehearsal.md)

[Judging rubric](RUBRIC.md) | [Internal scorecard](SCORECARD.md) | [Session evidence and upload process](session-evidence.md)

## Lifecycle evidence index

The stages below follow the [organizer's project submission form](https://docs.google.com/forms/d/e/1FAIpQLScmhNGybHj5MBDIqfYy_u_bZWBR7xec9_VbiInaSVbRYESVjg/viewform).

| Official stage | Evidence |
| --- | --- |
| [Understand](stage-discovery.md) | Editing problem, goals and real-footage discovery |
| [Plan](stage-requirements.md) | Requirements, milestones and architecture decisions |
| [Build](stage-implementation.md) | Source changes and production pilot PR |
| [Test](stage-testing.md) | Generated fixtures, real-media rehearsal and cross-platform CI |
| [Review](stage-review.md) | Editorial comparisons and code and CI review |
| [Document](stage-evaluation.md) | Setup, decisions, field measurements and walkthrough |
| [Ship](stage-packaging.md) | [Runnable workshop release](https://github.com/Gokuljawahar/kuleshov/releases/tag/v0.1.0-workshop) and verified local install |
| [Automate](stage-automate.md) | GitHub Actions, shared MCP and CLI tools, skill and job recovery |

The [model and effort log](model-effort-log.md) includes verified December 26 and 27 entries. It preserves the labels used during those sessions. The [session evidence audit](session-evidence.md) explains which timestamps, prompts, responses and token counts are recoverable and how the local draft handles redaction and missing fields.

The [organizer's challenge page](https://www.geeksforgeeks.org/build-with-codex-access-code#challenge) specifies a one-month window. With the December 10, 2026 workshop date, the calendar deadline is January 10, 2027. The organizer materials examined give no cutoff time. Submission confirmation is pending.

## Open-source tools used

| Tool | Role in Kuleshov |
| --- | --- |
| FFmpeg and ffprobe | Probe and index media, generate proxies and keyframes, analyze audio and motion, and render previews and masters. |
| ffplay | Play local previews and masters and display review frames. |
| SQLite with FTS5 | Store the media index and resumable job queue and support full-text search. The CLI uses Node.js's built-in SQLite API. |
| whisper.cpp | Run optional local speech transcription. |
| MLT and melt | Render the straight-cut and gap comparison fixture. Kuleshov exports MLT XML for handoff. |
| OpenTimelineIO, lxml and Beautiful Soup | Read the rehearsal OTIO export and validate FCPXML against Apple's DTD. |
| Python and Pillow | Generate the original synthetic rehearsal footage and captioned walkthrough. |
| Node.js, TypeScript, Inquirer, Zod and the MCP TypeScript SDK | Run and build the CLI, drive terminal prompts, validate tool data, and expose tools through MCP. |
| Vitest, ESLint and Prettier | Test, lint, and format the project. |

Codex provides agent editing. Sound generated a separate speech fixture for testing local transcription.

| Judging criterion                     | Weight | Evidence                                                     |
| ------------------------------------- | -----: | ------------------------------------------------------------ |
| Lifecycle Coverage and Depth          |     30 | Decisions and outcomes across eight stages                   |
| Codex Capability Use and Fit          |     25 | Capabilities used and why they fit                           |
| Model and Reasoning-Effort Discipline |     20 | [Per-task model, effort, and rationale](model-effort-log.md) |
| Working Result and Engineering Craft  |     15 | Runnable release and verification                            |
| Problem Worth Solving and Originality |     10 | Editing problem, audience, and example                       |
