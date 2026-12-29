# Recommended ticket order

Planning only · one component at a time · skip unnecessary work. A lower number is a preference, never a blocker or permission.

Before the first edit use the [role guide](ROLES.md) and the [priority rules](PRIORITIES.md). Review a block only if the relevant caller needs it. Keep the [creator pilot](PILOT.md) short. All positions assume a full build. A narrower release needs only the selected work and its hard prerequisites.

Each ticket ID opens the current specification. The issue tracks scope and state. Use `node docs/v1.mts order 9061` for the reason behind a position and `node docs/v1.mts 9061` for the work. A dash means no prerequisite in the saved graph. Check live holds, authority and ownership separately.

[Full graph and structural waves](../validation.md) · [Later requests and conditional gaps](PRIORITIES.md#outside-the-baseline) · [Change the order](PRIORITIES.md#change-the-order) · [Source](order.json)

278 recommended tickets · 285 tickets in the full plan

- [1–4 · Recover one delegation](#recover-one-delegation)
- [5–6 · Capture a baseline](#capture-a-baseline)
- [7–11 · Reuse the plan and role](#reuse-the-plan-and-role)
- [12–15 · Close the creator loop](#close-the-creator-loop)
- [16–20 · Bound GitHub reads](#bound-github-reads)
- [21–35 · Prevent duplicate work](#prevent-duplicate-work)
- [36–46 · Prove each package](#prove-each-package)
- [47–63 · Protect the base](#protect-the-base)
- [64–83 · Coordinate one repository](#coordinate-one-repository)
- [84–99 · Reuse guidance safely](#reuse-guidance-safely)
- [100–117 · Connect dependent work](#connect-dependent-work)
- [118–154 · See actual work](#see-actual-work)
- [155–175 · Preserve the dashboard](#preserve-the-dashboard)
- [176–200 · Serve more callers](#serve-more-callers)
- [201–232 · Increase useful capacity](#increase-useful-capacity)
- [233–239 · Release on demand](#release-on-demand)
- [240–265 · Support other interfaces](#support-other-interfaces)
- [266–275 · Assess broader claims](#assess-broader-claims)
- [276–278 · Inspect saved work in the TUI](#inspect-saved-work-in-the-tui)

[Creator outcomes outside the baseline](#creator-outcomes)

For reference · [Phone App and Watch App are deferred indefinitely](#defer-phone-and-watch). The [full coverage report](#verify-full-coverage) requires both apps.

## Recover one delegation

Give every later ticket a role-bound handoff. Reserve without launch, bind the actual worker, exercise loss, then verify one result from a second process. Use native supervised work while recovery is unproved. Before #9064 identify the packed entry and original-attempt lookup. Report a missing adapter separately.

| Rank | Spec | Issue | Outcome | Needs |
| ---: | --- | --- | --- | --- |
| 1 | [V1-01-A](../components/BO-01.md#v1-01-a) | [#9061](https://github.com/aiur-team/aiur/issues/9061) | Agent Runner — Reserve an attempt before launch | — |
| 2 | [V1-01-B](../components/BO-01.md#v1-01-b) | [#9062](https://github.com/aiur-team/aiur/issues/9062) | Agent Runner — Bind the active role to a session | #9061 |
| 3 | [V1-01-C](../components/BO-01.md#v1-01-c) | [#9063](https://github.com/aiur-team/aiur/issues/9063) | Agent Runner — Recover an interrupted attempt by cursor | #9061 |
| 4 | [V1-01-D](../components/BO-01.md#v1-01-d) | [#9064](https://github.com/aiur-team/aiur/issues/9064) | Agent Runner — Delegate from an isolated Node caller | #9062, #9063 |

## Capture a baseline

Keep a measured starting point for every improvement. Record one observation and read a scoped cohort before changes obscure the old behavior. Begin with ordinary checks and delivery facts. Keep failed, unfinished and unmeasured work visible. Reuse the same definitions throughout the build. No experiment starts here.

| Rank | Spec | Issue | Outcome | Needs |
| ---: | --- | --- | --- | --- |
| 5 | [V1-31-A](../components/BO-31.md#v1-31-a) | [#9176](https://github.com/aiur-team/aiur/issues/9176) | Run Telemetry — Normalize one observation | — |
| 6 | [V1-33-A](../components/BO-33.md#v1-33-a) | [#9184](https://github.com/aiur-team/aiur/issues/9184) | Analytics — Freeze a scoped delivery cohort | — |

## Reuse the plan and role

Make later edits and skill selection repeatable. Check this saved order, pin one required skill and find the single guide that answers the request. Use the plan and role cards immediately. Look up an approved operation before writing a helper. Pull forward only a missing lookup or binding when the files fail.

| Rank | Spec | Issue | Outcome | Needs |
| ---: | --- | --- | --- | --- |
| 7 | [V1-40-A](../components/BO-40.md#v1-40-a) | [#9211](https://github.com/aiur-team/aiur/issues/9211) | Build Order — Validate a saved order | — |
| 8 | [V1-40-B](../components/BO-40.md#v1-40-b) | [#9212](https://github.com/aiur-team/aiur/issues/9212) | Build Order — Compute reproducible structural waves | #9211 |
| 9 | [V1-41-A](../components/BO-41.md#v1-41-a) | [#9215](https://github.com/aiur-team/aiur/issues/9215) | Skill Manager — Calculate one skill's file closure | — |
| 10 | [V1-42-A](../components/BO-42.md#v1-42-a) | [#9219](https://github.com/aiur-team/aiur/issues/9219) | Skill Directory — Project declared operations into a portable index | — |
| 11 | [V1-42-B](../components/BO-42.md#v1-42-b) | [#9220](https://github.com/aiur-team/aiur/issues/9220) | Skill Directory — Route a task with minimal context | #9219 |

## Close the creator loop

Reuse one authorized answer and distinguish queuing from actual worker receipt. This protects both UI iteration and the next blocked agent. Start from existing consumer bindings and cheap fixtures. An unavailable host keeps end-to-end delivery unverified. Never wait for a nonessential preference.

| Rank | Spec | Issue | Outcome | Needs |
| ---: | --- | --- | --- | --- |
| 12 | [V1-15-A](../components/BO-15.md#v1-15-a) | [#9116](https://github.com/aiur-team/aiur/issues/9116) | Request — Open a ticket-free Request | — |
| 13 | [V1-15-B](../components/BO-15.md#v1-15-b) | [#9117](https://github.com/aiur-team/aiur/issues/9117) | Request — Record a Command once | #9116 |
| 14 | [V1-50-A](../components/BO-50.md#v1-50-a) | [#9251](https://github.com/aiur-team/aiur/issues/9251) | Message Delivery — Preview one listener policy | — |
| 15 | [V1-50-C](../components/BO-50.md#v1-50-c) | [#9253](https://github.com/aiur-team/aiur/issues/9253) | Message Delivery — Reconcile attempts at their original target | #9251 |

## Bound GitHub reads

Qualify one funded GitHub reader and preserve the old dashboard navigation against a saved snapshot. Viewer counts must never change the upstream trace. Use an offline fixture until a caller needs live GitHub. Carry the zero-read check into every view. Never make a viewer wait on an unbounded refresh.

| Rank | Spec | Issue | Outcome | Needs |
| ---: | --- | --- | --- | --- |
| 16 | [V1-02-A](../components/BO-02.md#v1-02-a) | [#9065](https://github.com/aiur-team/aiur/issues/9065) | GitHub Access — Classify eligible gh calls | — |
| 17 | [V1-02-B](../components/BO-02.md#v1-02-b) | [#9066](https://github.com/aiur-team/aiur/issues/9066) | GitHub Access — Prove cache invalidation under overlap | #9065 |
| 18 | [V1-02-C](../components/BO-02.md#v1-02-c) | [#9067](https://github.com/aiur-team/aiur/issues/9067) | GitHub Access — Expose broker admission receipts | #9065 |
| 19 | [V1-02-D](../components/BO-02.md#v1-02-d) | [#9068](https://github.com/aiur-team/aiur/issues/9068) | GitHub Access — Read a ticket and its live verdicts | #9066, #9067 |
| 20 | [V1-48-A](../components/BO-48.md#v1-48-a) | [#9243](https://github.com/aiur-team/aiur/issues/9243) | Dashboard — Pin the dashboard drill-down and slot contract | — |

## Prevent duplicate work

Find a conflicting intent, resume the current attempt, verify the checkout, and protect the effect if two workers could race. Use live tracker reads and one writer until claims and fencing are proven. Bring the checkout or isolation slice forward before granting any additional writer.

| Rank | Spec | Issue | Outcome | Needs |
| ---: | --- | --- | --- | --- |
| 21 | [V1-08-A](../components/BO-08.md#v1-08-a) | [#9088](https://github.com/aiur-team/aiur/issues/9088) | Request Intake — Compare related work before proposing a ticket | — |
| 22 | [V1-09-A](../components/BO-09.md#v1-09-a) | [#9092](https://github.com/aiur-team/aiur/issues/9092) | Ticket Handling — Explain the next ticket action | — |
| 23 | [V1-09-B](../components/BO-09.md#v1-09-b) | [#9093](https://github.com/aiur-team/aiur/issues/9093) | Ticket Handling — Recover the existing attempt or PR | #9092 |
| 24 | [V1-26-A](../components/BO-26.md#v1-26-a) | [#9156](https://github.com/aiur-team/aiur/issues/9156) | Workspace Manager — Verify an existing checkout without mutation | — |
| 25 | [V1-26-B](../components/BO-26.md#v1-26-b) | [#9157](https://github.com/aiur-team/aiur/issues/9157) | Workspace Manager — Create an isolated writer at a pinned commit | #9156 |
| 26 | [V1-26-C](../components/BO-26.md#v1-26-c) | [#9158](https://github.com/aiur-team/aiur/issues/9158) | Workspace Manager — Preserve uncertain workspace ownership | #9156 |
| 27 | [V1-26-D](../components/BO-26.md#v1-26-d) | [#9159](https://github.com/aiur-team/aiur/issues/9159) | Workspace Manager — Resume after interrupted setup | #9157, #9158 |
| 28 | [V1-13-A](../components/BO-13.md#v1-13-a) | [#9109](https://github.com/aiur-team/aiur/issues/9109) | Agent Sandbox — Match an enforceable worker profile | — |
| 29 | [V1-13-B](../components/BO-13.md#v1-13-b) | [#9110](https://github.com/aiur-team/aiur/issues/9110) | Agent Sandbox — Bind one worker to native isolation | #9109 |
| 30 | [V1-13-C](../components/BO-13.md#v1-13-c) | [#9111](https://github.com/aiur-team/aiur/issues/9111) | Agent Sandbox — Confirm whole-tree cleanup | #9109 |
| 31 | [V1-13-D](../components/BO-13.md#v1-13-d) | [#9112](https://github.com/aiur-team/aiur/issues/9112) | Agent Sandbox — Qualify one isolated worker consumer | #9110, #9111 |
| 32 | [V1-03-A](../components/BO-03.md#v1-03-a) | [#9069](https://github.com/aiur-team/aiur/issues/9069) | Work Claims — Grant one scoped lease | — |
| 33 | [V1-03-B](../components/BO-03.md#v1-03-b) | [#9070](https://github.com/aiur-team/aiur/issues/9070) | Work Claims — Renew and hand back ownership | #9069 |
| 34 | [V1-03-C](../components/BO-03.md#v1-03-c) | [#9071](https://github.com/aiur-team/aiur/issues/9071) | Work Claims — Fence a protected effect at commit | #9069 |
| 35 | [V1-03-D](../components/BO-03.md#v1-03-d) | [#9072](https://github.com/aiur-team/aiur/issues/9072) | Work Claims — Recover an ambiguous publication | #9070, #9071 |

## Prove each package

Reuse artifact identity and consumer checks across packages. Give later integrations a small declaration, compatibility checks and an outside consumer. Start with a direct local test in the first ticket. Extract the repeated check only after two real consumers. Keep the all-components report last.

| Rank | Spec | Issue | Outcome | Needs |
| ---: | --- | --- | --- | --- |
| 36 | [V1-77-A](../components/BO-77.md#v1-77-a) | [#9340](https://github.com/aiur-team/aiur/issues/9340) | Component Tests — Report evidence for one packed artifact | — |
| 37 | [V1-77-B](../components/BO-77.md#v1-77-b) | [#9341](https://github.com/aiur-team/aiur/issues/9341) | Component Tests — Install outside the checkout | #9340 |
| 38 | [V1-77-C](../components/BO-77.md#v1-77-c) | [#9342](https://github.com/aiur-team/aiur/issues/9342) | Component Tests — Compare observable behavior across clients | #9340 |
| 39 | [V1-04-A](../components/BO-04.md#v1-04-a) | [#9073](https://github.com/aiur-team/aiur/issues/9073) | Shared Contracts — Validate one outside operation | — |
| 40 | [V1-04-B](../components/BO-04.md#v1-04-b) | [#9074](https://github.com/aiur-team/aiur/issues/9074) | Shared Contracts — Check wire compatibility across languages | #9073 |
| 41 | [V1-04-C](../components/BO-04.md#v1-04-c) | [#9075](https://github.com/aiur-team/aiur/issues/9075) | Shared Contracts — Identify uncovered operation outcomes | #9073 |
| 42 | [V1-04-D](../components/BO-04.md#v1-04-d) | [#9076](https://github.com/aiur-team/aiur/issues/9076) | Shared Contracts — Install an operation outside the monorepo | #9074, #9075 |
| 43 | [V1-12-A](../components/BO-12.md#v1-12-a) | [#9104](https://github.com/aiur-team/aiur/issues/9104) | Code Health — Report new ownership violations | — |
| 44 | [V1-12-B](../components/BO-12.md#v1-12-b) | [#9105](https://github.com/aiur-team/aiur/issues/9105) | Code Health — Distinguish consumers from duplicate implementations | #9104 |
| 45 | [V1-12-C](../components/BO-12.md#v1-12-c) | [#9107](https://github.com/aiur-team/aiur/issues/9107) | Code Health — Separate growth from moves and drift | #9104 |
| 46 | [V1-12-D](../components/BO-12.md#v1-12-d) | [#9108](https://github.com/aiur-team/aiur/issues/9108) | Code Health — Review a representative change offline | #9105, #9107 |

## Protect the base

Bound GitHub reads, pin failures to the right attempt and head, then enforce review and admission at the actual queue. Keep required checks. Prioritize a stale retry or missing queue entry blocking delivery. Use read-only evidence before considering any retry.

| Rank | Spec | Issue | Outcome | Needs |
| ---: | --- | --- | --- | --- |
| 47 | [V1-06-A](../components/BO-06.md#v1-06-a) | [#9081](https://github.com/aiur-team/aiur/issues/9081) | Main Branch Health — Resolve one required check set | — |
| 48 | [V1-06-B](../components/BO-06.md#v1-06-b) | [#9082](https://github.com/aiur-team/aiur/issues/9082) | Main Branch Health — Collect pinned branch observations | #9081 |
| 49 | [V1-06-C](../components/BO-06.md#v1-06-c) | [#9083](https://github.com/aiur-team/aiur/issues/9083) | Main Branch Health — Show branch health without a watcher | #9082, #9068 |
| 50 | [V1-10-A](../components/BO-10.md#v1-10-a) | [#9096](https://github.com/aiur-team/aiur/issues/9096) | PR Evidence Check — Classify proof for one head | — |
| 51 | [V1-10-B](../components/BO-10.md#v1-10-b) | [#9097](https://github.com/aiur-team/aiur/issues/9097) | PR Evidence Check — Check artifact identity from another host | #9096 |
| 52 | [V1-10-C](../components/BO-10.md#v1-10-c) | [#9098](https://github.com/aiur-team/aiur/issues/9098) | PR Evidence Check — Resolve reruns without trusting titles | #9096 |
| 53 | [V1-10-D](../components/BO-10.md#v1-10-d) | [#9099](https://github.com/aiur-team/aiur/issues/9099) | PR Evidence Check — Explain a PR decision in a clean checkout | #9097, #9098, #9068 |
| 54 | [V1-34-A](../components/BO-34.md#v1-34-a) | [#9188](https://github.com/aiur-team/aiur/issues/9188) | CI Diagnosis — Pin the failed attempt | — |
| 55 | [V1-34-B](../components/BO-34.md#v1-34-b) | [#9189](https://github.com/aiur-team/aiur/issues/9189) | CI Diagnosis — Challenge the first explanation | #9188 |
| 56 | [V1-34-C](../components/BO-34.md#v1-34-c) | [#9190](https://github.com/aiur-team/aiur/issues/9190) | CI Diagnosis — Hand a revision-bound diagnosis to review | #9189, #9068 |
| 57 | [V1-14-A](../components/BO-14.md#v1-14-a) | [#9113](https://github.com/aiur-team/aiur/issues/9113) | Review Policy — Explain which rule wins | — |
| 58 | [V1-14-B](../components/BO-14.md#v1-14-b) | [#9114](https://github.com/aiur-team/aiur/issues/9114) | Review Policy — Apply the finding threshold | #9113 |
| 59 | [V1-14-C](../components/BO-14.md#v1-14-c) | [#9115](https://github.com/aiur-team/aiur/issues/9115) | Review Policy — Compare the merge caller against fresh evidence | #9114 |
| 60 | [V1-11-A](../components/BO-11.md#v1-11-a) | [#9100](https://github.com/aiur-team/aiur/issues/9100) | Merge Queue — Evaluate admission for one target | — |
| 61 | [V1-11-B](../components/BO-11.md#v1-11-b) | [#9101](https://github.com/aiur-team/aiur/issues/9101) | Merge Queue — Enqueue the reviewed revision once | #9100 |
| 62 | [V1-11-C](../components/BO-11.md#v1-11-c) | [#9102](https://github.com/aiur-team/aiur/issues/9102) | Merge Queue — Resolve the landed commit on the target | #9100 |
| 63 | [V1-11-D](../components/BO-11.md#v1-11-d) | [#9103](https://github.com/aiur-team/aiur/issues/9103) | Merge Queue — Resume a queue observer after disconnect | #9101, #9102, #9083, #9099, #9115 |

## Coordinate one repository

Read real tracker identity, finish intake and ticket recovery and restore one interrupted conversation without a second owner. Keep the second tracker fixture local until needed. Never treat simulated reconciliation as cross-machine safety.

| Rank | Spec | Issue | Outcome | Needs |
| ---: | --- | --- | --- | --- |
| 64 | [V1-07-A](../components/BO-07.md#v1-07-a) | [#9084](https://github.com/aiur-team/aiur/issues/9084) | Issue Tracker — Expose a scoped tracker reader | — |
| 65 | [V1-07-B](../components/BO-07.md#v1-07-b) | [#9085](https://github.com/aiur-team/aiur/issues/9085) | Issue Tracker — Map a GitHub issue without a daemon | #9084 |
| 66 | [V1-07-C](../components/BO-07.md#v1-07-c) | [#9086](https://github.com/aiur-team/aiur/issues/9086) | Issue Tracker — Map Linear by immutable identity | #9084 |
| 67 | [V1-07-D](../components/BO-07.md#v1-07-d) | [#9087](https://github.com/aiur-team/aiur/issues/9087) | Issue Tracker — Verify an intake consumer across adapters | #9085, #9086, #9068 |
| 68 | [V1-08-B](../components/BO-08.md#v1-08-b) | [#9089](https://github.com/aiur-team/aiur/issues/9089) | Request Intake — Guard edits with the reviewed snapshot | #9088 |
| 69 | [V1-08-C](../components/BO-08.md#v1-08-c) | [#9090](https://github.com/aiur-team/aiur/issues/9090) | Request Intake — Preserve context when combining tickets | #9088 |
| 70 | [V1-08-D](../components/BO-08.md#v1-08-d) | [#9091](https://github.com/aiur-team/aiur/issues/9091) | Request Intake — Exercise concurrent intake from a tracker consumer | #9089, #9090, #9087, #9072 |
| 71 | [V1-09-C](../components/BO-09.md#v1-09-c) | [#9094](https://github.com/aiur-team/aiur/issues/9094) | Ticket Handling — Apply a proven terminal decision | #9092 |
| 72 | [V1-09-D](../components/BO-09.md#v1-09-d) | [#9095](https://github.com/aiur-team/aiur/issues/9095) | Ticket Handling — Replay a full ticket from a standalone worker | #9093, #9094, #9064, #9072, #9087 |
| 73 | [V1-20-A](../components/BO-20.md#v1-20-a) | [#9134](https://github.com/aiur-team/aiur/issues/9134) | Capability Routing — Describe the required operation and target | — |
| 74 | [V1-20-B](../components/BO-20.md#v1-20-b) | [#9135](https://github.com/aiur-team/aiur/issues/9135) | Capability Routing — Check each session's advertised capabilities | #9134 |
| 75 | [V1-20-C](../components/BO-20.md#v1-20-c) | [#9136](https://github.com/aiur-team/aiur/issues/9136) | Capability Routing — Walk through a dropped receipt | #9135 |
| 76 | [V1-49-A](../components/BO-49.md#v1-49-a) | [#9247](https://github.com/aiur-team/aiur/issues/9247) | Shared Chat — Select a channel and verify its audience | — |
| 77 | [V1-49-B](../components/BO-49.md#v1-49-b) | [#9248](https://github.com/aiur-team/aiur/issues/9248) | Shared Chat — Check service-only delivery receipts | #9247 |
| 78 | [V1-49-C](../components/BO-49.md#v1-49-c) | [#9249](https://github.com/aiur-team/aiur/issues/9249) | Shared Chat — Check a themed frontend without a local service | #9247 |
| 79 | [V1-49-D](../components/BO-49.md#v1-49-d) | [#9250](https://github.com/aiur-team/aiur/issues/9250) | Shared Chat — Rehearse independent Khala upgrades | #9248, #9249 |
| 80 | [V1-50-B](../components/BO-50.md#v1-50-b) | [#9252](https://github.com/aiur-team/aiur/issues/9252) | Message Delivery — Apply independent channel settings | #9251 |
| 81 | [V1-50-D](../components/BO-50.md#v1-50-d) | [#9254](https://github.com/aiur-team/aiur/issues/9254) | Message Delivery — Replay a disconnected worker handoff | #9252, #9253, #9064, #9250, #9136 |
| 82 | [V1-15-C](../components/BO-15.md#v1-15-c) | [#9118](https://github.com/aiur-team/aiur/issues/9118) | Request — Make the Request Widget independently usable | #9116 |
| 83 | [V1-15-D](../components/BO-15.md#v1-15-d) | [#9119](https://github.com/aiur-team/aiur/issues/9119) | Request — Reconcile terminal and widget receipts | #9117, #9118, #9076 |

## Reuse guidance safely

Carry forward only the proven skills, learn from a specific failure and resolve selected settings without installing a whole library. Prefer client-native loading. Defer installation or setup where a checked link or one project instruction already works.

| Rank | Spec | Issue | Outcome | Needs |
| ---: | --- | --- | --- | --- |
| 84 | [V1-55-A](../components/BO-55.md#v1-55-a) | [#9269](https://github.com/aiur-team/aiur/issues/9269) | Research Spike — Frame one decision with a stopping rule | — |
| 85 | [V1-55-B](../components/BO-55.md#v1-55-b) | [#9270](https://github.com/aiur-team/aiur/issues/9270) | Research Spike — Preserve a discoverable correction | #9269 |
| 86 | [V1-55-C](../components/BO-55.md#v1-55-c) | [#9271](https://github.com/aiur-team/aiur/issues/9271) | Research Spike — Check retrieval from two planning contexts | #9270 |
| 87 | [V1-40-C](../components/BO-40.md#v1-40-c) | [#9213](https://github.com/aiur-team/aiur/issues/9213) | Build Order — Project a feature without hiding dependencies | #9211 |
| 88 | [V1-40-D](../components/BO-40.md#v1-40-d) | [#9214](https://github.com/aiur-team/aiur/issues/9214) | Build Order — Exercise planner and renderer across releases | #9212, #9213, #9076 |
| 89 | [V1-41-B](../components/BO-41.md#v1-41-b) | [#9216](https://github.com/aiur-team/aiur/issues/9216) | Skill Manager — Preview upgrades against real target contents | #9215 |
| 90 | [V1-41-C](../components/BO-41.md#v1-41-c) | [#9217](https://github.com/aiur-team/aiur/issues/9217) | Skill Manager — Verify native changes and restore interrupted installs | #9215 |
| 91 | [V1-41-D](../components/BO-41.md#v1-41-d) | [#9218](https://github.com/aiur-team/aiur/issues/9218) | Skill Manager — Prove scoped installation across two clients | #9216, #9217, #9076 |
| 92 | [V1-42-C](../components/BO-42.md#v1-42-c) | [#9221](https://github.com/aiur-team/aiur/issues/9221) | Skill Directory — Review workflow friction without changing the project | #9219 |
| 93 | [V1-42-D](../components/BO-42.md#v1-42-d) | [#9222](https://github.com/aiur-team/aiur/issues/9222) | Skill Directory — Rehearse discovery from the public entry | #9220, #9221, #9076 |
| 94 | [V1-21-A](../components/BO-21.md#v1-21-a) | [#9137](https://github.com/aiur-team/aiur/issues/9137) | Configuration — Resolve only selected settings | — |
| 95 | [V1-21-B](../components/BO-21.md#v1-21-b) | [#9138](https://github.com/aiur-team/aiur/issues/9138) | Configuration — Explain bounds without exposing values | #9137 |
| 96 | [V1-21-C](../components/BO-21.md#v1-21-c) | [#9139](https://github.com/aiur-team/aiur/issues/9139) | Configuration — Show confirmed settings after reconnect | #9138, #9076 |
| 97 | [V1-54-A](../components/BO-54.md#v1-54-a) | [#9266](https://github.com/aiur-team/aiur/issues/9266) | Project Setup — Preview only the selected contribution | — |
| 98 | [V1-54-B](../components/BO-54.md#v1-54-b) | [#9267](https://github.com/aiur-team/aiur/issues/9267) | Project Setup — Explain the minimum installation | #9266 |
| 99 | [V1-54-C](../components/BO-54.md#v1-54-c) | [#9268](https://github.com/aiur-team/aiur/issues/9268) | Project Setup — Apply an approved preview and reconcile partial progress | #9267, #9139, #9218 |

## Connect dependent work

Recover a missed event, resume one step and flag a missed deadline without a polling turn. Reuse one watch for the same result. Bring forward just the missing operation when a real wait outlives its caller. Keep a working native listener. No unattended run follows from this plan.

| Rank | Spec | Issue | Outcome | Needs |
| ---: | --- | --- | --- | --- |
| 100 | [V1-16-A](../components/BO-16.md#v1-16-a) | [#9120](https://github.com/aiur-team/aiur/issues/9120) | Message Bus — Route local facts to matching listeners | — |
| 101 | [V1-16-B](../components/BO-16.md#v1-16-b) | [#9121](https://github.com/aiur-team/aiur/issues/9121) | Message Bus — Append retained facts before delivery | #9120 |
| 102 | [V1-16-C](../components/BO-16.md#v1-16-c) | [#9122](https://github.com/aiur-team/aiur/issues/9122) | Message Bus — Resume a bounded subscription | #9120 |
| 103 | [V1-16-D](../components/BO-16.md#v1-16-d) | [#9123](https://github.com/aiur-team/aiur/issues/9123) | Message Bus — Replay into a disconnected work view | #9121, #9122, #9076 |
| 104 | [V1-17-A](../components/BO-17.md#v1-17-a) | [#9124](https://github.com/aiur-team/aiur/issues/9124) | Repository Events — Normalize two observations of one change | — |
| 105 | [V1-17-B](../components/BO-17.md#v1-17-b) | [#9125](https://github.com/aiur-team/aiur/issues/9125) | Repository Events — Advance only complete catch-up windows | #9124 |
| 106 | [V1-17-C](../components/BO-17.md#v1-17-c) | [#9126](https://github.com/aiur-team/aiur/issues/9126) | Repository Events — Reconcile repository changes into a tracker view | #9125, #9068, #9123 |
| 107 | [V1-18-A](../components/BO-18.md#v1-18-a) | [#9127](https://github.com/aiur-team/aiur/issues/9127) | Triggers — Preview a timer or event without dispatch | — |
| 108 | [V1-18-B](../components/BO-18.md#v1-18-b) | [#9128](https://github.com/aiur-team/aiur/issues/9128) | Triggers — Coalesce delayed wakeups | #9127 |
| 109 | [V1-18-C](../components/BO-18.md#v1-18-c) | [#9129](https://github.com/aiur-team/aiur/issues/9129) | Triggers — Race a listener against a coordinator | #9128 |
| 110 | [V1-19-A](../components/BO-19.md#v1-19-a) | [#9130](https://github.com/aiur-team/aiur/issues/9130) | Workflow Engine — Preview a versioned workflow | — |
| 111 | [V1-19-B](../components/BO-19.md#v1-19-b) | [#9131](https://github.com/aiur-team/aiur/issues/9131) | Workflow Engine — Resume only incomplete steps | #9130 |
| 112 | [V1-19-C](../components/BO-19.md#v1-19-c) | [#9132](https://github.com/aiur-team/aiur/issues/9132) | Workflow Engine — Publish an independent evidence checkpoint | #9130 |
| 113 | [V1-19-D](../components/BO-19.md#v1-19-d) | [#9133](https://github.com/aiur-team/aiur/issues/9133) | Workflow Engine — Recover a gated design handoff | #9131, #9132, #9064, #9076 |
| 114 | [V1-35-A](../components/BO-35.md#v1-35-a) | [#9191](https://github.com/aiur-team/aiur/issues/9191) | Incident Alerts — Group repeated observations | — |
| 115 | [V1-35-B](../components/BO-35.md#v1-35-b) | [#9192](https://github.com/aiur-team/aiur/issues/9192) | Incident Alerts — Verify recovery and recurrence | #9191 |
| 116 | [V1-35-C](../components/BO-35.md#v1-35-c) | [#9193](https://github.com/aiur-team/aiur/issues/9193) | Incident Alerts — Persist a notice with the transition | #9191 |
| 117 | [V1-35-D](../components/BO-35.md#v1-35-d) | [#9194](https://github.com/aiur-team/aiur/issues/9194) | Incident Alerts — Replay a disconnected listener | #9192, #9193, #9123 |

## See actual work

Make attempt, usage and delay visible. Separate spend, provider quota and routing before wider delegation. Then recover open cases and handoffs without an Executor. Record a small local evidence trail immediately. Require trustworthy scoped measurements before expanding the spend or making comparisons.

| Rank | Spec | Issue | Outcome | Needs |
| ---: | --- | --- | --- | --- |
| 118 | [V1-31-B](../components/BO-31.md#v1-31-b) | [#9177](https://github.com/aiur-team/aiur/issues/9177) | Run Telemetry — Resume bounded imports | #9176 |
| 119 | [V1-31-C](../components/BO-31.md#v1-31-c) | [#9178](https://github.com/aiur-team/aiur/issues/9178) | Run Telemetry — Report live capture loss | #9176 |
| 120 | [V1-31-D](../components/BO-31.md#v1-31-d) | [#9179](https://github.com/aiur-team/aiur/issues/9179) | Run Telemetry — Recover an interrupted run history | #9177, #9178, #9064 |
| 121 | [V1-32-A](../components/BO-32.md#v1-32-a) | [#9180](https://github.com/aiur-team/aiur/issues/9180) | Run Snapshots — Replay a bounded attempt | — |
| 122 | [V1-32-B](../components/BO-32.md#v1-32-b) | [#9181](https://github.com/aiur-team/aiur/issues/9181) | Run Snapshots — Qualify terminal evidence | #9180 |
| 123 | [V1-32-C](../components/BO-32.md#v1-32-c) | [#9182](https://github.com/aiur-team/aiur/issues/9182) | Run Snapshots — Fence restored checkpoints | #9180 |
| 124 | [V1-32-D](../components/BO-32.md#v1-32-d) | [#9183](https://github.com/aiur-team/aiur/issues/9183) | Run Snapshots — Compare status clients after reconnect | #9181, #9182, #9179 |
| 125 | [V1-51-A](../components/BO-51.md#v1-51-a) | [#9255](https://github.com/aiur-team/aiur/issues/9255) | Agent Transcripts — Page an authorized saved session | — |
| 126 | [V1-51-B](../components/BO-51.md#v1-51-b) | [#9256](https://github.com/aiur-team/aiur/issues/9256) | Agent Transcripts — Resolve exact and approximate anchors | #9255 |
| 127 | [V1-51-C](../components/BO-51.md#v1-51-c) | [#9257](https://github.com/aiur-team/aiur/issues/9257) | Agent Transcripts — Keep session availability independent | #9255 |
| 128 | [V1-51-D](../components/BO-51.md#v1-51-d) | [#9258](https://github.com/aiur-team/aiur/issues/9258) | Agent Transcripts — Trace a decision through an offline viewer | #9256, #9257, #9179 |
| 129 | [V1-33-B](../components/BO-33.md#v1-33-b) | [#9185](https://github.com/aiur-team/aiur/issues/9185) | Analytics — Measure quiet work without double counting | #9184 |
| 130 | [V1-33-C](../components/BO-33.md#v1-33-c) | [#9186](https://github.com/aiur-team/aiur/issues/9186) | Analytics — Attribute unused capacity | #9184 |
| 131 | [V1-33-D](../components/BO-33.md#v1-33-d) | [#9187](https://github.com/aiur-team/aiur/issues/9187) | Analytics — Serve one reproducible digest | #9185, #9186, #9179, #9087 |
| 132 | [V1-22-A](../components/BO-22.md#v1-22-a) | [#9140](https://github.com/aiur-team/aiur/issues/9140) | Usage Ledger — Read a ticket from a scoped ledger snapshot | — |
| 133 | [V1-22-B](../components/BO-22.md#v1-22-b) | [#9141](https://github.com/aiur-team/aiur/issues/9141) | Usage Ledger — Replay corrected measurements | #9140 |
| 134 | [V1-22-C](../components/BO-22.md#v1-22-c) | [#9142](https://github.com/aiur-team/aiur/issues/9142) | Usage Ledger — Price covered categories | #9140 |
| 135 | [V1-22-D](../components/BO-22.md#v1-22-d) | [#9143](https://github.com/aiur-team/aiur/issues/9143) | Usage Ledger — Compare ticket consumers after replay | #9141, #9142, #9076 |
| 136 | [V1-25-A](../components/BO-25.md#v1-25-a) | [#9152](https://github.com/aiur-team/aiur/issues/9152) | Spend Limits — Quote a run against overlapping limits | — |
| 137 | [V1-25-B](../components/BO-25.md#v1-25-b) | [#9153](https://github.com/aiur-team/aiur/issues/9153) | Spend Limits — Reserve the last units atomically | #9152 |
| 138 | [V1-25-C](../components/BO-25.md#v1-25-c) | [#9154](https://github.com/aiur-team/aiur/issues/9154) | Spend Limits — Settle measured usage once | #9152 |
| 139 | [V1-25-D](../components/BO-25.md#v1-25-d) | [#9155](https://github.com/aiur-team/aiur/issues/9155) | Spend Limits — Reconcile competing unticketed launches | #9153, #9154, #9143 |
| 140 | [V1-23-A](../components/BO-23.md#v1-23-a) | [#9144](https://github.com/aiur-team/aiur/issues/9144) | Quota Monitor — Read the binding quota window | — |
| 141 | [V1-23-B](../components/BO-23.md#v1-23-b) | [#9145](https://github.com/aiur-team/aiur/issues/9145) | Quota Monitor — Deduplicate account observations across hosts | #9144 |
| 142 | [V1-23-C](../components/BO-23.md#v1-23-c) | [#9146](https://github.com/aiur-team/aiur/issues/9146) | Quota Monitor — Estimate depletion under stated load | #9144 |
| 143 | [V1-23-D](../components/BO-23.md#v1-23-d) | [#9147](https://github.com/aiur-team/aiur/issues/9147) | Quota Monitor — Compare an operator and an agent read | #9145, #9146 |
| 144 | [V1-24-A](../components/BO-24.md#v1-24-a) | [#9148](https://github.com/aiur-team/aiur/issues/9148) | Provider Selection — Explain eligible provider choices | — |
| 145 | [V1-24-B](../components/BO-24.md#v1-24-b) | [#9149](https://github.com/aiur-team/aiur/issues/9149) | Provider Selection — Classify failures without changing quota | #9148 |
| 146 | [V1-24-C](../components/BO-24.md#v1-24-c) | [#9150](https://github.com/aiur-team/aiur/issues/9150) | Provider Selection — Bound optional effort increases | #9148 |
| 147 | [V1-24-D](../components/BO-24.md#v1-24-d) | [#9151](https://github.com/aiur-team/aiur/issues/9151) | Provider Selection — Recheck a competing boost at dispatch | #9149, #9150, #9147, #9155 |
| 148 | [V1-36-A](../components/BO-36.md#v1-36-a) | [#9195](https://github.com/aiur-team/aiur/issues/9195) | Attention Inbox — Project unresolved source references | — |
| 149 | [V1-36-B](../components/BO-36.md#v1-36-b) | [#9196](https://github.com/aiur-team/aiur/issues/9196) | Attention Inbox — Route one case to one handler | #9195 |
| 150 | [V1-36-C](../components/BO-36.md#v1-36-c) | [#9197](https://github.com/aiur-team/aiur/issues/9197) | Attention Inbox — Preview unread items without side effects | #9195 |
| 151 | [V1-36-D](../components/BO-36.md#v1-36-d) | [#9198](https://github.com/aiur-team/aiur/issues/9198) | Attention Inbox — Recover a dashboard with no Executor | #9196, #9197, #9119, #9194 |
| 152 | [V1-78-A](../components/BO-78.md#v1-78-a) | [#9344](https://github.com/aiur-team/aiur/issues/9344) | Executor — Scope an optional coordination session | — |
| 153 | [V1-78-B](../components/BO-78.md#v1-78-b) | [#9345](https://github.com/aiur-team/aiur/issues/9345) | Executor — Recover a handoff from owner records | #9344 |
| 154 | [V1-78-C](../components/BO-78.md#v1-78-c) | [#9346](https://github.com/aiur-team/aiur/issues/9346) | Executor — Exercise a release without its coordinator | #9345, #9072, #9095, #9119 |

## Preserve the dashboard

Keep useful V0 interaction patterns. Make one new view usable without a second source of ticket state or a per-view GitHub read. Work from the old view and saved examples first. Move one affected view earlier if it is the cheapest way to inspect a caller outcome.

| Rank | Spec | Issue | Outcome | Needs |
| ---: | --- | --- | --- | --- |
| 155 | [V1-47-A](../components/BO-47.md#v1-47-a) | [#9239](https://github.com/aiur-team/aiur/issues/9239) | UI Kit — Scope control preferences to a supplied root | — |
| 156 | [V1-47-B](../components/BO-47.md#v1-47-b) | [#9240](https://github.com/aiur-team/aiur/issues/9240) | UI Kit — Preserve the existing dashboard palette | #9239 |
| 157 | [V1-47-C](../components/BO-47.md#v1-47-c) | [#9241](https://github.com/aiur-team/aiur/issues/9241) | UI Kit — Make confirmation keyboard safe | #9239 |
| 158 | [V1-47-D](../components/BO-47.md#v1-47-d) | [#9242](https://github.com/aiur-team/aiur/issues/9242) | UI Kit — Check two hosts from one packed import | #9240, #9241, #9076 |
| 159 | [V1-48-B](../components/BO-48.md#v1-48-b) | [#9244](https://github.com/aiur-team/aiur/issues/9244) | Dashboard — Mount independent dashboard contributions | #9243 |
| 160 | [V1-48-C](../components/BO-48.md#v1-48-c) | [#9245](https://github.com/aiur-team/aiur/issues/9245) | Dashboard — Bind navigation and actions to current scope | #9243 |
| 161 | [V1-48-D](../components/BO-48.md#v1-48-d) | [#9246](https://github.com/aiur-team/aiur/issues/9246) | Dashboard — Compare the packed dashboard with its approved revision | #9244, #9245, #9242 |
| 162 | [V1-58-A](../components/BO-58.md#v1-58-a) | [#9279](https://github.com/aiur-team/aiur/issues/9279) | Build Activity Board — Round-trip a scoped activity selection | — |
| 163 | [V1-58-B](../components/BO-58.md#v1-58-b) | [#9280](https://github.com/aiur-team/aiur/issues/9280) | Build Activity Board — Move list and board rendering behind package exports | #9279 |
| 164 | [V1-58-C](../components/BO-58.md#v1-58-c) | [#9281](https://github.com/aiur-team/aiur/issues/9281) | Build Activity Board — Connect an optional Build Order view | #9279 |
| 165 | [V1-58-D](../components/BO-58.md#v1-58-d) | [#9282](https://github.com/aiur-team/aiur/issues/9282) | Build Activity Board — Verify packed views in a host with changing access | #9280, #9281, #9214, #9183 |
| 166 | [V1-59-A](../components/BO-59.md#v1-59-a) | [#9283](https://github.com/aiur-team/aiur/issues/9283) | Ticket Details — Expose separately sourced ticket evidence | — |
| 167 | [V1-59-B](../components/BO-59.md#v1-59-b) | [#9284](https://github.com/aiur-team/aiur/issues/9284) | Ticket Details — Fence late reads and older history | #9283 |
| 168 | [V1-59-C](../components/BO-59.md#v1-59-c) | [#9285](https://github.com/aiur-team/aiur/issues/9285) | Ticket Details — Restore focus and preserve authorized actions | #9284, #9087 |
| 169 | [V1-60-A](../components/BO-60.md#v1-60-a) | [#9286](https://github.com/aiur-team/aiur/issues/9286) | Conversation Widget — Scope draft acknowledgments by thread and version | — |
| 170 | [V1-60-B](../components/BO-60.md#v1-60-b) | [#9287](https://github.com/aiur-team/aiur/issues/9287) | Conversation Widget — Release optional media on cancellation | #9286 |
| 171 | [V1-60-C](../components/BO-60.md#v1-60-c) | [#9288](https://github.com/aiur-team/aiur/issues/9288) | Conversation Widget — Embed a pending Request beside ordinary chat | #9287, #9119 |
| 172 | [V1-56-A](../components/BO-56.md#v1-56-a) | [#9272](https://github.com/aiur-team/aiur/issues/9272) | Documentation Site — Project a frozen release into public records | — |
| 173 | [V1-56-B](../components/BO-56.md#v1-56-b) | [#9273](https://github.com/aiur-team/aiur/issues/9273) | Documentation Site — Preserve renamed operations across discovery surfaces | #9272 |
| 174 | [V1-56-C](../components/BO-56.md#v1-56-c) | [#9274](https://github.com/aiur-team/aiur/issues/9274) | Documentation Site — Demonstrate one interaction on a known release | #9272 |
| 175 | [V1-56-D](../components/BO-56.md#v1-56-d) | [#9275](https://github.com/aiur-team/aiur/issues/9275) | Documentation Site — Check discovery and publication in a browser | #9273, #9274, #9222, #9242 |

## Serve more callers

Use one declaration across the smallest CLI, SDK, HTTP and MCP surfaces. Add other clients only for demonstrated uses. Import one operation directly until there is a second real consumer. Avoid regenerating separate registries.

| Rank | Spec | Issue | Outcome | Needs |
| ---: | --- | --- | --- | --- |
| 176 | [V1-45-A](../components/BO-45.md#v1-45-a) | [#9231](https://github.com/aiur-team/aiur/issues/9231) | CLI — Resolve commands without loading handlers | — |
| 177 | [V1-45-B](../components/BO-45.md#v1-45-b) | [#9232](https://github.com/aiur-team/aiur/issues/9232) | CLI — Decode input and dispatch a single operation | #9231 |
| 178 | [V1-45-C](../components/BO-45.md#v1-45-c) | [#9233](https://github.com/aiur-team/aiur/issues/9233) | CLI — Separate machine output from diagnostics | #9231 |
| 179 | [V1-45-D](../components/BO-45.md#v1-45-d) | [#9234](https://github.com/aiur-team/aiur/issues/9234) | CLI — Exercise install and removal from a script | #9232, #9233, #9076 |
| 180 | [V1-44-A](../components/BO-44.md#v1-44-a) | [#9227](https://github.com/aiur-team/aiur/issues/9227) | Aiur SDK — Bind one typed operation | — |
| 181 | [V1-44-B](../components/BO-44.md#v1-44-b) | [#9228](https://github.com/aiur-team/aiur/issues/9228) | Aiur SDK — Invoke a versioned prebuilt tool | #9227 |
| 182 | [V1-44-C](../components/BO-44.md#v1-44-c) | [#9229](https://github.com/aiur-team/aiur/issues/9229) | Aiur SDK — Carry keyed effects over HTTP | #9227 |
| 183 | [V1-44-D](../components/BO-44.md#v1-44-d) | [#9230](https://github.com/aiur-team/aiur/issues/9230) | Aiur SDK — Prove consumer parity outside the workspace | #9228, #9229, #9076 |
| 184 | [V1-46-A](../components/BO-46.md#v1-46-a) | [#9235](https://github.com/aiur-team/aiur/issues/9235) | Web API Host — Compile selected HTTP routes | — |
| 185 | [V1-46-B](../components/BO-46.md#v1-46-b) | [#9236](https://github.com/aiur-team/aiur/issues/9236) | Web API Host — Enforce scope and project replies | #9235 |
| 186 | [V1-46-C](../components/BO-46.md#v1-46-c) | [#9237](https://github.com/aiur-team/aiur/issues/9237) | Web API Host — Bound and cancel event streams | #9235 |
| 187 | [V1-46-D](../components/BO-46.md#v1-46-d) | [#9238](https://github.com/aiur-team/aiur/issues/9238) | Web API Host — Mount an isolated activity reader | #9236, #9237, #9076 |
| 188 | [V1-53-A](../components/BO-53.md#v1-53-a) | [#9262](https://github.com/aiur-team/aiur/issues/9262) | MCP Server — Select read exports without shadowing | — |
| 189 | [V1-53-B](../components/BO-53.md#v1-53-b) | [#9263](https://github.com/aiur-team/aiur/issues/9263) | MCP Server — Serve a local reader over stdio | #9262 |
| 190 | [V1-53-C](../components/BO-53.md#v1-53-c) | [#9264](https://github.com/aiur-team/aiur/issues/9264) | MCP Server — Bind each HTTP request to the host identity | #9262 |
| 191 | [V1-53-D](../components/BO-53.md#v1-53-d) | [#9265](https://github.com/aiur-team/aiur/issues/9265) | MCP Server — Prove remote parity after permission changes | #9263, #9264, #9076 |
| 192 | [V1-67-A](../components/BO-67.md#v1-67-a) | [#9308](https://github.com/aiur-team/aiur/issues/9308) | MCP Builder — Select one useful host operation | — |
| 193 | [V1-67-B](../components/BO-67.md#v1-67-b) | [#9309](https://github.com/aiur-team/aiur/issues/9309) | MCP Builder — Translate the host contract through its SDK | #9308 |
| 194 | [V1-67-C](../components/BO-67.md#v1-67-c) | [#9310](https://github.com/aiur-team/aiur/issues/9310) | MCP Builder — Compare two independent consumers | #9309 |
| 195 | [V1-63-A](../components/BO-63.md#v1-63-a) | [#9295](https://github.com/aiur-team/aiur/issues/9295) | Artifact Bridge — Select one authorized artifact operation | — |
| 196 | [V1-63-B](../components/BO-63.md#v1-63-b) | [#9296](https://github.com/aiur-team/aiur/issues/9296) | Artifact Bridge — Verify a versioned handoff offline | #9295 |
| 197 | [V1-63-C](../components/BO-63.md#v1-63-c) | [#9297](https://github.com/aiur-team/aiur/issues/9297) | Artifact Bridge — Recover an uncertain conditional update | #9296, #9136 |
| 198 | [V1-65-A](../components/BO-65.md#v1-65-a) | [#9302](https://github.com/aiur-team/aiur/issues/9302) | Session Launcher — Describe a verifiable local shell identity | — |
| 199 | [V1-65-B](../components/BO-65.md#v1-65-b) | [#9303](https://github.com/aiur-team/aiur/issues/9303) | Session Launcher — Document duplicate-safe tmux attachment | #9302 |
| 200 | [V1-65-C](../components/BO-65.md#v1-65-c) | [#9304](https://github.com/aiur-team/aiur/issues/9304) | Session Launcher — Rehearse reconnect without a daemon | #9303 |

## Increase useful capacity

Prioritize verification under pressure. Share prepared inputs safely, offer a remote host and recover without duplicate effects. Stay on one supervised machine until a measured bottleneck or a named remote user justifies more. Demand real host evidence before a distributed claim.

| Rank | Spec | Issue | Outcome | Needs |
| ---: | --- | --- | --- | --- |
| 201 | [V1-28-A](../components/BO-28.md#v1-28-a) | [#9164](https://github.com/aiur-team/aiur/issues/9164) | Host Capacity — Calculate limiting headroom | — |
| 202 | [V1-28-B](../components/BO-28.md#v1-28-b) | [#9165](https://github.com/aiur-team/aiur/issues/9165) | Host Capacity — Read constrained host samples | #9164 |
| 203 | [V1-28-C](../components/BO-28.md#v1-28-c) | [#9166](https://github.com/aiur-team/aiur/issues/9166) | Host Capacity — Serialize reservations and release | #9164 |
| 204 | [V1-28-D](../components/BO-28.md#v1-28-d) | [#9167](https://github.com/aiur-team/aiur/issues/9167) | Host Capacity — Recover admission after launcher loss | #9165, #9166 |
| 205 | [V1-29-A](../components/BO-29.md#v1-29-a) | [#9168](https://github.com/aiur-team/aiur/issues/9168) | Build Queue — Preview allocation changes | — |
| 206 | [V1-29-B](../components/BO-29.md#v1-29-b) | [#9169](https://github.com/aiur-team/aiur/issues/9169) | Build Queue — Commit a reviewed revision once | #9168 |
| 207 | [V1-29-C](../components/BO-29.md#v1-29-c) | [#9170](https://github.com/aiur-team/aiur/issues/9170) | Build Queue — Expose unapplied peer changes | #9168 |
| 208 | [V1-29-D](../components/BO-29.md#v1-29-d) | [#9171](https://github.com/aiur-team/aiur/issues/9171) | Build Queue — Reconcile the allocation editor | #9169, #9170, #9076 |
| 209 | [V1-30-A](../components/BO-30.md#v1-30-a) | [#9172](https://github.com/aiur-team/aiur/issues/9172) | Scheduler — Explain eligible work and host pairs | — |
| 210 | [V1-30-B](../components/BO-30.md#v1-30-b) | [#9173](https://github.com/aiur-team/aiur/issues/9173) | Scheduler — Rank initiatives by service received | #9172 |
| 211 | [V1-30-C](../components/BO-30.md#v1-30-c) | [#9174](https://github.com/aiur-team/aiur/issues/9174) | Scheduler — Stabilize placement across peers | #9172 |
| 212 | [V1-30-D](../components/BO-30.md#v1-30-d) | [#9175](https://github.com/aiur-team/aiur/issues/9175) | Scheduler — Challenge dispatch after preview | #9173, #9174, #9167, #9171, #9072 |
| 213 | [V1-27-A](../components/BO-27.md#v1-27-a) | [#9160](https://github.com/aiur-team/aiur/issues/9160) | Workspace Prewarming — Fingerprint compatible setup inputs | — |
| 214 | [V1-27-B](../components/BO-27.md#v1-27-b) | [#9161](https://github.com/aiur-team/aiur/issues/9161) | Workspace Prewarming — Publish one completed generation | #9160 |
| 215 | [V1-27-C](../components/BO-27.md#v1-27-c) | [#9162](https://github.com/aiur-team/aiur/issues/9162) | Workspace Prewarming — Restore a private generation | #9160 |
| 216 | [V1-27-D](../components/BO-27.md#v1-27-d) | [#9163](https://github.com/aiur-team/aiur/issues/9163) | Workspace Prewarming — Compare checkout costs in parallel | #9161, #9162, #9159 |
| 217 | [V1-37-A](../components/BO-37.md#v1-37-a) | [#9199](https://github.com/aiur-team/aiur/issues/9199) | Project Runtime — Bind commands to an explicit project | — |
| 218 | [V1-37-B](../components/BO-37.md#v1-37-b) | [#9200](https://github.com/aiur-team/aiur/issues/9200) | Project Runtime — Apply project controls atomically | #9199 |
| 219 | [V1-37-C](../components/BO-37.md#v1-37-c) | [#9201](https://github.com/aiur-team/aiur/issues/9201) | Project Runtime — Pass scope through worker admission | #9199 |
| 220 | [V1-37-D](../components/BO-37.md#v1-37-d) | [#9202](https://github.com/aiur-team/aiur/issues/9202) | Project Runtime — Restart one project under shared load | #9200, #9201, #9064, #9112, #9159, #9167 |
| 221 | [V1-38-A](../components/BO-38.md#v1-38-a) | [#9203](https://github.com/aiur-team/aiur/issues/9203) | Machine Gateway — Inspect a registered destination | — |
| 222 | [V1-38-B](../components/BO-38.md#v1-38-b) | [#9204](https://github.com/aiur-team/aiur/issues/9204) | Machine Gateway — Authorize a scoped receiver call | #9203 |
| 223 | [V1-38-C](../components/BO-38.md#v1-38-c) | [#9205](https://github.com/aiur-team/aiur/issues/9205) | Machine Gateway — Recover remote receipts | #9203 |
| 224 | [V1-38-D](../components/BO-38.md#v1-38-d) | [#9206](https://github.com/aiur-team/aiur/issues/9206) | Machine Gateway — Exercise replacement during remote pause | #9204, #9205, #9202 |
| 225 | [V1-39-A](../components/BO-39.md#v1-39-a) | [#9207](https://github.com/aiur-team/aiur/issues/9207) | Fleet View — Reconcile scoped fleet observations | — |
| 226 | [V1-39-B](../components/BO-39.md#v1-39-b) | [#9208](https://github.com/aiur-team/aiur/issues/9208) | Fleet View — Distinguish claim conflicts and releases | #9207 |
| 227 | [V1-39-C](../components/BO-39.md#v1-39-c) | [#9209](https://github.com/aiur-team/aiur/issues/9209) | Fleet View — Expose a dated Node read | #9207 |
| 228 | [V1-39-D](../components/BO-39.md#v1-39-d) | [#9210](https://github.com/aiur-team/aiur/issues/9210) | Fleet View — Verify one view in two consumers | #9208, #9209, #9206, #9183 |
| 229 | [V1-64-A](../components/BO-64.md#v1-64-a) | [#9298](https://github.com/aiur-team/aiur/issues/9298) | Host Actions — Resolve a bounded preview action | — |
| 230 | [V1-64-B](../components/BO-64.md#v1-64-b) | [#9299](https://github.com/aiur-team/aiur/issues/9299) | Host Actions — Reconcile one durable job identity | #9298 |
| 231 | [V1-64-C](../components/BO-64.md#v1-64-c) | [#9300](https://github.com/aiur-team/aiur/issues/9300) | Host Actions — Verify artifacts before returning a receipt | #9298 |
| 232 | [V1-64-D](../components/BO-64.md#v1-64-d) | [#9301](https://github.com/aiur-team/aiur/issues/9301) | Host Actions — Recover a lost editor preview response | #9299, #9300, #9206 |

## Release on demand

Bind publication to the approved artifact and target and reconcile a lost receipt. Rehearse locally. A real release needs separate permission. Move just the packaging operation forward for an actual consumer.

| Rank | Spec | Issue | Outcome | Needs |
| ---: | --- | --- | --- | --- |
| 233 | [V1-43-A](../components/BO-43.md#v1-43-a) | [#9223](https://github.com/aiur-team/aiur/issues/9223) | Release Automation — Freeze the artifact set for one revision | — |
| 234 | [V1-43-B](../components/BO-43.md#v1-43-b) | [#9224](https://github.com/aiur-team/aiur/issues/9224) | Release Automation — Classify observations for each registry | #9223 |
| 235 | [V1-43-C](../components/BO-43.md#v1-43-c) | [#9225](https://github.com/aiur-team/aiur/issues/9225) | Release Automation — Resume only proven missing uploads | #9223 |
| 236 | [V1-43-D](../components/BO-43.md#v1-43-d) | [#9226](https://github.com/aiur-team/aiur/issues/9226) | Release Automation — Verify a partially released Node wrapper | #9224, #9225, #9076 |
| 237 | [V1-57-A](../components/BO-57.md#v1-57-a) | [#9276](https://github.com/aiur-team/aiur/issues/9276) | Release Manager — Specify target-bound release evidence | — |
| 238 | [V1-57-B](../components/BO-57.md#v1-57-b) | [#9277](https://github.com/aiur-team/aiur/issues/9277) | Release Manager — Rehearse recovery from an interrupted canary | #9276 |
| 239 | [V1-57-C](../components/BO-57.md#v1-57-c) | [#9278](https://github.com/aiur-team/aiur/issues/9278) | Release Manager — Validate a rollback before reporting recovery | #9277, #9206, #9226 |

## Support other interfaces

Meet a caller on a paired device or in a voice conversation with reversible controls and scoped notifications. Skip hardware and voice work outside an actual product need. An OGM request can select its voice subset independently.

| Rank | Spec | Issue | Outcome | Needs |
| ---: | --- | --- | --- | --- |
| 240 | [V1-72-A](../components/BO-72.md#v1-72-a) | [#9324](https://github.com/aiur-team/aiur/issues/9324) | Speech Transcription — Apply one ordered transcript event | — |
| 241 | [V1-72-B](../components/BO-72.md#v1-72-b) | [#9325](https://github.com/aiur-team/aiur/issues/9325) | Speech Transcription — Bound finalization and reconnects | #9324 |
| 242 | [V1-72-C](../components/BO-72.md#v1-72-c) | [#9326](https://github.com/aiur-team/aiur/issues/9326) | Speech Transcription — Verify dictation in an editable composer | #9325 |
| 243 | [V1-73-A](../components/BO-73.md#v1-73-a) | [#9327](https://github.com/aiur-team/aiur/issues/9327) | Speech Synthesis — Play a bounded utterance | — |
| 244 | [V1-73-B](../components/BO-73.md#v1-73-b) | [#9328](https://github.com/aiur-team/aiur/issues/9328) | Speech Synthesis — Publish complete narration files | #9327 |
| 245 | [V1-73-C](../components/BO-73.md#v1-73-c) | [#9329](https://github.com/aiur-team/aiur/issues/9329) | Speech Synthesis — Interrupt a digest without leaking old audio | #9328 |
| 246 | [V1-75-A](../components/BO-75.md#v1-75-a) | [#9334](https://github.com/aiur-team/aiur/issues/9334) | Voice Conversation — Version the editable turn | — |
| 247 | [V1-75-B](../components/BO-75.md#v1-75-b) | [#9335](https://github.com/aiur-team/aiur/issues/9335) | Voice Conversation — Recover the typed decision receipt | #9334 |
| 248 | [V1-75-C](../components/BO-75.md#v1-75-c) | [#9336](https://github.com/aiur-team/aiur/issues/9336) | Voice Conversation — Verify a spoken correction in a conversation host | #9335, #9326, #9329 |
| 249 | [V1-74-A](../components/BO-74.md#v1-74-a) | [#9330](https://github.com/aiur-team/aiur/issues/9330) | ElevenLabs Adapter — Bind one optional speech capability | — |
| 250 | [V1-74-B](../components/BO-74.md#v1-74-b) | [#9331](https://github.com/aiur-team/aiur/issues/9331) | ElevenLabs Adapter — Normalize recognition and playback events | #9330 |
| 251 | [V1-74-C](../components/BO-74.md#v1-74-c) | [#9332](https://github.com/aiur-team/aiur/issues/9332) | ElevenLabs Adapter — Expose a dated account observation | #9330 |
| 252 | [V1-74-D](../components/BO-74.md#v1-74-d) | [#9333](https://github.com/aiur-team/aiur/issues/9333) | ElevenLabs Adapter — Replace a provider during preview | #9331, #9332, #9326, #9329 |
| 253 | [V1-66-A](../components/BO-66.md#v1-66-a) | [#9305](https://github.com/aiur-team/aiur/issues/9305) | Notification Rules — Explain one device decision | — |
| 254 | [V1-66-B](../components/BO-66.md#v1-66-b) | [#9306](https://github.com/aiur-team/aiur/issues/9306) | Notification Rules — Reconcile the alert with its closure | #9305 |
| 255 | [V1-66-C](../components/BO-66.md#v1-66-c) | [#9307](https://github.com/aiur-team/aiur/issues/9307) | Notification Rules — Exercise an isolated notification preview | #9306, #9123 |
| 256 | [V1-68-A](../components/BO-68.md#v1-68-a) | [#9311](https://github.com/aiur-team/aiur/issues/9311) | Device Pairing — Bind an approval to the confirmed peer | — |
| 257 | [V1-68-B](../components/BO-68.md#v1-68-b) | [#9312](https://github.com/aiur-team/aiur/issues/9312) | Device Pairing — Persist enrollment as one change | #9311 |
| 258 | [V1-68-C](../components/BO-68.md#v1-68-c) | [#9313](https://github.com/aiur-team/aiur/issues/9313) | Device Pairing — Invalidate dependent connections | #9311 |
| 259 | [V1-68-D](../components/BO-68.md#v1-68-d) | [#9314](https://github.com/aiur-team/aiur/issues/9314) | Device Pairing — Reconnect through a scoped gateway | #9312, #9313, #9206 |
| 260 | [V1-69-A](../components/BO-69.md#v1-69-a) | [#9315](https://github.com/aiur-team/aiur/issues/9315) | Push Relay — Distinguish admission from provider evidence | — |
| 261 | [V1-69-B](../components/BO-69.md#v1-69-b) | [#9316](https://github.com/aiur-team/aiur/issues/9316) | Push Relay — Read retained evidence without a second writer | #9315 |
| 262 | [V1-69-C](../components/BO-69.md#v1-69-c) | [#9317](https://github.com/aiur-team/aiur/issues/9317) | Push Relay — Reconcile a sender after a lost reply | #9316, #9314, #9307 |
| 263 | [V1-76-A](../components/BO-76.md#v1-76-a) | [#9337](https://github.com/aiur-team/aiur/issues/9337) | Stream Deck — Resolve a key against its displayed target | — |
| 264 | [V1-76-B](../components/BO-76.md#v1-76-b) | [#9338](https://github.com/aiur-team/aiur/issues/9338) | Stream Deck — Invalidate controls across reconnects | #9337 |
| 265 | [V1-76-C](../components/BO-76.md#v1-76-c) | [#9339](https://github.com/aiur-team/aiur/issues/9339) | Stream Deck — Compare the emulator with a physical key | #9338, #9076 |

## Assess broader claims

Analyze existing evidence and challenge recommendations before investing in specialized clients. Do not start the A/B/C/D demo here. It requires separate owner sign-off. A smaller release uses only its declared coverage.

| Rank | Spec | Issue | Outcome | Needs |
| ---: | --- | --- | --- | --- |
| 266 | [V1-05-A](../components/BO-05.md#v1-05-a) | [#9077](https://github.com/aiur-team/aiur/issues/9077) | Experiments — Freeze a paired study | — |
| 267 | [V1-05-B](../components/BO-05.md#v1-05-b) | [#9078](https://github.com/aiur-team/aiur/issues/9078) | Experiments — Import assignment and exposure separately | #9077 |
| 268 | [V1-05-C](../components/BO-05.md#v1-05-c) | [#9079](https://github.com/aiur-team/aiur/issues/9079) | Experiments — Calculate honest completion counts | #9077 |
| 269 | [V1-05-D](../components/BO-05.md#v1-05-d) | [#9080](https://github.com/aiur-team/aiur/issues/9080) | Experiments — Render a local comparison from a worksheet | #9078, #9079 |
| 270 | [V1-61-A](../components/BO-61.md#v1-61-a) | [#9289](https://github.com/aiur-team/aiur/issues/9289) | Experiment Statistics — Expose a reproducible offline sample | — |
| 271 | [V1-61-B](../components/BO-61.md#v1-61-b) | [#9290](https://github.com/aiur-team/aiur/issues/9290) | Experiment Statistics — Reject incompatible comparisons before inference | #9289 |
| 272 | [V1-61-C](../components/BO-61.md#v1-61-c) | [#9291](https://github.com/aiur-team/aiur/issues/9291) | Experiment Statistics — Verify exact output through the experiment reader | #9290 |
| 273 | [V1-62-A](../components/BO-62.md#v1-62-a) | [#9292](https://github.com/aiur-team/aiur/issues/9292) | Configuration Optimizer — Draft a bounded experiment or abstain | — |
| 274 | [V1-62-B](../components/BO-62.md#v1-62-b) | [#9293](https://github.com/aiur-team/aiur/issues/9293) | Configuration Optimizer — Specify a reversible comparison across repositories | #9292 |
| 275 | [V1-62-C](../components/BO-62.md#v1-62-c) | [#9294](https://github.com/aiur-team/aiur/issues/9294) | Configuration Optimizer — Walk through preview, refusal and rollback | #9293, #9080, #9291, #9139 |

## Inspect saved work in the TUI

Find a ticket offline and optionally inspect a verified, read-only session without waking the agent. Last eligible component. Use normal assignment rules without a separate TUI request. Keep the saved view usable with no provider or tmux.

| Rank | Spec | Issue | Outcome | Needs |
| ---: | --- | --- | --- | --- |
| 276 | [V1-52-A](../components/BO-52.md#v1-52-a) | [#9259](https://github.com/aiur-team/aiur/issues/9259) | TUI — Read a saved result by keyboard | — |
| 277 | [V1-52-B](../components/BO-52.md#v1-52-b) | [#9260](https://github.com/aiur-team/aiur/issues/9260) | TUI — Refocus and detach an existing pane | #9259 |
| 278 | [V1-52-C](../components/BO-52.md#v1-52-c) | [#9261](https://github.com/aiur-team/aiur/issues/9261) | TUI — Rehearse an interrupted terminal decision | #9260, #9076 |

## Defer phone and watch

Phone App and Watch App are deferred indefinitely. These six positions preserve the original plan for reference. Skip each app until the user explicitly requests it. A request for one leaves the other deferred.

| Rank | Spec | Issue | Outcome | Needs |
| ---: | --- | --- | --- | --- |
| 279 | [V1-70-A](../components/BO-70.md#v1-70-a) | [#9318](https://github.com/aiur-team/aiur/issues/9318) | Phone App — Specify a status-only phone link | — |
| 280 | [V1-70-B](../components/BO-70.md#v1-70-b) | [#9319](https://github.com/aiur-team/aiur/issues/9319) | Phone App — Verify restoration after suspension | #9318 |
| 281 | [V1-70-C](../components/BO-70.md#v1-70-c) | [#9320](https://github.com/aiur-team/aiur/issues/9320) | Phone App — Assess the browser on a real phone | #9319, #9314 |
| 282 | [V1-71-A](../components/BO-71.md#v1-71-a) | [#9321](https://github.com/aiur-team/aiur/issues/9321) | Watch App — Define the minimum safe glance | — |
| 283 | [V1-71-B](../components/BO-71.md#v1-71-b) | [#9322](https://github.com/aiur-team/aiur/issues/9322) | Watch App — Exercise a stale handoff on paper | #9321 |
| 284 | [V1-71-C](../components/BO-71.md#v1-71-c) | [#9323](https://github.com/aiur-team/aiur/issues/9323) | Watch App — Compare mirrored and direct review | #9322, #9320 |

## Verify full coverage

Collect all consumer results only when claiming coverage of every component. Skip this report for individual components and narrower releases. Leave missing device evidence unverified. A coverage report cannot start work on either deferred app.

| Rank | Spec | Issue | Outcome | Needs |
| ---: | --- | --- | --- | --- |
| 285 | [V1-77-D](../components/BO-77.md#v1-77-d) | [#9343](https://github.com/aiur-team/aiur/issues/9343) | Component Tests — Verify fleet scope and consumer rollback | [Full report](../components/BO-77.md#v1-77-d) |

## Creator outcomes

Planning only. Runner first. Check integration after the listed inputs. Reuse adds no prerequisites. Keep the original 285 positions, holds and permissions.

[Agreement and checks](../integration/CREATOR-REQUESTS.md) for [#10231](https://github.com/aiur-team/aiur/issues/10231). See `node docs/v1.mts order requests`.

| Order | Owner and result | Integrate after | Reuse or exercise |
| --- | --- | --- | --- |
| 1. [#10232](https://github.com/aiur-team/aiur/issues/10232) | BO-08 Link every requested outcome | none | #9088, #9089, #9090, #9091, #9932 |
| 2. [#10233](https://github.com/aiur-team/aiur/issues/10233) | BO-09 Resume on the exact end of a hold | none | #9092, #9093, #9128, #9169 |
| 3. [#10234](https://github.com/aiur-team/aiur/issues/10234) | BO-09 Check delivery and detect regressions | #10232 | #9094, #9276, #9278 |
| 4. [#10235](https://github.com/aiur-team/aiur/issues/10235) | BO-29 Explain priority and surface idle work | #10232, #10233 | #9168, #9169, #9211, #9212 |
| 5. [#10236](https://github.com/aiur-team/aiur/issues/10236) | BO-08 Separate reminders from repeat defects | #10232, #10234, #10235 | #9088, #9090, #9094 |
| 6. [#10237](https://github.com/aiur-team/aiur/issues/10237) | BO-15 Recheck decisions after a grant changes | #10232 | #9116, #9117, #9195, #9196, #9254, #9133 |
| 7. [#10238](https://github.com/aiur-team/aiur/issues/10238) | BO-09 Recover promises after a worker stops | #10232 | #9063, #9071, #9093, #9095, #9346 |
| 8. [#10239](https://github.com/aiur-team/aiur/issues/10239) | BO-18 Detect missing work and missed checks | #10232, #10235, #10234, #10237, #10238 | #9127, #9128, #9129, #9191, #9193, #9346 |
| 9. [#10240](https://github.com/aiur-team/aiur/issues/10240) | BO-35 Group alarms by incident | none | #9191, #9192, #9193, #9195, #9931 |
