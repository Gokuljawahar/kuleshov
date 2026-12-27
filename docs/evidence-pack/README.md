# Kuleshov Codex Evidence Pack

[December 24 rehearsal, release candidate and verification](rehearsal.md)

Create one Markdown file per lifecycle stage when the eight official workshop names are available. Use the exact names as headings. Record the task, Codex capability used, outcome, verification, and links to supporting commits or artifacts.

[Design stage proposal and verification](design.md) · [Architecture](../ARCHITECTURE.md)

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
