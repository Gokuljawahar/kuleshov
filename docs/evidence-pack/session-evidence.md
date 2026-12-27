# Session evidence and upload process

## What the local audit found

The audit matched the Kuleshov working directory in eight December 2026 Codex session journals. It found 98 task starts, 97 turns with a recorded prompt, 97 with a public assistant message, and 97 with a recorded completion or abort. All 98 had recorded token usage and a model. Reasoning effort was present for 87. The last captured turn was still open, so its end time is Unknown and its token values are partial as of capture. These are turn-level results and do not establish a one-to-one match with every task-ledger row.

Read timestamps from the journal events, model and effort from turn context, and prompts and public responses from recorded chat messages. Token counts use the difference between cumulative input, output and total token counters at successive turn boundaries. Start at zero only for a session's first recorded turn when no prior counter exists. When a counter is missing, resets, or cannot safely be attributed, record Unknown. Retain partial status for open turns. Use recorded timestamps for chat messages and never infer tokens per message from a turn total.

## Local review and upload

1. Read only project-matching session records. Keep originals in the local Codex session store. Exclude unrelated work, developer instructions, internal reasoning, tool payloads, and assistant content outside public commentary and final responses.
2. Review candidate prompts and responses locally. Remove credentials and tokens used for access, personal data, private footage details, local absolute paths, and internal session identifiers. Keep the original timestamp and mark withheld content clearly. Include approved excerpts or redacted exchanges with the task's capability and linked outcome. Distinguish a capability recorded in task evidence from one that cannot be attributed to a turn.
3. Assemble one local PDF with the eight stages in the official order, the model-effort ledger, and the redacted session appendix. Verify that it opens, that its size is below 10 MB, and that redactions key off the original records. Use Unknown only for fields absent from or not attributable in those records. For this draft, unreviewed message text is withheld. The draft is not a complete publishing copy of the chats.
4. Keep the PDF, intermediate audit data, and any transcripts out of Git. Review the local draft before sharing it. Only the process, findings, model-effort notes, and links belong in this public repository.

[Official project form](https://docs.google.com/forms/d/e/1FAIpQLScmhNGybHj5MBDIqfYy_u_bZWBR7xec9_VbiInaSVbRYESVjg/viewform) | [Evidence index](README.md) | [Model and effort log](model-effort-log.md)
