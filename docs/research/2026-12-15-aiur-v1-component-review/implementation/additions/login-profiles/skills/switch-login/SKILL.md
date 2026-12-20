---
name: switch-login
description: Guide one supervised handoff between authorized Claude Code logins while preserving the source.
disable-model-invocation: true
---

# Hand off the current task

**V1 design draft.** [Scope and availability](../../SKILLS.md)

1. Confirm the affected chat, intended destination and approved context. Honor a prior instruction only within its exact condition and scope. A low allowance alone authorizes nothing. Pause work on this task. Preserve the source and unrelated chats.
2. Follow the [handoff checks](../../CONTRACT.md#c-switch-one-conversation). A native continuation needs provider approval and a distinct session. If unavailable, offer a fresh chat with just a summary the person reviews. Never change provider ownership, trust or access.
3. Require an answer from the expected target before offering to close this chat. Default to keeping it. An uncertain launch requires reconciliation using the same key. Do not start another worker.
4. Report the outcome and any next decision. Resume source work only after checking the destination is inactive.

A switch grants no work claim, spending authority or artifact transfer.
