---
name: aiur-init
description: Preview the minimum setup for one project. Use when an owner wants local guidance, one capability or an explanation of what they can skip.
---

# Choose the project scope

Identify the owner's project, client and requested operation. **Preview only.** Never edit files, install packages, run lifecycle scripts or start a worker. If the host cannot confirm the workspace root, stop and ask which checkout to use. Cancellation ends the preview.

**Select only what the owner requested.** These examples use simulated manifests in a clean project. Neither operation needs a tracker. Skip tracker prompts and enrollment.

| Owner's request | Select | Proposed changes |
| --- | --- | --- |
| “Help me plan.” | `aiur-plan` | One local skill. No package install or settings change. |
| “Prewarm this workspace.” | `BO-27` | One native package, `@aiur/workspace-prewarming@1.1.0`, and one setting in `.aiur/prewarm.json` to enable it. |
| “Help me plan, but skip the prewarming tool.” | `aiur-plan` | Use the guide alone to list the goal, steps and acceptance check. Skip preparing a reusable workspace. A later checkout can still start cold. |

Preview the planning guide at the chosen client's project path, such as `.claude/skills/aiur-plan/SKILL.md` for Claude Code alone or `.agents/skills/aiur-plan/SKILL.md` for Codex alone. Reuse a matching guide already in place. Skill Manager owns delivery of the selected skill and required references.

1. **Read the inputs.** Get effective settings and their origins from Configuration. Compare the selected contributions with the target's native manifests and lockfile, such as `package.json` and `package-lock.json` for npm. Include only dependencies required for this operation on this host. Leave version resolution, compatibility, lockfiles and installation to the project's package manager. An installed, compatible copy of the requested version needs no install step.
2. **Call `previewSetup`** with the canonical root, selected IDs, verified manifests, origins, observed file hashes, package states and base digest. Use `null` only for confirmed absence. On `choose_scope`, explain which defaults point elsewhere and offer project scope. Retry with `scope: 'project'` only if chosen. On `conflict`, report the missing or conflicting evidence and refresh it before retrying.
3. **Show the plan.** Name the target, scope, sources and selected revisions. Separate file diffs from native steps. List required permissions, checks and deferred packages with reasons. Return the base and plan digests. Stop here. Applying requires approval of this exact plan. If inputs change, preview again.

### Preview access only when requested

Keep the dashboard on loopback by default. Use `@aiur/project-setup/access` with a trusted offline host. Preview one choice at a time with `previewAccess`. Never start a tunnel, change DNS, request secrets or infer sign-in from a URL.

| Choice | What to show |
| --- | --- |
| Local | Loopback dashboard. No outside probe. |
| Tailscale Serve | Private dashboard. The host still checks each browser session. |
| Tailscale Funnel | Public Build Order path only, by explicit choice. Keep login and all admin routes private. |
| Cloudflare Tunnel | Separate public POST for the selected repository's signed GitHub hook. The offline example handles issue comments. |

Show the exact audience, method, endpoint, local target, expiry and rollback. Report listener, mapping, outside response and sign-in separately. A 401 shows a responding listener. An expired mapping can still exist. Stay local on missing evidence. Keep approved polling available if hooks stop.

Keep the installation receipt with the owner. A remote handoff needs a current route grant for that receipt, slot revision and settings. Recheck the browser session separately, including before returning a page.

After a lost response, use `recoverAccess` with the original preview for readback only. An unknown result remains unresolved. Preview removal with the exact installation receipt. Stop for separate approval.

#### Restore a private link after a port change

A restart can move the dashboard to another local port. The saved link then shows `occupied slot` and stops working. That grants no edit. Continue only if this is the single gap and the owner still has the original preview and its receipt.

1. Read the machine again with `inspectGateway`, the current clock and the live grant. Call `recoverAccess` with the original preview. Continue only if the result equals the saved receipt.
2. Preview the new port and keep its route as the intended repair. Only the port and the expiry may differ from the saved route. Preview the removal through [`savedSlot`](https://github.com/aiur-team/aiur/blob/v1/components/project-setup/examples/restore-link.ts) with that receipt. It shows the saved port and expiry only while the live reading still asks for this repair. Get approval for this exact plan and apply it through the same view.
3. After `removed`, read the machine again. Preview the new port on the unchanged host, show the target and expiry, get a second approval and apply it. The private address stays the same.
4. Read the machine once more. Then the owner can issue a route grant for the new receipt. The old grant opens nothing.

Leave the slot alone if the machine is denied, stale, replaced or rebooted, or does not tell its boot ID, or if the installation, target or revision differs. If the port, expiry or login changes on the way, start again. Never copy a receipt from the live slot. After a lost reply, read back with `recoverAccess` and the preview of that step. The [example](https://github.com/aiur-team/aiur/blob/v1/components/project-setup/features.test.mts) simulates the native slot, the transport and the clock. It touches no real link.

### Find a second machine only when requested

Use `listDestinations` from `@aiur/project-setup/destinations` with the trusted host of Machine Gateway. Its registry is enough when no platform tool is available. Never scan a network, enroll a machine or fill the registry from a cached hint. A machine that is not enrolled or not permitted is left out. Pass an ID as `named` only if the operator typed it, to show why it cannot be used.

Show each machine with its state and the age of the reading. Offer only `ready` ones and let the owner choose. Then call `selectDestination` for that row. On any other state, give the reason and list again. A selection grants no access and reserves no place. The receiver decides again when work starts.

**Subscription only.** Either official client can use its own eligible sign-in without a developer key or second provider. Check effective billing and permissions through client status without collecting credentials or starting a paid turn. If billing is uncertain, keep the preview offline. Never switch payers. If cloud automation is missing, offer an authorized manual handoff with the repository, revision, task, limits and expected evidence. Preserve any required location. Denied access stops that action.
