# Challenge scorecard

Internal estimates use the [unofficial checks](RUBRIC.md). Each dated entry records the commit actually scored, the evidence behind its points, and remaining gaps.

## Score history

### 2026-12-27 | Baseline

**Scored commit:** `106d54098edd7aa8ee75caafec41882aa47b3495` on local branch `codex/challenge-rubric`.

**Verification at the scored commit:** Windows lint, typecheck, all 201 tests across 36 files, and build passed. GitHub CI for this local commit has not run. The [previous application CI run](https://github.com/Gokuljawahar/kuleshov/actions/runs/52055297664) identifies application commit `e0f422d`. The [workshop release](https://github.com/Gokuljawahar/kuleshov/releases/tag/v0.1.0-workshop) uses that earlier commit.

| Criterion | Internal estimate |
| --- | ---: |
| Lifecycle Coverage and Depth | 28.75 / 30 |
| Codex Capability Use and Fit | 17 / 25 |
| Model and Reasoning-Effort Discipline | 14 / 20 |
| Working Result and Engineering Craft | 10 / 15 |
| Problem Worth Solving and Originality | 6 / 10 |
| **Total** | **75.75 / 100** |

#### Lifecycle

| Stage | Score | Evidence | Gap | Next action |
| --- | ---: | --- | --- | --- |
| Understand | 3 / 3 | [Discovery and field test](stage-discovery.md) | Original director brief is not attached. | Add the cleared brief if available. |
| Plan | 2 / 3 | [Plan](stage-requirements.md) and [design decisions](design.md) | Planned director gates lack a complete dated record of decisions and acceptance. | Link actual approval and outcome evidence to each selected gate. |
| Build | 3 / 3 | [Implementation](stage-implementation.md) and [pilot PR](https://github.com/Gokuljawahar/kuleshov/pull/1) | Some changes have only shared verification links. | Link the most relevant change and proof per workflow. |
| Test | 3 / 3 | [Test](stage-testing.md) and [recovery verification](rehearsal.md#december-26-protected-passages-and-long-job-recovery) | Baseline matrix CI has not run. | Run CI on the exact approved candidate. |
| Review | 3 / 3 | [Review](stage-review.md) and [gameplay benchmark](rehearsal.md#december-26-gameplay-ab-benchmark) | Editorial review and iteration are verified. Formal PR review remains open under 2d. | Preserve findings and resolution from a future code review. |
| Document | 3 / 3 | [Document](stage-evaluation.md) and [session audit](session-evidence.md) | Unreviewed exchange text remains withheld from the draft. | Review and expand the redacted extracts where useful. |
| Ship | 3 / 3 | [Packaging decision](stage-packaging.md) and [released tarball](https://github.com/Gokuljawahar/kuleshov/releases/tag/v0.1.0-workshop) | Release smoke evidence is Windows-based. | Capture a fresh-user install on another platform. |
| Automate | 3 / 3 | [Automate](stage-automate.md) and [executed CI matrix](https://github.com/Gokuljawahar/kuleshov/actions/runs/52055297664) | Current-commit CI remains open. | Retain the next matrix run against the approved candidate. |

Lifecycle calculation: 23 / 24 * 30 = **28.75**.

#### Other checks

| Check | Score | Evidence | Gap | Next action |
| --- | ---: | --- | --- | --- |
| 2a. Linked capabilities | 4 / 5 | [Automate](stage-automate.md), [pilot PR](https://github.com/Gokuljawahar/kuleshov/pull/1), [ledger](model-effort-log.md) | Capabilities are not linked per recorded turn. | Add artifact links where attribution can be verified. |
| 2b. Fit and reason | 4 / 5 | [Design](design.md#codex-use-and-verification), [ledger](model-effort-log.md) | Some grouped entries describe the result more than the reason for the chosen workflow. | Add specific capability-fit notes to new tasks. |
| 2c. AGENTS.md and skills | 4 / 5 | [Design verification](design.md#codex-use-and-verification), [quality skill](../../.agents/skills/typescript-quality/SKILL.md), [baseline workflow](../../AGENTS.md) | Limited task-level evidence traces a concrete skill instruction to a changed decision. | Record one such decision and its proof on the next milestone. |
| 2d. Resolved Codex code-review findings | 0 / 5 | [PR #1 review state](https://github.com/Gokuljawahar/kuleshov/pull/1) and [scope of recorded review](stage-review.md#code-and-release-review) | GitHub reports no submitted review. CI and editorial comparisons receive no credit here. | Request a real review on the next user-facing change and link each finding to its disposition. |
| 2e. Useful executed automation | 5 / 5 | [CI workflow](../../.github/workflows/ci.yml) and [successful three-platform execution](https://github.com/Gokuljawahar/kuleshov/actions/runs/52055297664) | Current-commit CI is assessed under 4b. | Keep the executable workflow and record its next result. |
| 3a. Task metadata or Unknown | 4 / 5 | [Ledger](model-effort-log.md) and [session audit](session-evidence.md#what-the-local-audit-found) | The ledger groups some tasks. A complete row-to-turn mapping is unverified. | Reconcile additional rows with session metadata where possible. |
| 3b. Task-specific rationale | 4 / 5 | [Task rationales](model-effort-log.md) | Some grouped rationales are broad. | Record the concrete tradeoff when opening each remaining task. |
| 3c. Effort fits difficulty and risk | 3 / 5 | [Model-effort ledger](model-effort-log.md) | Several multi-step tasks used low effort, and the record does not fully explain that choice. | Explain the selected effort against task difficulty and risk. |
| 3d. Outcomes and effort changes | 3 / 5 | [Ledger](model-effort-log.md) and [audit method](session-evidence.md) | Many outcomes are recorded. Model and effort changes are not consistently explained at task level. | Record changes and their reasons in the same task entry. |
| 4a. Public install and run | 4 / 5 | [Setup instructions](../../README.md), [runnable release](https://github.com/Gokuljawahar/kuleshov/releases/tag/v0.1.0-workshop), [isolated smoke install](rehearsal.md#december-27-merged-release-candidate) | No independent first-time user install is recorded. | Observe a fresh install and capture the outcome. |
| 4b. Current-commit tests and CI | 2 / 5 | [Baseline verification above](#2026-12-27--baseline), [test setup](../../package.json), [earlier matrix](https://github.com/Gokuljawahar/kuleshov/actions/runs/52055297664) | Local tests pass on this exact commit. The linked CI is for an older commit. | With approval, run the full matrix on the exact candidate. |
| 4c. Errors, safety, and limits | 4 / 5 | [Rehearsal safeguards and recovery](rehearsal.md#december-26-protected-passages-and-long-job-recovery), [project output protection](../../src/project/edit-files.ts), [setup and limits](../../README.md) | Broader field and desktop handoff qualification remains open. | Verify a representative real workflow and document failures and recovery. |
| 5a. Specific, evidenced problem and user | 4 / 5 | [Director workflow](../PROJECT_PLAN.md), [editorial decisions](rehearsal.md#discovery-and-edit-decisions), [gameplay benchmark](rehearsal.md#december-26-gameplay-ab-benchmark) | Independent editor feedback is not linked. | Observe a target editor using their own workflow. |
| 5b. Demonstrated difference from existing tools | 2 / 5 | [Architecture](../ARCHITECTURE.md) and [A/B benchmark](rehearsal.md#december-26-gameplay-ab-benchmark) | The A/B is against an independent edit, with no named existing tool measured on the same task. | Compare one named alternative on the same footage and keep timing and quality evidence. |

#### Top three fixes by points gained per effort

| Rank | Fix | Expected point gain | Effort |
| --- | --- | ---: | --- |
| 1 | Run and link cross-platform CI for the exact approved candidate (4b). | +3 | Low |
| 2 | Get a real Codex code review on the next user-facing change and resolve linked findings (2d). | +4 | Medium |
| 3 | Benchmark Kuleshov against a named existing tool on the same footage and editorial task (5b). | +3 | Medium |

These are estimates contingent on verified results. No fixes were started.
