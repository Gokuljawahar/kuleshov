# Build with Codex judging rubric

## Official facts

- [Challenge page](https://www.geeksforgeeks.org/build-with-codex-access-code#challenge)
- [Project form](https://docs.google.com/forms/d/e/1FAIpQLScmhNGybHj5MBDIqfYy_u_bZWBR7xec9_VbiInaSVbRYESVjg/viewform)
- Stages, in order: Understand, Plan, Build, Test, Review, Document, Ship, Automate.
- Deadline: one month from the 10 December 2026 workshop. Treat 10 January 2027 as our calculated date and aim to finish earlier.

| Criterion | Weight |
| --- | ---: |
| Lifecycle Coverage and Depth | 30 |
| Codex Capability Use and Fit | 25 |
| Model and Reasoning-Effort Discipline | 20 |
| Working Result and Engineering Craft | 15 |
| Problem Worth Solving and Originality | 10 |
| **Total** | **100** |

## Unofficial internal checks

### 1. Lifecycle, 30

Score each of the eight official stages from 0 to 3. Multiply the sum by 30 / 24.

- 0 = no evidence
- 1 = claim only
- 2 = linked artifact
- 3 = linked artifact, Codex's role, a decision or iteration, and a verified outcome

### 2. Capability, 25

Score each check from 0 to 5.

- 2a. Capabilities used are proven by links.
- 2b. Each one suited its task, with a reason.
- 2c. AGENTS.md and skills shaped real work.
- 2d. Codex review produced findings that were resolved.
- 2e. At least one automation is useful and has actually run.

### 3. Model and effort, 20

Score each check from 0 to 5.

- 3a. Every task has a model and effort, or an honest "Unknown".
- 3b. Each rationale is specific to the task.
- 3c. Effort matches difficulty and risk.
- 3d. Outcomes are recorded, including any change of model or effort.

### 4. Working result, 15

Score each check from 0 to 5.

- 4a. A stranger can install and run it from public instructions.
- 4b. Tests and CI pass on the current commit.
- 4c. Errors, source-file safety and known limits are handled and documented.

### 5. Problem and originality, 10

Score each check from 0 to 5.

- 5a. The problem and user are specific and backed by evidence.
- 5b. The difference from existing tools is clear and demonstrated.

## Unofficial scoring rules

- Every point needs a repo path, commit, PR, CI run or release link. No link means 0 for that check.
- Planned work scores 0. If evidence is ambiguous, choose the lower score.
- Never invent or backdate prompts, tokens, times, models, reviews or results. Write "Unknown" when the data is missing.
- Never change the checks to raise a score.
- Always call the result an internal estimate, not a GeeksforGeeks score.
