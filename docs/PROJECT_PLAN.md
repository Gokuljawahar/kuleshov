# Kuleshov Project Plan

## Product vision

Kuleshov turns any coding agent (Codex, Claude Code, Kiro CLI, Gemini CLI, and others) into a natural-language video editor. The agent is the brain. Kuleshov is its toolbox.

Every video operation is a "tool" with a typed input schema, implemented on top of open-source software (FFmpeg first, Whisper and others later). The same tools are exposed in three ways.

- CLI commands with `--json`.
- An MCP server (later milestone).
- Agent instructions.

## Milestones

1. **Foundation.** Coding standards, tool architecture, streaming FFmpeg runner, trim, and concat.
2. **Setup.** `kuleshov setup` detects the OS and installs FFmpeg and other required tools. It detects installed agent CLIs and integrates Kuleshov with them through MCP and instruction files.
3. **Subtitles and smart edits.** Transcription, subtitles, silence removal, and scene detection.
4. **Edit plans.** The agent writes `plan.json`, `kuleshov render` executes it, and history supports undo.
5. **Release.** npm publish, demo, and complete the evidence pack.
