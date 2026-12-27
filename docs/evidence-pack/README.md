# Kuleshov Codex Evidence Pack

[December 24 rehearsal, release candidate and verification](rehearsal.md)

## Lifecycle evidence index

The labels below are provisional and follow the [project plan](../PROJECT_PLAN.md#hackathon-evidence-map). The official workshop names are pending. Use those exact names in the stage files once the workshop materials are available.

| Provisional stage | Existing evidence | Open item |
| --- | --- | --- |
| [Discovery](stage-discovery.md) | [Editing problem and one-hour story goal](../PROJECT_PLAN.md) | Attach the original director brief and reference picks if cleared for sharing. |
| [Requirements and planning](stage-requirements.md) | [Milestones and acceptance checks](../PROJECT_PLAN.md#daily-schedule) | Record the approvals actually received. |
| [Architecture and design](stage-architecture.md) | [Design decisions](design.md) and [production architecture](../ARCHITECTURE_PRODUCTION.md) | Map the design note to the official stage name. |
| [Implementation](stage-implementation.md) | [Commit history](https://github.com/Gokuljawahar/kuleshov/commits/main/) and [merged production pilot PR](https://github.com/Gokuljawahar/kuleshov/pull/1) | Link the commits to the corresponding verified task entries. |
| [Testing and verification](stage-testing.md) | [Rehearsal](rehearsal.md) and [PR checks](https://github.com/Gokuljawahar/kuleshov/pull/1/checks) | Merged CI passed on Windows, Ubuntu, and macOS. |
| [Review and iteration](stage-review.md) | [Alternate cuts, dialogue review, and benchmark findings](rehearsal.md) | [Current studio walkthrough](https://github.com/Gokuljawahar/kuleshov/releases/tag/workshop-demo) is published. Final reviewer decision is pending. |
| [Packaging and delivery](stage-packaging.md) | [Installed local release candidate](rehearsal.md#december-27-merged-release-candidate) | Record distribution approval and any submission artifact links. |
| [Evaluation and documentation](stage-evaluation.md) | [Field-test results and limitations](rehearsal.md) | Record owner acceptance and the submission receipt after submission. |

The [model and reasoning-effort log](model-effort-log.md) includes December 26 and 27 entries recovered from Codex turn metadata. The oldest scaffold entry still has unknown metadata.

The [organizer's challenge page](https://www.geeksforgeeks.org/build-with-codex) confirms the event. The [project submission form](https://forms.gle/fsh5LvBNnS5hYz4f9) was linked in the organizer's participant email and requires sign-in. The public page and pre-workshop checklist do not specify the eight official stage names. Submission confirmation is pending.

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
