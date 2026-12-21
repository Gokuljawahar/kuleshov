# 003 · Use evidence from local analysis and opt-in vision

**Status** — Proposed for director review, 21 December 2026.

## Context

Transcripts miss silent actions. Sending a whole library to a hosted model would expose private footage and make cost difficult to control.

## Decision

Index speech, shot changes, timecoded keyframes and audio locally. Retrieve small evidence sets on demand. Require per-batch consent for sending any selected content to a hosted agent. A fully local session needs a local agent or local human review.

## Consequences and verification

Sparse frames can miss motion. Preserve provenance, let the agent request nearby samples and mark uncertain descriptions. Verify that refusing disclosure prevents text and image payloads from leaving the trusted environment.
