---
name: artifact-sync
description: Plan a single approved page copy between distinct Claude logins through Artifact Bridge.
disable-model-invocation: true
---

# Copy one page

**V1 design draft.** [Scope and availability](../../SKILLS.md)

1. Confirm the exact source page and destination account. Verify two distinct effective accounts and permission to transfer that content. A name alone cannot establish identity.
2. Ask [Artifact Bridge](../../../../components/BO-63.md#interfaces) to apply the [copy and recovery checks](../../CONTRACT.md#artifact-actions). Each side can use its own authorized native tool or restricted helper. Stop on missing files or changed bindings.
3. Prefer a new page only when the provider can confirm its creation. An overwrite requires a named existing destination and a conditional revision check. Preserve the source.
4. Report a verified destination reference or the reason the copy stopped. Reconcile an uncertain write before any further action. Never retry on the strength of a timeout.

This is a one-time action. No ongoing synchronization, deletion or chat switch.
