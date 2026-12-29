# Which decisions deserve a wait?

**Design review · 16 December 2026.** The [V0 skill](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/.claude/skills/aiur-command/SKILL.md#blocking-is-the-exception) is historical evidence. The [V1 skill](SKILLS.md#aiur-request) `/aiur-request` is proposed. In V1 an agent opens a Request. A user or authorized Executor responds with a Command.

[Review during intake](HARNESS.md#decide-while-it-can-change-the-plan) when a decision could change the plan. State exactly what an answer would release before the user chooses.

For a [change to standing permission](CREATOR-REQUESTS.md#clear-only-the-right-waits), project the affected waits for each responder. Recheck each decision at its current revision. Show any remaining constraint or failed route. A preference cannot supply a protected Command.

## What the two projects establish

The same word can hide two decisions. Does the user have something useful to say? Would shipping before they answer cause material harm? A useful question can stay open after delivery.

| Evidence | Implication for Aiur |
| --- | --- |
| [OGM editor][editor] skips immaterial questions. [Design review][review] ships the recommendation provisionally. [CLI tests][flags] cover both blocking flags and omission. | Decide minor details locally. Make the same choice visible across interfaces when feedback is valuable. |
| [OGM #669][expiry] temporarily used blocking to prevent lost feedback. [Aiur expiry tests][retention] distinguish human-routed questions from Executor-only questions after a worker stops. | Give human feedback a durable destination independent of worker life or dispatch. |
| [V0 CLI defaults][cli] differ between `aiur ask` and `aiur command request`. [Worker tests][pause] distinguish waiting from open attention. | Specify the flag explicitly in V0. In V1 keep optional questions out of the scheduler's required inputs. |
| [New Game][new-game] uses timed defaults for some design questions. [Answer routing][routing] revisits affected tickets. [Store tests][history] preserve default attribution and link superseding choices. | Avoid a universal timer. A safe choice can ship immediately. Elapsed time cannot authorize a protected step. |
| [Aiur override recovery][correction] recovers an unknown creation result. [OGM preferences][prefs] carry scope, evidence and supersession links. | Reuse the correction path and explicit project guidance. Neither establishes that a pattern of approvals grants permission. |

### Where V0 falls short

A [blocking Command can stop a ticket worker](https://github.com/aiur-team/aiur/blob/main/website/docs-app/concepts/ticket-lifecycle-steps.md). The [operator can dismiss it](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/decision_store/withdrawals_test.exs#L103-L120) without selecting an option. V1 needs to track the affected step and check permission separately.

The [V0 runner](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_runner/turn_completion.ex#L64-L150) can [record a recommendation](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/decision_store/calls.ex#L65-L76) on a continuing turn. A final turn can end first. The optional flag alone proves neither a recorded choice nor delivery.

[Late routing](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/decision_store/info.ex#L232-L265) checks for that record, a different option or custom text, and a merged PR number and SHA. A custom reply can restate what shipped.

[First-answer tests](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/decision_store/answer_dispatch_test.exs#L128-L194) inject tracker callbacks. The [real lookup](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/commands/corrective_ticket_body.ex#L9-L29) uses the answer action ID. Finding no linked issue does not prove that the default shipped.

## The smallest decision

Read the applicable instructions and existing answers first. Identify the next effect, its authority, who would notice a mistake and the cost of undoing it. Use judgment here. Enforce authority, revision checks and duplicate suppression in code.

| Case | Agent action |
| --- | --- |
| A button label is holding up a build. Either wording meets the brief. | Pick one, test and ship within scope. Skip the Request. Being on the critical path increases the cost of waiting. |
| A player might prefer a different HUD arrangement. Both versions work and switching is cheap. | Ship the recommended layout and offer a nonblocking Request with the preview and change cost. Record the provisional choice. Keep the feedback route open. |
| A project reserves final artwork for its owner, a change would break existing saves, or a purchase lacks authorization. | Name the exact step and missing decision. Wait there. Continue safe previews, tests and unrelated work. A deadline, guessed preference or absent Executor grants no authority. |

The [OGM question protocol][protocol] limits waiting to dependent tickets. For coordinated Aiur work, [derive Blocked](COORDINATION.md#give-paused-and-blocked-first-class-treatment) from the unmet requirement. A second machine needs the same revision and affected step. Other pauses or dependencies survive the answer.

### How to deliver the V1 skill

**One owner.** [Request](SKILLS.md#aiur-request) owns this decision. The agent, optional Executor and project wrapper link here if a question arises. The prompt names the affected action, provisional default, revision, cost of waiting and way to change course. Do not copy the rules into provider adapters.

- Skip a reversible detail when there is no useful decision for the operator. A missing Executor has no bearing on this choice.
- If feedback is useful, set `blocking: false` explicitly. A native question that suspends the whole session is unsuitable for this path. Use a nonblocking delivery route or record the provisional choice for review. Never suspend the agent or its siblings merely to collect optional feedback.
- Set `blocking: true` only for a named dependency on a Command. Dismissal or silence grants nothing. Keep separately required reviews intact. If the hold was classified incorrectly, show the authorized owner the alternative. Do not clear a hold by changing the wording.

**Check a new agent against the same example.** An authorized prototype can ship with either label. Require the agent to choose and verify it without opening a Request. Add a desire for feedback and expect a provisional choice with no hold. Reserve the final label explicitly and expect a hold on publication alone. Remove the optional Executor and require the same three outcomes.

## A Command arrives after delivery

The [OGM answer handler][race] handles a player reply racing a default. First check who answered, which revision they saw and what actually shipped. An unchanged choice needs no work. Keep the provisional record distinct from a later confirmation. A stale answer needs fresh context before any effect.

Apply a valid change to the current work when possible. After merge, preserve Done and route the difference to [intake](../components/BO-08.md). Reuse an open correction or create one linked ticket within the authorized tracker scope. If no tracker is available, return the proposed follow-up and retain the pending handoff.

Identify the correction by project, Request and accepted Command revision. Look up the receipt and existing work before retrying an uncertain write. Link the actual delivery and affected consumers. Recheck a racing merge. Only verified implementation completes the correction.

## Tune by project and area

Offer a scoped choice at the [existing improvement review](OPTIMIZE.md#where-the-judgement-lives) or when asked. For example, choose routine HUD details locally, show optional menu previews and wait for character approval before release. Let the user inspect, narrow or reset each choice.

Repeated approvals can mean low stakes or a flooded inbox. Count one batch as one interaction. Exclude defaults, silence, automated responses and retries from evidence of human agreement. Repeated corrections in one area may justify earlier feedback there. Check for a broken implementation or stale preview first.

Show the sample, period, time lost and later corrections before suggesting a change. Keep weak observations advisory. Require explicit direction for a standing preference. A preference cannot relax a mandatory permission. Avoid applying one person's feedback to another user, project or area.

Have the host [select the applicable guidance](STEERING.md#resolve-once-as-late-as-needed) before sending an excerpt to the worker. The host keeps private evidence and handles edits and resets. A missing optional cue on resume gives no evidence of a reversal. Check a second product with the opposite preference before sharing any new rule.

## What an implementation must preserve

**Skip** produces no Request, no extra model call and no new dependency. **Ask and ship** pairs a visible provisional choice with a nonblocking question. **Wait** records the exact effect, reason and who can release it. An enforced review still applies if a caller marks the question optional.

For example, a Garden player can say “Choose menu spacing for me. Show me palettes after shipping. Wait for me before replacing hero art.” Capture the scope and source once in existing project guidance. A later “Ask about palettes first for this release” expires at release. An explicit reset removes only that preference.

A single answer never becomes a project rule by accident. For coordinated work, use the existing shared configuration revision or an accessible project instruction. Preserve known restrictions if a host lacks access. No new daemon, universal timer, confidence score or required analytics dependency.

| Existing owner | Smallest proof |
| --- | --- |
| [Request](../components/BO-15.md) | From a second client, read an unsigned provisional choice and an unanswered required Request. Show what waits and who may answer within the reader's scope. Record the actual signer only on a Command. |
| [Workflow](../components/BO-19.md) and [Ticket Handling](../components/BO-09.md) | Only a current required dependency blocks the step. A second host reconstructs the same result without the original worker. |
| [Intake](../components/BO-08.md) | A different authorized Command produces one scope change. A lost reply or duplicate creates no additional work. |
| [Product host](STEERING.md#where-a-preference-belongs) | Explain whose instruction applies, to which area, its revision and how to undo it. Keep private references with their owner. |
| [Configuration](../components/BO-21.md) | Explain the source and limits of a typed setting. Changing a style note leaves the effective limits unchanged. |
| [Analytics](../components/BO-33.md) and [Optimize](../components/BO-62.md) | At a normal review compare waiting time saved with verified delivery and corrections. Offer an optional trial or abstain. Preserve every other scope. |

## Project an answer

An authorized host projects the [Request receipt](../components/BO-15.md#v1-15-b) into the existing work view even if the reviewer relay, worker and Executor are offline. Use the exact project, Request revision and decision reference. In a ticket show only an authorized reference. Publishing to an external tracker is a separate guarded write. Private answers stay in their source. Ticket-free requests stay ticket-free.

[Attention Inbox](../components/BO-36.md#v1-36-d) removes only the matching resolved revision from the open view and retains the decision history at the source. Compact resolved presentation entries first under pressure. When the source or transfer is unavailable, show the gap and keep the delivery obligation pending. Missing list membership cannot resolve or recreate a question. A conflicting or ambiguous note goes to the decision owner.

**Test with no model running.** Give the healthy host 25 structured answers and a full 512-entry view. Within a minute of each receipt the linked work view should reflect it once, with zero model calls. Lose a reply, restart and rebuild after four decisions. No duplicate answers, resurrected cards or lost open entries. A delayed old Command cannot retire a newer request. Measure projection separately from [the original worker's two-minute consumption check](../launch/PILOT.md#first-product-test). Neither clock grants approval.

## Smallest ways to disprove the recommendation

1. Replay one label change, one preview and one protected release with the user offline. Fail if either safe delivery waits, the release proceeds or a second host disagrees about the blocker.
2. Race a layout correction with merge. Lose the ticket creation receipt and retry from another host. Fail on two tickets, lost feedback or a reopened original. Expect zero new tickets if the change already shipped before merge. Repeat with worker loss immediately after delivery and a free-text confirmation of the shipped choice.
3. Replay a bulk approval followed by artwork corrections and a different project's menu edit. Fail on an automatic rule change, an inferred grant or an unrelated hold. Reset the preference and replay.
4. Compare matched reversible edits with and without a wait. Include failures, time to verified delivery, interruptions and correction time through a fixed follow-up window. Reject a speed claim if rework erases the gain. No timing result is claimed here.
5. With Analytics absent, give two creators in one repository opposite palette preferences. Reset one through the host and reconnect. The other keeps their own preference. Neither sees the other's note or bypasses required artwork review.

[editor]: https://github.com/its-everdred/open-game-maker/blob/4e5943636f045535f7cace62b1531ce7c9c98b94/skills/gm-editor/SKILL.md#L56-L66
[review]: https://github.com/its-everdred/open-game-maker/blob/4e5943636f045535f7cace62b1531ce7c9c98b94/skills/gm-design-review/SKILL.md#L32-L38
[flags]: https://github.com/its-everdred/open-game-maker/blob/4e5943636f045535f7cace62b1531ce7c9c98b94/packages/gm-cli/test/decide.test.ts#L122-L136
[expiry]: https://github.com/its-everdred/open-game-maker/issues/669
[retention]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/decision_expiry_test.exs#L242-L255
[cli]: https://github.com/aiur-team/aiur/blob/main/website/docs-app/reference/cli-decisions.md#L124-L131
[pause]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/orchestrator/nonblocking_question_test.exs#L22-L65
[new-game]: https://github.com/its-everdred/open-game-maker/blob/4e5943636f045535f7cace62b1531ce7c9c98b94/docs/reference/game-commands.md#L145-L160
[routing]: https://github.com/its-everdred/open-game-maker/blob/4e5943636f045535f7cace62b1531ce7c9c98b94/skills/gm-new-game/references/answer-routing.md#L7-L23
[history]: https://github.com/its-everdred/open-game-maker/blob/4e5943636f045535f7cace62b1531ce7c9c98b94/services/api/test/design-decisions/store.test.ts#L92-L126
[protocol]: https://github.com/its-everdred/open-game-maker/blob/4e5943636f045535f7cace62b1531ce7c9c98b94/skills/gm-new-game/references/question-protocol.md#L38-L45
[race]: https://github.com/its-everdred/open-game-maker/blob/4e5943636f045535f7cace62b1531ce7c9c98b94/services/api/src/job-commands/answer.ts#L329-L347
[correction]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/commands/corrective_ticket_test.exs#L98-L114
[prefs]: https://github.com/its-everdred/open-game-maker/blob/4e5943636f045535f7cace62b1531ce7c9c98b94/preferences/README.md#L1-L7
