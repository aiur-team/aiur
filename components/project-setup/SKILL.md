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

**Subscription only.** Either official client can use its own eligible sign-in without a developer key or second provider. Check effective billing and permissions through client status without collecting credentials or starting a paid turn. If billing is uncertain, keep the preview offline. Never switch payers. If cloud automation is missing, offer an authorized manual handoff with the repository, revision, task, limits and expected evidence. Preserve any required location. Denied access stops that action.
