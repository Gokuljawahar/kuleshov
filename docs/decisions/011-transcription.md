# 011 · Run whisper.cpp as a local executable

**Status** — Proposed for the January demo, 21 December 2026.

## Context

The agent needs searchable, timed speech on a TypeScript workstation. The demo should run without a Python environment.

## Decision

Call [whisper.cpp’s whisper-cli](https://github.com/ggml-org/whisper.cpp) with a local multilingual base model. Convert audio with FFmpeg to 16 kHz mono, 16-bit PCM WAV. Validate timed JSON segments and align them to original media time. Keep model version and language with the analysis.

## Consequences and verification

Test speech across a cut, silence and a clip without audio. Report missing models and partial coverage. Missing transcription cannot establish silence. A laughter cue is a hint that the director can correct.
