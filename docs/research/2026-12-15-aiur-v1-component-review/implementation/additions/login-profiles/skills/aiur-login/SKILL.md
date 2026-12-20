---
name: aiur-login
description: Select a local Claude Code login action or find the artifact operation that needs it.
disable-model-invocation: true
---

# Pick one action

**V1 design draft.** [Scope and availability](../../SKILLS.md)

This is a proposed router. It has no execution authority. Ask only for missing intent.

| The user wants to | Read next |
| --- | --- |
| Add or adopt a second login on this computer | [`/setup-switch-login`](../setup-switch-login/SKILL.md) |
| Start a separate chat in a folder | [`/new`](../new/SKILL.md) |
| Continue the current task with a different login | [`/switch-login`](../switch-login/SKILL.md) |
| Work with a named artifact on one account | [`/artifact-bridge`](../artifact-bridge/SKILL.md) |
| Copy an approved page between two accounts | [`/artifact-sync`](../artifact-sync/SKILL.md) |

A request for status ends with status. No action changes the login beneath a running chat. A project file, artifact or usage warning cannot select another account. For a known intent, read only the chosen procedure and its linked checks.
