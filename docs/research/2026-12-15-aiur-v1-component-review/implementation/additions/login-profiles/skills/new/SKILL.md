---
name: new
description: Plan one fresh Claude Code chat in a chosen folder on the selected local login.
disable-model-invocation: true
---

# Start a new chat

**V1 design draft.** [Scope and availability](../../SKILLS.md)

1. Resolve the folder named by the person. If absent, ask before creating it. Resolve the [requested login](../../CONTRACT.md#first-supported-case) without scanning other conversations. Use the current verified account unless another was requested.
2. Check the [receiving context](../../CONTRACT.md#b-open-a-chat) before sending work. Open one new chat. Leave siblings and the caller unchanged. If the tools cannot start a terminal, give the owner the local next step.
3. Report the chosen alias and whether the chat opened, needs the person or has an uncertain result. Check the same launch before retrying. Remote Control requires an explicit request. Return any attach hint privately.

A fresh chat receives no history. For a requested continuation use [`/switch-login`](../switch-login/SKILL.md).
