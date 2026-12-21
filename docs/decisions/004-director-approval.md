# 004 · Bind director approval to an exact action

**Status** — Proposed for director review, 21 December 2026.

## Context

A conversational “yes” can refer to an earlier cut, a different cost or a preview instead of delivery. Media can also contain untrusted instructions.

## Decision

A trusted director-controlled surface issues a scoped receipt tied to the project, actor, action, revision, settings, limits and expiry. Verify it before execution and publication. Never accept model-authored consent. Permit bounded batches with a clear cancel action.

## Consequences and verification

Clients without trusted confirmation require a separate local review step. Test rejection, replay, changed destinations, revised plans, budget overruns and expiry. Direct access to project files requires separate OS isolation.
