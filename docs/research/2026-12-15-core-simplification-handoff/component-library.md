# What makes a factory component independent?

A team should be able to adopt a component for one useful job. For example, a reader can ask why a ticket is blocked with a saved record and permission to read it. Starting work on that ticket adds a writer, an ownership check and a separate decision about capacity.

This is a synthesis of the [December 15 review][source], four supporting design studies and the later [V1 plan](https://github.com/aiur-team/aiur/blob/v1/V1.md). The review describes V0 at the time. The V1 entries below describe proposed behavior.

## How to test a boundary

| Claim | Smallest convincing check |
| --- | --- |
| A caller can use it alone | Install the packaged artifact in a clean consumer with only declared inputs and adapters. Run a useful fixture without the Aiur daemon. Record any service, account or companion package it still needs. |
| A caller can replace it | Give the old and new implementation the same versioned facts, policy and clock. Compare the result, reasons and recovery after interruption. Keep one writer while the new implementation runs read-only. |
| It made the factory simpler | Pick a measure before changing the implementation. Compare equivalent work, retain a rollback path and identify which old writer or duplicate rule can retire. Track unfinished removals with an owner and date. |

The [boundary audit](../2026-11-29-module-boundaries.md#what-counts-as-an-independent-boundary) distinguishes installation, testing and replacement. The [V1 independence study][jobs] identifies a potential single-package job for 72 of the original 78 tools. Six need a companion. These are design targets. A skill preview or a successful test inside the parent project leaves the packaging claim unproven.

## Where the twelve responsibilities went

The [Replaceable Core study](../2026-12-07-replaceable-core/README.md) grouped work into twelve areas. The old [V0 registry](../../../components.json) tracked code ownership. The [V1 catalog][groups] groups tools by what a user can do with them. Use the table to find the current owner of a question. Its rows are historical and do not define new packages or a build order.

| Earlier area | V1 starting points | What to measure |
| --- | --- | --- |
| C1 Intake and planning | [Intake][intake] and [Priorities][priorities] | Time to the first eligible start |
| C2 Mirror | [GitHub][github] and [Events][events] | Reads per result and time to resume |
| C3 Ticket Core | [Tickets][tickets] | Ready work waiting with no reason |
| C4 Scheduler and lease | [Scheduler][scheduler] and [Work Claims][bo03] | Concurrent writers on one scope |
| C5 Run supervisor | [Runner][runner] and [Workspaces][workspaces] | Stalled or abandoned attempts |
| C6 Landing | [Review][review] and [Merge][merge] | Time until the target contains the change |
| C7 Workflows | [Workflows][workflows] and [Artifacts][artifacts] | Repeated work per approved stage |
| C8 Commands | [Request][request] and [Listeners][listeners] | Time waiting on a necessary decision |
| C9 Events and experiments | [Events][events] and [Experiments][experiments] | Replay completeness and missing observations |
| C10 Gateways | [Gateway][gateway] and [Fleet][fleet] | Conflicting claims after a host disappears |
| C11 Surfaces | [CLI][cli] and [Dashboard][dashboard] | Clients that recompute a policy decision |
| C12 Configuration | [Configuration][bo21] and [Setup][setup] | Invalid settings caught before startup |

One distinction matters across all twelve areas. A shared snapshot can speed up a read. A claim, write or approval still needs current authority. An unknown fact should leave a reason, an owner and a time to check again. [Two-gateway recovery][coordination] tests the boundary when the original machine disappears.

## What the earlier studies change

**Fleet Autopilot.** A host can compare observed tickets, claims and running versions with their required state. A repeated check should repair a missed notification once. An uncertain write needs reconciliation. Wake the operator for judgment, such as whether the delivered work satisfies the request. Keep scheduled maintenance, alerts and release checks with their [existing owners][handoffs].

**Replaceable Core.** The proposal put Ticket Core first. The earlier [extraction order](../2026-11-29-module-boundaries.md#replacement-order) favored narrower dependencies. V0 already had lifecycle and lease logic. Replaying the same transition against a second decision function can expose differences without giving it write authority. The [current order][order] and [V0 reuse notes][existing] govern V1. The old state table and proposed language choices are historical.

**Skills consolidation.** An editor fix and a new project need different entry points. Test that the right role reaches each provider on first launch and resume. Keep a rule with one owner, link to it from related skills, and keep product preferences with the project. A file present on disk does not prove the worker received it. See [skill delivery][delivery] and [project guidance][steering].

**Workflow per request.** A small repair can go straight to build and verification. A design change can add mock and prototype choices first. Show which revision the person approved, what changed when they switched paths and which checks still apply. Preserve required approvals on either path. See [the partial example][partial] and [Request][decision].

The review’s [evidence limits][limits] matter. It could not establish incident rates, restart delays or causal improvements from source inspection. The examples above draw separately on supporting material added to the draft. They omit operational records, account details and historical agent instructions.

## Five handoffs worth testing

The [early flow proposal](https://github.com/aiur-team/aiur/pull/9355) varied who initiates work. The [current examples][routes] vary how much work is needed. Both questions help choose which stages to exercise.

| Situation | What should happen | What can be skipped |
| --- | --- | --- |
| Direct question | [Read the latest evidence][simple] and show its age when it cannot be refreshed. | A new ticket, worker or persistent listener. |
| Delegated change | [Give each worker][delegation] one result, allowed tools, a budget and a way to report back. | Repeating all discovery for every child. |
| A ticket becomes ready | [Recheck eligibility][pickup] and obtain the claim before starting. | A continuously running Executor to notice the label. |
| The caller stops | [Recover the attempt][recovery] by its stable identity. Resolve an uncertain launch before trying again. | Replaying an already accepted launch. |
| Two gateways compete | [Verify one writer][coordination] for the exact repository and scope. Restore outstanding holds on failover. | A second claim or a shared local disk. |

### A V0 example to keep separate

The [V0 event demo](../../../.claude/skills/aiur-agent/emit-and-subscribe.md) pauses for a choice between two expressions that produce the same result. Its [test](../../../src/test/aiur/aiur_agent_skill_test.exs) preserves the pause. That demonstrates a waiting session. Using it as a default would conflict with the [decision guide](../../../.claude/skills/aiur-command/SKILL.md) for routine reversible choices. In a V1 test, let a permitted style choice proceed. Change the case to require an owner decision and check that only the affected step waits.

[source]: https://github.com/aiur-team/aiur/blob/9ebb7c9c08d872c27281db10d98caa0212d76210/docs/research/2026-12-15-component-library-review.md
[limits]: https://github.com/aiur-team/aiur/blob/9ebb7c9c08d872c27281db10d98caa0212d76210/docs/research/2026-12-15-component-library-review.md#what-i-could-not-open-or-only-read-in-part
[jobs]: ../2026-12-15-aiur-v1-component-review/implementation/integration/INDEPENDENT.md
[groups]: ../2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md
[coordination]: ../2026-12-15-aiur-v1-component-review/implementation/integration/COORDINATION.md#first-acceptance-run
[handoffs]: ../2026-12-15-aiur-v1-component-review/implementation/launch/FACTORY-REFERENCE.md
[order]: ../2026-12-15-aiur-v1-component-review/implementation/launch/ORDER.md
[existing]: ../2026-12-15-aiur-v1-component-review/implementation/launch/V0-REUSE.md
[delivery]: ../2026-12-15-aiur-v1-component-review/implementation/launch/DELEGATION.md#skill-delivery
[steering]: ../2026-12-15-aiur-v1-component-review/implementation/integration/STEERING.md
[partial]: ../2026-12-15-aiur-v1-component-review/implementation/launch/OVERVIEW.md#partial
[decision]: ../2026-12-15-aiur-v1-component-review/implementation/integration/REQUEST.md#the-smallest-decision
[routes]: ../2026-12-15-aiur-v1-component-review/implementation/launch/OVERVIEW.md
[simple]: ../2026-12-15-aiur-v1-component-review/implementation/launch/OVERVIEW.md#simple
[delegation]: ../2026-12-15-aiur-v1-component-review/implementation/launch/DELEGATION.md#local-delegation
[pickup]: ../2026-12-15-aiur-v1-component-review/implementation/launch/DISPATCH.md#automatic-pickup
[recovery]: ../2026-12-15-aiur-v1-component-review/implementation/launch/PILOT.md#one-runner-example
[intake]: ../2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#intake
[priorities]: ../2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#priorities
[github]: ../2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#github
[events]: ../2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#events
[tickets]: ../2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#tickets
[scheduler]: ../2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#scheduler
[bo03]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-03.md
[runner]: ../2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#runner
[workspaces]: ../2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#workspaces
[review]: ../2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#review
[merge]: ../2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#merge
[workflows]: ../2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#workflows
[artifacts]: ../2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#artifacts
[request]: ../2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#request
[listeners]: ../2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#listeners
[experiments]: ../2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#experiments
[gateway]: ../2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#gateway
[fleet]: ../2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#fleet
[cli]: ../2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#cli
[dashboard]: ../2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#dashboard
[bo21]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-21.md
[setup]: ../2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#setup
