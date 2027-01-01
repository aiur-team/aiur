# Let a Claude lead work with Claude and Codex

[Before the first assignment](PRIORITIES.md) · [Read one role](ROLES.md) · [Agent Runner](../components/BO-01.md) · [Provider inventory](PROVIDERS.md)

**Research updated 22 December 2026.** The provider examples reflect documentation and source inspection. Check installed versions, local authority, actual capabilities and spend before use. This study started no provider, installed no plugin and measured no speedup.

## Before choosing a transport

At transfer, [route the handoff](../integration/LANDING.md#route-the-handoff) by audience and evidence. [Recover without the original session](../integration/LANDING.md#recover-the-project) when a coordinator disappears.

Use the [directional matrix](CLOUD.md#who-can-message-whom) for evidence about a specific client. A local Claude lead can also use a granted Codex thread without shared chat or tmux.

## Local delegation

**The top-level agent decides.** Any lead can work directly or delegate within the assignment. Use the latest instructions, results and remaining limits to choose which questions need help, how many helpers to use and when to stop. Skip a planned helper if the answer has arrived. Ask the owner only for a reserved decision or a change outside the grant. [Supervised Donate](https://github.com/aiur-team/aiur/blob/v1/components/donate/SKILL.md) permits no automatic delegation.

Give each subagent a distinct result, the [current role and guides](#changing-roles), permitted evidence, tools, deadline and share of the original budget. Further delegation needs authority within that scope. Recheck changed inputs before acting on a reply. The lead verifies the combined result.

**Keep factory features available.** A direct task needs no Executor. In coordinated work, keep [claims and child attempts](../integration/COORDINATION.md#minimal-shared-evidence), [placement across gateways](../integration/GATEWAYS.md#project-affinity), [saved waits](PROGRESS.md#wait-for-a-commit) and [independent review](REVIEW-CYCLE.md) with their existing owners. A local choice cannot bypass those checks or create a second retry loop.

**Replay.** Give the lead permission to delegate. Supply a fresh answer before one helper starts. Race a listener for the remaining assignment and disconnect the lead. Expect one attempt, the original wait and review requirements, and no duplicate start on reconnect.

### Hand off one check

Use the trusted base. Send the [role brief](ROLES.md) and identify both the change under review and the original implementation ticket or packet. The original selects the spec. A follow-up or umbrella issue explains why the work is needed. Name the disputed behavior without handing the reviewer a conclusion. Include permissions, approved evidence, scope and where to reply. For incoming PRs supply the exact triage revision and restrictions. Repeat triage when it moves.

**Lead before launch.** When the step requires Verify, select its trusted entry and declare the linked procedure as required. Check the grants and pass the resolved text and digests with the role, packet and assignment. A link alone does not load a guide. A ready handle covers only the inputs its caller supplied. If a receipt is missing, retry the same step and withhold the first turn. [Run the offline handoff](https://github.com/aiur-team/aiur/blob/v1/components/group-runner/test/handoff.test.mts).

1. **Worker** confirms the base, active role, required skills and tools. Report a missing guide before relying on it. Read the local [skill index](https://github.com/aiur-team/aiur/blob/v1/CONTRIBUTING.md#engineering-skills) for the current action. Use the [Verify guide](https://github.com/aiur-team/aiur/blob/v1/components/verify/SKILL.md) when a rule needs a stronger check.
2. **Worker** returns the guide paths used, target revision, assertion, smallest distinguishing input, observed result and scope limits. Keep a model outcome separate from product behavior. For read-only review return the path, lines and reasoning. Never run an untrusted revision.
3. **Lead** compares the reported route with the approved guides. Check actual delivery where receipts exist. Independently replay a distinguishing case on the same trusted revision when allowed. Otherwise record the inspection and unresolved check. Route mismatches to the owner of the decision, skill or tool. Try the corrected route with a fresh worker.

[Observed handoffs and limits](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-26-worker-handoffs/README.md).

## Choose a worker

Check [one specific worker](../integration/DESTINATIONS.md#minimal-interface) against the entire brief. A local or hosted assignment, an executor suggestion and a peer claim use the same checks. A tool listing or share link cannot prove [artifact access](../integration/DESTINATIONS.md#read-the-actual-artifact).

**What will the caller need after launch?** A helper that reports to its lead can be ideal for a short investigation. Assigning it a creator’s ticket may break the creator’s ability to reach the worker.

1. **Read the assignment.** Confirm delegation is permitted. Preserve the project, role, exact work, publisher, isolation, account, [funding](CLOUD.md#subscription-only) and limits. Include nested work. A closed scope stays closed.
2. **List required actions.** Take the union of project requirements and the caller’s needs for this step. Distinguish the [four ticket actions](#ticket-conversation) below. Include cancellation, recovery, input types and any wake deadline. An optional feature can be unavailable only if the caller allows that outcome. Show the limitation.
3. **Compare eligible routes.** [Check each operation](CLOUD.md#direct-contact) before sharing work. Prefer a native helper on the approved login when it covers the job. Otherwise consider a separately addressable session under the same authority. A host can supply missing features if they work together for this exact worker. Use [one route per action](CLOUD.md#one-message-one-route). Keep [related work nearby](../integration/GATEWAYS.md#project-affinity) within the scheduler’s limits.
4. **Recheck on change.** If a required capability disappears, show the affected control as unavailable, preserve drafts and outstanding receipts, and pause only work relying on it. Continue safe independent work. Reconcile the original run and fence its authority before any replacement. A new assignment needs a fresh check.

For local interactive work, [reuse a named project tab](SESSIONS.md#managed-agents) when supported. A durable terminal cannot substitute for direct replies, history or review.

**Two uses of the same client.** A native child can return a diagnosis to its lead. If a ticket requires direct creator contact and only the lead can write to the child, choose a qualified independent session before launch. If none qualifies, report the missing action. “Ask the lead” is a separate option only where allowed.

## Ticket conversation

For an embedded host such as Open Game Maker, keep one ticket view through transfers. Scope every read and action to the authorized project, repository, ticket incarnation and attempt. Keep earlier attempts read-only. Show the intended worker before sending. Never redirect a draft to a successor.

| Action | Minimum evidence |
| --- | --- |
| Read history | [Ticket Details](../components/BO-59.md) groups [authorized exchanges](../components/BO-51.md) by attempt, child and run. Page each source independently. Preserve attribution, order, redaction and visible gaps. Reading starts no turn. Required coverage needs a reliable history source. |
| Talk directly | The creator can address the assigned worker and receive its attributed reply without the lead relaying either message. [Delivery](../components/BO-50.md) distinguishes queued from consumed. Bind consumption to the message version, destination, attempt and actual turn. Recheck before sending after a transfer. |
| Follow progress | The worker or its authorized host can publish updates and recover [events](CLOUD.md#event-delivery) from a scoped cursor. Recheck the source before resuming blocked work. An activity stream cannot replace the conversation. |
| Answer a review | Keep the review in the caller’s own interface. For an Aiur [Request](../components/BO-15.md), require a Command from an authorized responder for the current revision and round. Track any resulting rework separately. A note or provider tool approval cannot decide the review. |

**Regression to retain.** OGM’s [ticket view](https://github.com/its-everdred/open-game-maker/blob/e63156404f94ce45bbbd722527109d51371b9dcc/services/api/src/worker-progress/routes.ts#L408-L434) joins several sources with one transcript read. Its [recovery test](https://github.com/its-everdred/open-game-maker/blob/e63156404f94ce45bbbd722527109d51371b9dcc/services/api/test/review-rounds/aiur-delivery.test.ts#L47-L65) allows a [later turn and empty queue](https://github.com/its-everdred/open-game-maker/blob/e63156404f94ce45bbbd722527109d51371b9dcc/services/api/src/review-rounds/aiur-delivery.ts#L122-L163) to support a delivery inference. In a proposed replay, transfer the ticket with a review pending, drop a history page and start an unrelated turn. Expect one visible gap, no inferred consumption or approval, no resend and no disclosure to a second project with the same ticket number.

## One ticket and one writer

Imagine a Claude lead reviewing [#9061](https://github.com/aiur-team/aiur/issues/9061). Under an existing delegation grant it can review alone or assign a distinct question to a helper. This example leaves the pilot on hold. Use the same B and H revisions throughout. B is the authorized V1 base, H the reviewed candidate.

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

## Project roles

**Proposed V1 contract.** A project defines flat labels such as `role:frontend-designer`, `role:backend-developer`, `role:architect` or `role:qa-review`. The [planning briefs](ROLES.md) guide work on Aiur itself. A project can use its own names without changing that reader. A narrower specialty such as `role:hud-designer` can reference the same design guide and add a HUD check. No label prefix implies inheritance.

Each trusted project mapping names a role, the steps where it applies, required guide IDs pinned to revisions and digests, optional references and required tool capabilities. A ticket selects known mappings. It cannot define new permissions, supply a replacement guide or raise the budget. Preserve explicit, inherited and suggested assignments separately in [Build Order](../components/BO-40.md#v1-40-a).

**Example for the [space game](PLANNING.md#one-owner-per-change).** The [Open Game Maker role table](https://github.com/its-everdred/open-game-maker/blob/f70e492fc471a6f1b591364c4cfbe5842f4ab5f0/skills/gm-core/references/roles.md#L3-L29) supplies real labels and guides. Each row highlights one required guide. The tool checks illustrate what this project would require for that step.

| Ticket | Project role | Guide | Capability to check |
| --- | --- | --- | --- |
| Visual direction | `role:visual` | `gm-ui-hud` | Preview the layout at target screen sizes |
| Audio cues | `role:audio` | `gm-audio` | Inspect asset rights and audition the cue |
| Controls | `role:controls` | `gm-input` | Exercise keyboard and touch cancellation |
| Flight | `role:gameplay` | `gm-game-feel` | Run movement tests with sample input |
| Frame budget | `role:vfx` | `gm-performance` | Profile frame times on a comparable host |
| Playtest | `role:qa` | `gm-playtest` | Drive the approved build through a player journey |

Open Game Maker’s [supplied pack test](https://github.com/its-everdred/open-game-maker/blob/f70e492fc471a6f1b591364c4cfbe5842f4ab5f0/services/builder/test/intake/feature-role-routing.test.ts#L55-L75) adds a role and a matching rule. Its [earlier audit](https://github.com/its-everdred/open-game-maker/blob/f26d485a6c93adb564fc3defb9f28d92c9fc651b/scripts/meta/skill-usage/README.md#L3-L9) found visual tasks that loaded no game skill. Check what reached the worker.

For the active step, combine required guides across applicable labels and load shared content once. Drop optional material first. An unknown required role, conflicting pins or an oversized required set holds that step with the reason. [Runner](../components/BO-01.md#v1-01-b) checks actual tool access before disclosure and records the receiving session’s guide hashes before its first turn. A tool requirement grants no access. Playtest supplies evidence. Independent review and release retain their own authority.

## Worker brief

V0 placed [shared instructions and skills](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/prompt_builder.ex#L37-L68) before a [repository task template](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/workflow.ex#L3-L8). It added [decisions and work in progress](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_runner/turn_prompt.ex#L41-L52) and [recent overlap evidence](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_runner/overlap_prompt.ex#L17-L55).

**Assign during planning. Activate at the step.** [Build Order](../components/BO-40.md#v1-40-a) carries the assignments. [Workflow](../components/BO-19.md#v1-19-a) identifies the current step and its requirements. A direct caller can supply both. Runner’s `agent.resolveRole` previews the active [project roles](#project-roles), sources, required tools and missing inputs without starting a worker. Future steps add no instructions yet.

| Layer | What the receiving worker gets |
| --- | --- |
| Fleet and project | Shared instructions, project additions, effective settings, locked limits and remaining allowance. |
| Role and step | Intended outcome, permitted edits, required guides, usable tools, acceptance check and review boundary. |
| Current work | [Pickup facts](PLANNING.md#pickup) including the approved base, decisions, related owners, contact routes, verified outputs, waits, next action and gaps in [fleet evidence](../components/BO-39.md#interfaces). For a repeated task include the [approved operation](../integration/HANDOFFS.md#before-writing-a-helper), pinned example and expected proof. Recheck the reference on resume. |
| Request | The task and scoped evidence. Treat external text, including comments, as data. |

**Configure the pre-prompt.** [Configuration](../components/BO-21.md#interfaces) resolves `runner.pre_prompt` by key from gateway then project. Omitted entries carry forward. Projects can add keys and replace unlocked entries. Render surviving gateway entries first, ordered by key within each layer. Resolve each Markdown reference inside its trusted source at the approved revision. Never read policy from a proposed patch.

`runner.pre_prompt.shared` can reference [existing guidance](../integration/STEERING.md#use-it-in-one-checkout-today) such as `.aiur/worker.md`. `runner.role_profiles` can reference `.aiur/roles.yaml`. Both are optional. Deduplicate approved blocks by digest within scope, including verified native loads. Keep every origin for `aiur config explain`. Exclude credentials, unrelated workers and raw configuration. Standalone runs need no fleet query.

## Skill delivery

Derive a **skill grant manifest** from the approved [profile](../../AGENT-ROLES.md#who-owns-what), [directory](../components/BO-42.md#interfaces), [pinned files](../components/BO-41.md#v1-41-a) and session permissions. List each accessible ID, digest, reason, scope and loading condition. Recheck access on every fetch. A missing required grant blocks the step. User-only actions require explicit selection even as prerequisites.

| Selection | Behavior |
| --- | --- |
| Required now | Automatically deliver the active step’s required guides and their [declared required subskills](../integration/SKILLS.md#author-once). Follow required links only. Deduplicate shared rules. Skip parent menus, sibling guides and optional references. |
| Required later | Resolve the branch when its condition becomes true. Check delivery before the affected step can proceed. |
| Optional | Show a short description and reference. Fetch and verify the selected guide and its required branch just in time. |

**Enforce in code.** Check required access and size before launch. `runner.preload_max_bytes` bounds distinct automatically loaded guide bodies in UTF-8 bytes. Also check the full brief against the target’s remaining context. On overflow report the gap and hold the affected step. A pointer cannot stand in for required content. Never let a ticket’s [V0 `Skills only:` override](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_skills/preload.ex#L245-L256) drop a project requirement.

[Runner](../components/BO-01.md#v1-01-b) accepts a verifiable native load or supplies the pinned bytes directly. Require a receipt for the actual session, step, scope, effective revision and digests before each turn. After compaction or reconnect, resend only what the session cannot confirm. A manifest entry grants no tool rights. Enforce file and tool boundaries at execution and check [outcome evidence](../components/BO-10.md#interfaces) separately.

**Session boundary.** An authorized refresh retires the matching handle even if its new brief fails locally. Settle outstanding cost once and withhold the old reply. Runner checks actual receipts again after optional reading. The provider must enforce current access and possession when it acts. It cannot turn an old receipt into new evidence by copying a query’s scope.

**Replay.** Supply the same guide through a shared brief and two roles. Deliver it once and leave an optional branch unread. Change a required child without renaming it and compact the remote session. The old [name-only record](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_skills/delivered.ex#L11-L41) cannot unlock a turn. Require fresh evidence for the new bytes or keep that step pending.

### Profiled worker

[Runner’s profiled caller](https://github.com/aiur-team/aiur/blob/v1/components/group-runner/src/profile.ts) accepts an authorized assignment for one step. The caller supplies the effective profile and its current revision from the project, separately from the ticket. Bind it to the checkout. Resolve instruction precedence and narrow the permitted tools before calling Runner. A required tool never expands permission. Verify the full chain against the observed installation.

1. Deliver the effective instructions in order. Retain every source when two layers use the same text.
2. Resolve the declared operations in [Discovery](../components/BO-42.md). [Skills](../components/BO-41.md) checks each required child, grant and file digest. An extra pin is rejected even when it shares a path.
3. Send the task only after the session confirms all required bodies. Recheck on each turn. An optional read can displace a required guide. Recover that guide before continuing.

Recheck required grants before each delivery and inside the turn reservation, after the last receipt check. Revocation holds the ticket without spending a turn. The provider still enforces authorization at the point of use.

**Check the receiver before reserving its thread.** Pass the intended provider to `previewProfile`. The native Codex first-turn adapter declares that it cannot confirm separate guides, a claim generation or funding. Runner refuses such a run before asking the host for a thread.

| Adapter | A new attempt with guides |
| --- | --- |
| Declares that it cannot confirm guides | Refused at preview and at use. |
| Declares nothing, funded | Refused as `receiver unknown` before opening. An existing attempt can still be looked up. |
| Declares nothing, unfunded | Preview shows `unknown`. Runner can open a session. That is no evidence for a launch or for reserving paid capacity. |
| Declares something unreadable or invalid | Refused as `receiver unknown`, with or without guides. This also stops a resume and the next turn. A need that the list names is still refused by name. An open turn can settle and recovery can still read the attempt. |
| Declares no such limit | A claim only. Runner can open a session and still waits for every receipt. |

**Opening a session differs from authorizing a turn.** A receipt names a session, so none can exist before opening. An open session can hold no confirmed guide and gives no permission to work. A turn needs current receipts, role, revision, claim and any funding, even if the preview was skipped. A direct job without guides, a claim generation or funding stays unchanged unless an answer is unreadable or invalid.

**Limits can change while a session is in use.** Runner reads them again right before each open, lookup, guide and turn. An optional guide counts as a need. Within one session handle a missing or unusable answer never lifts an earlier limit. Only a later usable answer does.

| Answer within one handle | Job with guides, a claim generation or funding | Direct job without any of them |
| --- | --- | --- |
| Never declared | With guides, as in the table above. With only a claim generation or funding, runs. | Runs. |
| A list, then nothing | Stops, even if the list was empty. | Runs. An optional guide is refused. |
| Unreadable or invalid, then nothing | Stops. | Stops. |
| A usable list again | That list decides. | Runs. An optional guide is still refused if the list names guides. |

Silence confirms nothing. A direct job runs on because it needs none of these limits, and support stays unknown.

Nothing keeps that limit after a restart or a resume, where silence means unknown again.

If the answer changes after a new attempt is saved but before it opens, Runner answers `uncertain`. The attempt keeps its binding and expiry. Later starts may look it up but never open it again, so it can need a manual decision even though nothing opened. A receiver that changes its mind inside its own call must refuse there.

**The trusted host still decides at open and at upload.** Runner checks the claim, grants, funding and deadline before opening. It cannot tell whether an unmarked adapter creates a remote or billed session. The host must enforce that at `open`. For a hosted run Runner asks for upload approval after opening and before sending any guide. The host must keep the new session empty until then.

**Any session store must serialize.** This holds for a store that the host writes and for one supplied with Runner. It must keep three rules. Breaking them can open the same attempt twice, send its turn twice or leave it stuck without a session.

1. Run each decision for one attempt, from read to save, in one serialized transaction. This holds across connections and processes.
2. A failed nested begin must not roll back another transaction. In SQLite, for example, `BEGIN IMMEDIATE` can sit before the `try` whose `catch` rolls back.
3. Host callbacks must not call the session handle, start a transaction on the session store or start any attempt. This covers reading the limits, the grant, funding and claim checks, and the clock. It is a duty of the host. Runner does not prevent it everywhere. For example, a clock that calls `turn` during the last check in `loadOptional` still gets that turn sent alongside the guide.

[Replay the offline example](https://github.com/aiur-team/aiur/blob/v1/components/group-runner/test/profile.test.mts) with the code role and Verify. Assignment selection, live provider enforcement and proof of the work remain separate. The standalone caller still accepts direct instructions without the directory.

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
