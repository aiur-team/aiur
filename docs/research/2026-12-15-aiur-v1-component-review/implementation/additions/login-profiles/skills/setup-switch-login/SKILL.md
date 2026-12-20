---
name: setup-switch-login
description: Guide an explicitly requested second Claude.ai sign-in on this machine.
disable-model-invocation: true
---

# Add a second login

**V1 design draft.** [Scope and availability](../../SKILLS.md)

1. Confirm the host, intended profile name and whether this is a new or existing directory. Preview changes under the [local rules](../../CONTRACT.md#local-choices). Keep the native default. If directories overlap, a name conflicts or ownership is unclear, stop.
2. With consent, let the owner complete the native interactive sign-in for that profile. Never request a secret. A cancelled flow leaves the current binding alone.
3. Follow the [identity check](../../CONTRACT.md#a-set-up-or-adopt). Distinguish a provider-confirmed match from a one-chat manual confirmation. Do not register an ambiguous or duplicate account.
4. Return the confirmed local name or the one step still needed. Offer optional shortcuts separately. Repeating an unchanged setup changes nothing.

Do not link history, settings, permissions or provider state. This action opens no work chat and copies no artifact.
