# Which dependency waits did Aiur already handle?

**V1 research · 20 December 2026.** V0 could start planned work when a PR became ready. Dependencies discovered later followed different rules. V1 still needs to show that a worker can discover a missing input, finish independent work and reliably continue on another machine when the input becomes usable.

This review covers [source and test definitions][base]. It did not run V0 or exercise a live tracker. The tests identify cases to retain. Cross-machine reliability remains unverified.

## Four different paths through V0

| Situation | What was codified | Implication for V1 |
| --- | --- | --- |
| Known prerequisite before pickup | The [queue default][config] was `pr_opened` for a ready, non-draft PR. [Progress ingestion][progress] distinguished drafts and closed PRs. The [gate][gate] checked fresh observations. [Dispatch][dispatch] subscribed before launch and the [worker prompt][prompt] named the upstream ticket, PR, ref and evaluated commit. [Tests][dispatch-test] cover a moving branch, a merge during binding and a binding failure. | Early work was provisional. A PR opening can permit inspection. The consumer still has to find and test the promised change. V0 also [inferred stages from labels][stages] and supported fewer triggers on Linear. Verify the actual head and capability on the selected adapter. |
| Worker discovers a missing function | The [skill][prep] instructed the worker to declare the blocker, avoid rewriting the producer’s code, prepare tests and callers, and keep a temporary stub local. The [tool][tool] returned `pending` on admission. [Bindings][topics] included PR opening, merge, push and explicit release. | The [declaration][advisory] was advisory until Executor confirmation. [Pause handling][pause] ignored a dependency pause against an advisory link. A worker running without an Executor could not assume this path would park it. A queued declaration also left the tracker write unconfirmed. |
| Independent work finished | In the [optimistic start procedure][park], the worker left its PR in draft, recorded integrated commits and requested a dependency pause for one outstanding producer. Each wake required another check of all producers. [Runtime code][generation] stored the blocker and pause generation. | This procedure applied to an explicitly optimistic start. An idle stream marked [sleeping][sleep] still held its slot. Distinguish a saved wait that releases compute from a waiting process. |
| Evidence arrives while the consumer is busy or paused | [Direct blocker interrupts][urgent] covered branch changes, decisions, explicit unblock and merge. [Retained release handling][resume] reconciled readiness with the matching pause. [Merge routing][merge] and [poll reconciliation][poll] supplied further paths. [Tests][races] cover a release before pause, restart, multiple consumers and a consumer that has not yet started. | Workers subscribed to `pr.opened`. The start threshold was `pr_opened`. The event was absent from the direct mid-turn interrupt list. A generic [idle wake][idle] could still occur. I found no guarantee that an open PR alone resumed a dependency-paused consumer on another host. |

## Two failures to keep as regression cases

- [#2556](https://github.com/aiur-team/aiur/issues/2556) recorded one PR-open event, one merge and zero agent release events. The producer had finished its turn before an Executor merged. The consumer subscribed but waited. [The regression test][stranded] deliberately keeps a turn active because an idle worker hid the bug. A second [discovery failure][hydrate] left GitHub’s polled blocker list empty. A subscription receipt proves neither current readiness nor actual continuation.
- [#8848](https://github.com/aiur-team/aiur/issues/8848) found that a ready workflow stage still waited on an open parent at dispatch. The [later implementation][stage] omitted planned blockers when a work stage was ready. In V1, give the released stage its own scope. A ready sound preview cannot authorize a combat integration that still needs an animation event.

## Where the parked V1 design picks up

The [ticket rules](../STATE.md#independent-facts-and-recovery) already separate holds, eligibility, active work and compute. No single existing check below demonstrates the complete handoff.

- [Ticket Handling #9092–93](reviews/01-13.md#v1-09-a) keeps all causes.
- [Message Bus #9122](reviews/14-26.md#v1-16-c) detects a broken cursor. [Repository Events #9125](reviews/14-26.md#v1-17-b) tracks complete coverage.
- [Triggers #9128–29](reviews/14-26.md#v1-18-b) coalesces occurrences.
- [Workflow Engine #9131 and #9133](reviews/14-26.md#v1-19-b) recovers on another host and preserves independent work.
- [Message Delivery #9253](reviews/40-52.md#v1-50-c) checks the actual recipient.

## One check that connects them

A sound worker on A needs the combat event under development on B. Finish sound tests using a fixture. Have B open its ready PR between A’s last readiness read and saving the wait. Remove A. With no Executor or further push, C must recover the wait, verify the producer head and admit one eligible continuation.

Repeat with an operator hold, draft, force-push removing the event, missed notification, merge without an agent release and two machines resuming together. A fixture cannot pass the final integration check. Measure stranded waits, occupied slot time, extra starts and time to first verified use.

[base]: https://github.com/aiur-team/aiur/tree/be8676b3be01919d599e82492bc8e64ec71921fc
[config]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/config/schema/build_queue.ex#L30-L33
[progress]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/start_trigger/progress_store.ex#L48-L61
[gate]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/dependency_gate.ex#L28-L39
[dispatch]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/optimistic_dispatch.ex#L16-L48
[prompt]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_runner/optimistic_prompt.ex#L7-L40
[dispatch-test]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/optimistic_start/dispatch_integration_test.exs#L38-L90
[stages]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/start_trigger.ex#L75-L97
[prep]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/.claude/skills/aiur-agent/stub-then-fetch.md#L99-L130
[tool]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_tools/blockers.ex#L11-L18
[topics]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/auto_subscriptions.ex#L188-L215
[advisory]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_runner/declared_blockers.ex#L1-L16
[pause]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/push_routing.ex#L106-L127
[park]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/.claude/skills/aiur-agent/stub-then-fetch.md#L76-L97
[generation]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/push_routing.ex#L307-L319
[sleep]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_events.ex#L261-L269
[urgent]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/auto_subscriptions.ex#L346-L368
[resume]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/push_routing/auto_resume.ex#L104-L172
[merge]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/push_routing.ex#L265-L277
[poll]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/push_routing/cleared_dependency.ex#L61-L99
[races]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/orchestrator/deactivate/blocker_unblock_ready_test.exs#L104-L343
[idle]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/operator_messages/delivery_policy.ex#L155-L180
[stranded]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/orchestrator/blocker_merge_wake_test.exs#L1-L23
[hydrate]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/auto_subscriptions.ex#L236-L257
[stage]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/dependency_gate.ex#L44-L67
