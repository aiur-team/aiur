# Let a Claude lead work with Claude and Codex

[Before the first assignment](PRIORITIES.md) · [Read one role](ROLES.md) · [Agent Runner](../components/BO-01.md) · [Provider inventory](PROVIDERS.md)

**Research · 20 December 2026.** The routes below are available in upstream documentation. Check installed versions, local authority, actual capabilities and spend before use. This study started no provider, installed no plugin and measured no speedup.

## Before choosing a transport

Use the [directional matrix](CLOUD.md#who-can-message-whom). Prefer native child tools. A local Claude lead can also use a granted Codex thread without shared chat or tmux. Verify the expected turn and return path. A successful enqueue may leave a worker asleep. Reconcile before any resend.

## One ticket and one writer

Imagine a Claude lead reviewing [#9061](https://github.com/aiur-team/aiur/issues/9061). It can do this alone. If the owner later approves delegation, choose a helper for a question with a distinct answer. Use the same B and H revisions throughout. B is the authorized V1 base, H the reviewed candidate.

1. Have the lead read `node docs/v1.mts role lead`, `node docs/v1.mts 9061` and the current ticket. Check active owners, including another assignment touching the same effect. Name a time and cost bound including review. An unknown allowance cannot be spent.
2. For an ambiguous requirement give one read-only Claude worker the [research brief](ROLES.md#research) and the exact spec section. Ask whether a changed deadline may reuse an old key. Expect a conflict and zero launches. Reject a finding without the example and source.
3. For a code change choose **one** writer and send the [code brief](ROLES.md#code), allowed paths and one failing case. The lead can keep that role or give it to one authorized Claude or Codex session. The reviewer does not also implement. A small change seldom needs both helpers.
4. After a committed change, a Codex reviewer can independently challenge the diff against B. Give it the [review brief](ROLES.md#review) and ask for a way to get two launches from one key. Require a path, a reproducer and the actual H. Recheck any revised H.
5. Verify the result in the owning checkout. Report outcome, unresolved risks and actual spend including retries. Close the assignment only after the approved result is independently visible. Preserve the existing review and merge authority.

**Sample bounded brief**

> Read only. Review #9061 at H against V1 base B. You may read the reservation implementation, its test and the linked spec. No external requests, writes or delegation. Return one counterexample for the same key with a changed deadline, or state the observed guard. Stop at the agreed limit and report incomplete coverage.

Replace B, H, the limit and scope with concrete values before handoff. Do not paste raw transcripts, private instructions, credentials or unrestricted tool configuration. If the helper cannot receive the necessary scope safely, use the lead.

[Check the boundary](../integration/HARNESS.md#when-review-should-be-independent). A read-only brief does not remove inherited tools. Keep private context out until the session can enforce the selected scope.

## Native routes

| Need | Current route | Limit |
| --- | --- | --- |
| One parallel investigation | Ask Claude’s [Agent tool](https://code.claude.com/docs/en/sub-agents#run-subagents-in-foreground-or-background) for a named custom reviewer in the background. Give it the exact file, decision and negative example. The answer returns in a later turn. | [Forks inherit conversation and tools](https://code.claude.com/docs/en/sub-agents#available-tools). Use a regular custom subagent for restricted context. [Agent teams](https://code.claude.com/docs/en/agents) are experimental and unnecessary for this. |
| Survive closing the terminal | In a trusted checkout, [Claude agent view](https://code.claude.com/docs/en/agent-view#dispatch-an-agent-from-your-shell) offers `claude --bg` for a separate local session. Inspect `claude agents --json --all` and `claude logs <id>` before acting. | Research preview. [Done means a turn finished](https://code.claude.com/docs/en/agent-view#read-session-state-from-a-script). The supervisor may restart a worker. Even resuming by UUID with `--bg` can create a copy. |
| A second model reviews a committed diff | With [OpenAI’s local plugin](https://github.com/openai/codex-plugin-cc/blob/db52e28f4d9ded852ab3942cea316258ae4ef346/README.md#install), use `/codex:review --base <V1-base-ref> --background`, then `/codex:status <job-id>` and `/codex:result <job-id>`. Use adversarial review for a specific question. | The [review runs read-only and ephemeral](https://github.com/openai/codex-plugin-cc/blob/db52e28f4d9ded852ab3942cea316258ae4ef346/plugins/codex/scripts/lib/codex.mjs#L1002-L1030). It uses local Codex login and the same checkout. No connection to an existing Codex Cloud thread is implied. |

**Pin the working tree.** Claude [defaults to the remote default branch](https://code.claude.com/docs/en/worktrees#choose-the-base-branch), which can land on V0. From an approved checkout use `worktree.baseRef` set to `head` if supported, or explicitly choose the authorized commit for each Git worktree.

Check repository, branch, root, `git rev-parse HEAD` and `git merge-base --is-ancestor <B> HEAD` inside the worker. In a shallow checkout obtain enough V1 history to verify B first. Keep the [review base explicit](https://github.com/openai/codex-plugin-cc/blob/db52e28f4d9ded852ab3942cea316258ae4ef346/plugins/codex/scripts/lib/git.mjs#L135-L188). A branch name alone cannot establish H.

## Permissions and role delivery

Use a named [project or session reviewer](https://code.claude.com/docs/en/sub-agents#choose-the-subagent-scope) with `tools: Read, Grep, Glob` where available. Exclude shells, writer tools, remote actions and further delegation. Restrict sensitive inputs separately. [Parent permission modes](https://code.claude.com/docs/en/sub-agents#permission-modes) can override a child’s requested mode.

[Claude custom agents](https://code.claude.com/docs/en/sub-agents#what-loads-at-startup) can start fresh. Built-ins skip preloading. [Preloading](https://code.claude.com/docs/en/sub-agents#preload-skills-into-subagents) can silently skip an unavailable skill. Check the selected bytes, actual session and effective tools. A [start hook](https://code.claude.com/docs/en/hooks#subagentstart) cannot certify delivery.

Keep [Claude’s instructions](https://code.claude.com/docs/en/memory#agents-md) and [Codex’s instructions](https://learn.chatgpt.com/docs/agent-configuration/agents-md) aligned through one AGENTS.md. For a reader without shell access the lead supplies the chosen card and permitted context directly. A handoff checklist helps a human supervise today. A worker echo is insufficient for V1 delivery proof.

## Choose the Codex route

[Plugin 1.0.6](https://github.com/openai/codex-plugin-cc/blob/db52e28f4d9ded852ab3942cea316258ae4ef346/plugins/codex/.claude-plugin/plugin.json) needs Node 18.18+ and authenticated local Codex. Use review first. [Rescue defaults toward writes](https://github.com/openai/codex-plugin-cc/blob/db52e28f4d9ded852ab3942cea316258ae4ef346/plugins/codex/agents/codex-rescue.md#L34-L38) and maps resume to the last thread. Reserve it for separately authorized work with a dedicated checkout, fresh thread and explicit scope.

Avoid [transcript transfer](https://github.com/openai/codex-plugin-cc/blob/db52e28f4d9ded852ab3942cea316258ae4ef346/README.md#codextransfer) and the optional [Stop review loop](https://github.com/openai/codex-plugin-cc/blob/db52e28f4d9ded852ab3942cea316258ae4ef346/README.md#enabling-review-gate) by default.

For a bounded report without the plugin, [codex exec](https://learn.chatgpt.com/docs/non-interactive-mode) accepts the scoped brief on stdin and `--sandbox read-only --json -o <private-result> -`. Review effective configuration and any remote tools separately. Keep raw events private.

For an authorized Codex writer, use a separate trusted checkout and scoped writable session. Review its effective sandbox and tool grants. Bind the child task to the approved output and inspect the resulting diff. Do not enable unattended approvals. A Claude coordinator can use the installed client without a new bridge. [Check current MCP support](https://learn.chatgpt.com/docs/mcp-server) before using an older integration recipe.

## Recovery and proof

[Claude can run again under the same agent ID](https://code.claude.com/docs/en/sub-agents#resume-subagents). The plugin [prunes local jobs](https://github.com/openai/codex-plugin-cc/blob/db52e28f4d9ded852ab3942cea316258ae4ef346/plugins/codex/scripts/lib/state.mjs#L80-L114) and [can report cancellation after an unsuccessful interrupt](https://github.com/openai/codex-plugin-cc/blob/db52e28f4d9ded852ab3942cea316258ae4ef346/plugins/codex/scripts/codex-companion.mjs#L969-L1019).

Record the original handle, scope and result reference in a trusted location. On loss, inspect that job and its exact output. An absent or ambiguous result leaves the attempt unresolved. Do not repeat a write, launch a replacement or count the run as verified. [#9064 needs independent evidence](PROVIDER.md) before this becomes a V1 self-build route.

## How a worker gets the right brief

**Source review · 20 December 2026.** Aiur V0 at its archive and Open Game Maker at [`88391f5`](https://github.com/its-everdred/open-game-maker/blob/88391f569b95e65420968af71c3baabff4593dc8/skills/gm-core/references/roles.md#L10-L29). These are source and fixture observations. They establish no live provider behavior.

| What exists | What to keep or change in V1 |
| --- | --- |
| OGM’s [role rows](https://github.com/its-everdred/open-game-maker/blob/88391f569b95e65420968af71c3baabff4593dc8/skills/gm-core/references/roles.md#L10-L29) list 18 roles and 45 distinct mandatory skills. Combining UI and design yields ten distinct names. [Phase and game mappings](https://github.com/its-everdred/open-game-maker/blob/88391f569b95e65420968af71c3baabff4593dc8/packages/game-repo-template/src/roles.ts#L40-L63) add context. | Parse just the role table, split its final column on commas and count unique names. Keep the vocabulary in the project. Resolve the current step and deduplicate shared guides. |
| The [feature router](https://github.com/its-everdred/open-game-maker/blob/88391f569b95e65420968af71c3baabff4593dc8/services/builder/src/intake/feature-role-routing.ts#L47-L69) prefers explicit roles, prioritizes UI and design, then skips candidates that exceed any phase budget. [Tests](https://github.com/its-everdred/open-game-maker/blob/88391f569b95e65420968af71c3baabff4593dc8/services/builder/test/intake/feature-role-routing.test.ts#L43-L53) combine UI and audio. | BO-40 preserves explicit roles and separately explains inferred ones. Preview missing bytes for the active step. Trim suggestions first. Never discard a mandatory role silently. |
| V0 [loads by label, lane and feature](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_skills/preload.ex#L245-L263). The [mapping comment](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/config/skills_mapping.ex#L32-L38) suggests a stricter guarantee than the observed checks. The [tests](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/agent_runner/skill_gate_test.exs#L59-L95) allow remote dispatch and strict overflow. [Resume](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_skills/delivered.ex#L11-L41) records mapped names. | BO-41 resolves pinned content. BO-01 checks delivery to the actual receiving session. Recheck after an account, session, role or digest change. A listing cannot establish delivery or execution. |
| OGM [checks conflicts and supersession](https://github.com/its-everdred/open-game-maker/blob/88391f569b95e65420968af71c3baabff4593dc8/packages/gm-cli/src/preferences.ts#L84-L127). Its [renderer](https://github.com/its-everdred/open-game-maker/blob/88391f569b95e65420968af71c3baabff4593dc8/packages/gm-cli/src/preferences.ts#L170-L185) includes every active preference and asks the worker to select applicable entries. | Apply project, actor and task scope before sending text. Retain the source revision. Project taste can rank permitted tools. It cannot authorize access, spending or review exceptions. |
| V0’s [dashboard workflow](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/design/README.md#L3-L20) calls for Claude Design and shared components. The [dispatch gate](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/dispatch_policy/design_gate.ex#L12-L28) tests labels and a nonempty design line. | For a new dashboard design, prefer an authorized Claude Design session. For implementation, reuse the verified export and existing controls. A required design with no accessible source delays only its dependents. |
| OGM [distinguishes screens from scene mocks](https://github.com/its-everdred/open-game-maker/blob/88391f569b95e65420968af71c3baabff4593dc8/skills/gm-design-loop/SKILL.md#L20-L25). Its broker [checks pack rights](https://github.com/its-everdred/open-game-maker/blob/88391f569b95e65420968af71c3baabff4593dc8/services/mock-broker/mock_broker.py#L68-L75) and [uses Codex for images](https://github.com/its-everdred/open-game-maker/blob/88391f569b95e65420968af71c3baabff4593dc8/services/mock-broker/mock_broker.py#L165-L186). [Prototype instructions](https://github.com/its-everdred/open-game-maker/blob/88391f569b95e65420968af71c3baabff4593dc8/skills/gm-design-prototype/SKILL.md#L8-L14) require an equipped session. | Prefer the authorized image broker for a scene still. Refuse an ineligible reference without uploading it. A missing canvas can prompt a scoped handoff. Denial rules out a workaround. Keep the Executor optional. |
| OGM [updates effort as phases change](https://github.com/its-everdred/open-game-maker/blob/88391f569b95e65420968af71c3baabff4593dc8/tools/review-page/src/phase.ts#L27-L42). The [coding guide](https://github.com/its-everdred/open-game-maker/blob/88391f569b95e65420968af71c3baabff4593dc8/skills/gm-design-implement/SKILL.md#L12-L18) uses exported source. The [audio guide](https://github.com/its-everdred/open-game-maker/blob/88391f569b95e65420968af71c3baabff4593dc8/skills/gm-audio/SKILL.md#L12-L21) asks for rights checks and audition. | Keep model pins separate from effort. A coding worker can use the approved export without edit access to the design tool. An audio worker can prepare a cleared cue against the agreed event. Missing playback leaves the listening check open. |

## Changing roles

One ticket can span design, implementation and review. A task lead or an agent can notice a new specialty when the intended result changes. Recheck on the next affected step, including in the same session. Skip repeated classification on ordinary turns.

- **Select.** Preserve the explicit assignment. Apply known project mappings to the step. A suggestion cannot displace a requirement. If the mapping is ambiguous, explain the gap and continue independent work.
- **Prepare.** Resolve the small set of required instructions. Reuse a delivery receipt only for matching content, scope and a session that still has it. Confirm any new requirement before acting. A missing optional guide adds no hold.
- **Check authority.** Reuse the attempt when the bound role, intent and effective grant already cover that step. A new profile can narrow tools. It grants none. If the step needs a changed bound role, broader permissions, a different payer or new scope, checkpoint and reconcile before a separately authorized attempt.
- **Report.** Show the assignment source, required guide revision and delivery result. Keep the [original time and spend limits](CLOUD.md#remaining-limits) on resume. A ticket that spans roles still has one owner.

**Saved case.** Supply five assignments for design, audio, code, image and review. Each receives only its required guides. During code work an audio timing change emerges. Within an existing grant, deliver the newly required audio guidance once, even if a shared rule was already present. Withhold the audio edit if delivery fails. Keep a permitted code check moving. Repeat after a guide revision and a session change. Neither a list of available skills nor a previous session proves delivery.

[The V0 gate](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_runner/skill_gate.ex#L5-L29) left a gap for remote workers. Apply the same delivery test at every destination.

## Decisions to carry into V1

- **Separate role, preference, capability and permission.** Resolve explicit requirements before suggestions. Filter by actor, project, task, revision and step before disclosure. Retain the source, effective choice and reason. A model pin survives an effort change. An unavailable preference permits an equivalent authorized alternative only where allowed. Denial forbids bypass.
- **Preload just the active step.** [Build Order](../components/BO-40.md) carries the requested outcome and explicit role. [Skill Directory](../components/BO-42.md) finds a relevant action. [Skill Manager](../components/BO-41.md) resolves required pins once. The runner verifies receipt in the actual session. An overflow drops optional context first. A missing required pin leaves that step pending.
- **Keep project taste local.** The [project instructions](../integration/STEERING.md#use-it-in-one-checkout-today) own the preference. [Routing](../components/BO-20.md) checks capabilities. [Selection](../components/BO-24.md) ranks permitted options. Configuration supplies hard limits. One role can move between tools. None of these lookups justifies installing the entire factory.

**Regression to include.** On a UI and sound change, update the audio guide without renaming it, lose design access and reconnect on another machine. Require fresh delivery of the changed guide, zero unauthorized tool calls, one retained design reference and no repeat of verified code. A requirement affecting design cannot block independent audio work.
