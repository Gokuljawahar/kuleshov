# Project Plan

## First runnable release

1. Initialize a project from a folder of footage and read a configurable edit brief.
2. Index transcripts and relevant visual observations with source timestamps. Reuse that work for revised briefs.
3. Generate a reviewable edit plan with source ranges and output order. Support chronological and nonlinear storytelling through the same plan format.
4. Render a preview and verify that its cuts match the plan. Document a reproducible example for the release.

## Technical decisions

| Decision | Options to evaluate |
| --- | --- |
| CLI runtime | Python or TypeScript |
| Project state | JSON files or SQLite |
| Media analysis | Transcript and audio analysis with visual indexing where needed |
| Rendering | Evaluate FFmpeg on sample footage and output formats |
| Integrations | Standalone CLI first, followed by MCP, skills, and slash commands that reuse the same workflow |

Judge the first release by whether the edit follows the brief and an editor can review or revise each cut. Record technical decisions and their rationale as the project develops.
