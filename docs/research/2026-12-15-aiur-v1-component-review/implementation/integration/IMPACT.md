# Which build gets the next turn?

**Proposed V1 rule · 18 December 2026.** Protect the verification step that can make more tickets ready. If two agents need the same compiler capacity, give the heavier test that could release three tickets precedence over a routine feature that releases none, all else equal. Slow the competing operation first. Keep an unrelated review running.

The [host study](HOST-CAPACITY.md) determines whether an operation fits. This study determines which fitting operation to favor under contention. The [gateway study](GATEWAYS.md) separates that decision from project shares. No ticket has been activated.

## What V0 already did

| Evidence | Consequence |
| --- | --- |
| [#3052](https://github.com/aiur-team/aiur/issues/3052) → [#3197](https://github.com/aiur-team/aiur/pull/3197), [#3047](https://github.com/aiur-team/aiur/issues/3047) → [#3089](https://github.com/aiur-team/aiur/pull/3089) | [Ordering](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/build_queue/ordering.ex#L7-L19) counts distinct reachable open members. [Reconciliation](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/build_queue/reconcile.ex#L94-L119) publishes hints for dispatch. The [queue summary](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/build_queue/set_summary.ex#L68-L81) calls a maximum downstream count a critical path. It estimates neither elapsed time nor immediate readiness. |
| [#4566](https://github.com/aiur-team/aiur/issues/4566) → [#4593](https://github.com/aiur-team/aiur/pull/4593) | The board reported 37 ready while only four could start. Native blockers mattered. A [V0 test](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/build_queue/ordering_test.exs#L7-L21) also counts an open grandchild through a closed intermediate. Never assume a reachable ticket is waiting for this action. |
| [#3767](https://github.com/aiur-team/aiur/issues/3767) → [#4257](https://github.com/aiur-team/aiur/pull/4257), [#8142](https://github.com/aiur-team/aiur/issues/8142) → [#8147](https://github.com/aiur-team/aiur/pull/8147) | [Selection](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/dispatcher/selection.ex#L19-L30) calls [the candidate sorter](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/dispatch_candidates.ex#L17-L51). Ready work considers rebase repair, explicit priority, fixer status and configured set position before queue hints. [Optimistic starts](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/dispatch_candidates.ex#L96-L112) use depth then count within a set. Retain explicit urgency. |
| [#5096](https://github.com/aiur-team/aiur/pull/5096), [#8801](https://github.com/aiur-team/aiur/issues/8801) → [#8810](https://github.com/aiur-team/aiur/pull/8810) | [Urgent dispatch](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/dispatcher/capacity.ex#L117-L147) and [one rebase-only repair](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/dispatcher/rebase_rework.ex#L43-L61) have distinct exceptions under pressure. Neither uses descendant count. A computed score gives no permission to exceed a limit. |
| [Build priority](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/priv/build_priority.bash#L1-L17), [worker and build settings](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/config/schema/agent.ex#L62-L66), [Linux build gate](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/priv/build_gate/run_linux.bash#L241-L270), [PID fallback](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/priv/build_gate/run_pid.bash#L113-L143) | The worker and command have configured priority adjustments. The Linux gate competes for a file lock. I found no path from downstream rank to a build permit or to which running agent slows down. |

These are findings about [the reviewed source](https://github.com/aiur-team/aiur/commit/028c8b99aaef085a34110ae8b68fbfac73806065). They establish no particular deployment or notebook behavior.

## Count the difference

For one candidate and one declared milestone, compare the same trusted snapshot before and after satisfying **only that milestone**. Count distinct tickets that would newly become ready to start or resume. Record the count as a prediction. Actual delivery, claim and start require their usual proofs.

- Use authoritative hard prerequisites and current ticket generations. A required build on the way to a merge can inherit the ticket’s predicted impact. A speculative benchmark on the same ticket gets no boost. Give one competing operation per ticket that preference. If a merge is required, children remain blocked until the merge is confirmed, even after the build succeeds.
- Count a ticket once per target when it goes from no eligible next step to at least one. A step must have this as its last unmet prerequisite. Respect all independent holds, missing approvals, allocations and ticket-wide blockers. Exclude completed work, soft links, hierarchy and untrusted edges. Two unmet prerequisites on the **same** step give neither one credit.
- Missing, stale, restricted, cyclic or incomparable impact evidence disables the preference for the comparison. Preserve ordinary order and mark impact unavailable. A candidate's own unknown eligibility or required safety input still prevents its grant. Never expose restricted ticket identities or counts.

## One stateless calculation

**Proposed owner · 19 December 2026.** [Build Order](../components/BO-40.md) owns one pure TypeScript function, `ticketImpact(snapshot)`. It answers “how many tickets would be newly ready if this prerequisite reached this milestone?” It measures dependency impact only. A production emergency can have zero dependents and still take precedence.

```text
ticketImpact(snapshot) → { revision, counts: ReadonlyMap<Target, number> } | unavailable
```

A caller asks once for an authorized snapshot, then looks up any ticket with `counts.get(target)`. A target is a canonical key for a scoped ticket, its generation and the required milestone. Use the existing stable key representation across processes. Different repositories, reopened tickets and different milestones must not collide. Never sum counts for different milestones of the same ticket.

| Input | Who supplies it |
| --- | --- |
| `revision` | The caller binds the authorized scope, plan, trigger policy and current ticket facts to one revision. A pause or approval changes it even when no edge changes. |
| `targets` | Build Order provides the covered prerequisite keys from its validated plan, including those with no dependents. A partial UI projection is insufficient. |
| `rows` | Group the current actionable steps by scoped dependent and generation. Each step carries its own distinct unmet targets, including applicable ticket-wide prerequisites. [Ticket Handling](reviews/01-13.md#v1-09-a) supplies satisfaction and whether that step could start or resume if those edges cleared. Represent a simple ticket as one step. |
| `complete` | The trusted caller verifies coverage, authority and freshness at the observation boundary. Reject ambiguous rows, unresolved endpoints, cycles, restricted evidence or mixed revisions before calculating. A worker cannot self-certify coverage. |

Initialize every covered target to zero. For each ticket, examine its steps once. Ignore independently held steps. If any step is already runnable, skip this ticket. Otherwise collect each step's sole distinct unmet target, if it has one. Increment each collected target **once for this ticket**, even when two steps need the same result. Deduplicate repeated observations by scoped step before counting. Missing step coverage, flattened alternatives or contradictory observations make the comparison unavailable. This takes one pass over tickets, steps and hard edges. No traversal per candidate, clock, I/O or stored priority label. Replaying a snapshot reproduces its answer. The recipient checks freshness before use.

- **Zero** is a known result. Missing coverage, a missing target or a mismatched revision means **unavailable**. Skip the preference for the competing set in that case. Do not fill gaps from a different machine or a previous revision.
- **Scheduler** receives the trusted result optionally. It owns urgency, service, tie breaks and wait protection. These inputs can change the winner without changing impact. [Host Capacity](../components/BO-28.md) owns the safety check and grant. Neither component computes the count.
- **CLI, dashboard and agents** read the same authorized result or call the same Build Order export locally on equivalent inputs. Never derive a score from a filtered graph. A restricted reader gets no hidden count. A standalone Scheduler can still use ordinary order without Build Order installed.

**Why here?** [Structural waves](reviews/40-52.md#v1-40-b) already use validated dependency direction. Keeping the calculation beside that graph avoids a second parser or a mandatory Scheduler install for a read-only tool. Keep the planner import independent of the renderer. [Scheduler’s contract](reviews/27-39.md#v1-30-a) already separates eligibility from ranking. A new shared component would add a package boundary for one operation.

**Smallest regression.** B needs A and C and is paused. Deliver C. The impact of A stays zero. Remove only the pause and A scores one. Replay the earlier snapshot and A scores zero again. Change only priority, machine load or queue order and the score stays fixed. The structural waves never change.

### When a ticket has several steps

For one Active ticket, compare delivering hit H alone with delivering transcript T alone. Each column starts from the original snapshot.

| Remaining steps | Credit for H | Credit for T |
| --- | ---: | ---: |
| Wiring needs H. Captions need T. | 1 | 1 |
| One integration check needs both H and T. | 0 | 0 |
| Wiring and playback each need H. | 1 | 0 |
| Wiring needs H. Captions need T and are paused. | 1 | 0 |
| Wiring needs H. Another step is ready now. | 0 | 0 |

The [grouped Lean proof](../../../2026-12-17-reuse-options/probes/GROUPED.md) establishes the change in readiness for any number of alternative steps on each distinct ticket. Its input already groups the steps. The caller must establish that grouping and coverage. The [offline fixture](wait-orders.mjs) compares these cases with the change in readiness before and after one delivery. Keep ordinary order when a caller only has a merged list and cannot distinguish the first two cases.

## Replay on the real plan

The [fixture](impact-probe.exs) loads [285 parked tickets and 383 prerequisites](../graph.json). It runs [V0’s reach calculation](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/start_trigger/critical_path.ex#L4-L17) and independently compares structurally ready sets. For this hypothetical comparison assume equal urgency, service and permission, no independent holds, and immediate satisfaction on verified delivery. Live issues remain parked. This does not reorder the pilot.

| Hypothetical deliveries | Candidate | Direct dependents | V0 open descendants | Newly ready |
| --- | --- | ---: | ---: | --- |
| #9073–75 | [#9076](https://github.com/aiur-team/aiur/issues/9076) | 17 | 34 | 0 |
| Same | [#9061](https://github.com/aiur-team/aiur/issues/9061) | 2 | 22 | **2** · #9062 and #9063 |
| Also #9116–18, #9137–38 and #9259–60 | #9076 | 17 | 34 | **3** · #9119, #9139 and #9261 |
| Same | #9061 | 2 | 22 | 2 · #9062 and #9063 |

The first choice reverses on the second snapshot. Both raw counts stayed fixed. A saved priority label based on either count would miss that change.

```sh
elixir docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/impact-probe.exs
```

Ran on Linux with Elixir 1.18.3 and OTP 27, which supplies `:json`. The repository pins differ. The research model matched an independent before-and-after ready-set calculation for all 282 and 275 remaining targets in the two snapshots. A separate Elixir process reversed the row and target order with identical results. Additional fixtures cover a pause-only change and replay, a joint prerequisite, duplicate edges, repository and generation isolation, milestone separation and incomplete coverage. Both calculations below passed. These checks exercise normalized fixtures, with no production TypeScript implementation, live tracker or cross-machine launch.

## Several slots open at once

The [V1-30-B example](reviews/27-39.md#v1-30-b) expects two equally weighted initiatives to split ten slots evenly when prior service is 99 and 100. Reusing those totals for all ten selections gives every start to the first initiative. An occupancy tie break never applies because 99 stays below 100.

For **new sessions in one preview**, compare `(measured slot-ms + provisionally selected slots × common duration in ms) / weight` by exact integer cross-products. Use the same complete service window for every initiative. Supply one positive integer duration for the whole batch. Keep urgency, eligibility, remaining capacity and funding checks for every selection. Only ties after service and weighted occupancy reach the optional impact comparison.

Use ten milliseconds for each one-slot job in this synthetic case. Choosing A makes the next comparison 109 against 100. Choosing B makes it 109 against 110. Ten choices give five each in either host order. Work inside an existing session never adds another session charge. Without an agreed duration, preview just one start and refresh service before another. Missing required service stays unknown.

Discard the temporary totals on withdrawal or replanning. A second preview creates no service or reservation. Debit shared [host room](HOST-CAPACITY.md#two-routes-to-one-budget) once per selection. At dispatch reconcile the actual grant and count elapsed occupancy once by dispatch identity across mirrors. The [fixture](wait-orders.mjs) checks the arithmetic only. Compare different durations and actual delivery before enabling any forecast.

## Apply the preference at the bottleneck

1. **Keep authority intact.** Exclude infeasible, unfunded, paused or unauthorized operations. Honor explicit urgency, mandatory order, reservations and machine assignments. For **new sessions**, apply [weighted service including provisional selections](#several-slots-open-at-once) before comparing impact. Never recalculate initiative weights from graph size. An operation within an existing session consumes no second session share.
2. **Rank only competing operations.** Within the same eligible class compare newly ready counts descending, then ordinary queue order and stable work key. For waiting steps use oldest wait then stable key on ties. With no scarce resource or only one eligible candidate, skip scoring. An independent tool on another resource need not wait for a higher score.
3. **Bound overtaking.** Start the experiment with one pass. If a younger operation beats the oldest fitting waiter on impact, protect that waiter at the next matching opportunity in its class. Use its existing wait identity across retries and charge a pass only on a committed grant. If that history is unavailable, fall back to oldest first. Follow [the existing large-job rule](HOST-CAPACITY.md#the-smallest-change) when a feasible older operation repeatedly cannot fit. No guarantee can force a start under a continuing hard stop.
4. **When both agents are already busy**, at the next safe boundary narrow or defer the lower-impact competing command first. Leave the higher-impact command at its useful width if safe. For example, two parallel test steps each request four threads next round. With six available and equivalent two-thread execution, try four for the blocker and two for the feature. When only one fits, the feature waits. Apply a native live change only if supported and confirmed. An indivisible running command keeps its grant until release. Never speculate that throttling CPU frees memory. Keep emergency protection independent.
5. **Recheck before granting.** Scheduler chooses from the current competing requests. Host Capacity serializes the chosen grant once across local callers. A stale choice triggers a new comparison. A queue hint cannot reserve a slot. Require a common authorized comparison at the actual contention point. With isolated launchers that cannot see the competing requests, preserve the safe local fallback and report that priority was unavailable.

Show an authorized operator the actual decision, for example “Verification got four threads. Three tickets depend only on its passing. Feature tests got two threads. Both sessions remain active.” Record the input revision, constraint, action, protected wait, subsequent releases and verification outcome once per decision change. Avoid a polling loop, extra model turns or a new ticket state.

## Where the rule loses

[Gas City](https://github.com/gastownhall/gascity/blob/7b8fe12c52201372714904511380f9d423a01ca2/internal/readywork/query.go#L63-L69) and [Symphony](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/elixir/lib/symphony_elixir/orchestrator.ex#L785-L803) offer simple priority, age and identity baselines for ready work. [Beads tests](https://github.com/gastownhall/beads/blob/4c21ddec803fe9c9c36e23d4605b0eade98af753/backend/conformance/audit_dependencies_readiness.go#L258-L284) explicitly distinguish all dependents from blocking edges. Even the blocking count alone misses the other prerequisites. Reuse those distinctions without adding a dependency.

In the fixture two equally urgent final checks share one serial resource. A takes four ticks and B takes one. B arrived first. All tickets are requested at tick zero. Released children can run immediately in parallel elsewhere. These are invented durations for testing the rule, **not measured speedups**.

| Independent work following each check | B first, baseline | A first, release count | Lesson |
| --- | --- | --- | --- |
| A releases three five-tick jobs. B releases none. | Last delivery at 10, sum of completion times 36 | Last at 9, sum 36 | The whole batch finishes earlier. The feature finishes at 5 instead of 1. Mean delivery time is unchanged. |
| A releases three one-tick jobs. B releases one nine-tick job. | Last at 10, sum 34 | Last at 14, sum 38 | One long chain matters more than three short branches. A raw count cannot infer duration or business value. |

**Smallest disproof.** Replay recorded contention against current priority and oldest-first, raw downstream reach and immediate release counts. Hold readiness, capacity, native widths, operator intent and work mix fixed. Include failed verification, repeat arrivals, stale peers, slow chains and deliberately split tickets. Compare verified request latency, time until dependents really start, worst wait, delivery rate, retries, cost and host responsiveness. Count unfinished work. Require repeatable delivery improvement with a predeclared wait and safety budget before enabling a preference. Keep ordinary order if the extra evidence costs more than it saves. Evaluate duration estimates only if long-chain inversions recur.

## Handoff

The proposed Build Order calculation is 5/5 deterministic. [#9212](https://github.com/aiur-team/aiur/issues/9212) currently covers only `analyzeOrder` and its test. Record the separate `ticketImpact(snapshot)` export as a scope amendment before implementing it. Keep `analyzeOrder` usable with a saved plan alone. The [ticket decision](../tickets/V1-09-A.md) must supply all independent conditions. One refusal reason cannot establish that a dependent is otherwise ready.

Use the existing Scheduler for comparison only. Keep both package options open. A skill explains why the plan has those hard edges. A launcher enforces the chosen resource limit. No separate scoring service, tunable coefficients, learned priorities or new tracker writes.

The filed [Task definition](../tickets/V1-30-A.md) lacks this evidence. The [ranking ticket](../tickets/V1-30-B.md) describes queue order directly after weighted occupancy. The [grant ticket](../tickets/V1-28-C.md) serializes grants without comparing waiters. **This is a proposed amendment.** Use the [scoped examples](HOST-CAPACITY.md#ticket-checks) to test a supplied snapshot and fake contention before extending a public interface.

For the first comparison, inject the shared result and existing wait order through the caller’s ranking fixture. Do not trust a score submitted by the competing agent. First prove that the selected work wins a shared permit in a two-launcher replay. If the existing caller cannot convey that choice, record the missing interface before implementing it. A sorted preview alone is insufficient.
