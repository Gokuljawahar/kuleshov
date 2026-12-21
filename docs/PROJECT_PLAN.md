# agentcut Project Plan

agentcut provides a TypeScript CLI for coding agents to use FFmpeg from chat. The initial project setup establishes the executable, dependency check, and footage index. Editing capabilities are subsequent milestones.

## Project setup

1. Configure the Node.js and TypeScript build, tests, linting, formatting, and CI.
2. Add `doctor` to check the FFmpeg installation and `init` to index footage in `.agentcut/project.json`.
3. Verify both commands locally and record evidence for the build challenge.

## First runnable release

1. Initialize a project from a folder of footage and let the coding agent interpret the editing brief.
2. Index transcripts and relevant visual observations with source timestamps. Reuse that work for revised briefs.
3. Generate a reviewable edit plan with source ranges and output order. Support chronological and nonlinear storytelling through the same plan format.
4. Render a preview and verify that its cuts match the plan. Document a reproducible example for the release.

## Technical decisions

| Decision       | Options to evaluate                                                                            |
| -------------- | ---------------------------------------------------------------------------------------------- |
| CLI runtime    | TypeScript on Node.js 20+                                                                      |
| Project state  | JSON manifest in `.agentcut/project.json`                                                      |
| Media analysis | Transcript and audio analysis with visual indexing where needed                                |
| Rendering      | FFmpeg, with ffprobe for media metadata                                                        |
| Integrations   | Standalone CLI first, followed by MCP, skills, and slash commands that reuse the same workflow |

Judge the first release by whether the edit follows the brief and an editor can review or revise each cut. Record technical decisions and their rationale as the project develops.
