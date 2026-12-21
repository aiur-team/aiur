# Can the meter detect an extra GitHub request?

**Offline detector check · 16 December 2026 · Node 24.22.3.** The [paired protocol](BUDGET.md#paired-acceptance-protocol) requires zero incremental upstream work from passive viewers. The [fixture](meter.mts) tests whether the comparison can catch a single added request, even when a background actor sends it or the recorded budget stays flat. All observations are synthetic. No dashboard, Aiur runtime or GitHub endpoint ran.

From the repository root, run the following command with Node 24. The script uses Node built-ins and requires no credentials or network access.

```sh
node docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/meter.mts
```

## What changes between trials

**20 December supplement.** Compare traces and enforce a separate absolute ceiling. In this synthetic five-minute example, cap attempts at 30, admissions at 30, jobs at 15, Core units at 15 and GraphQL points at 30. Give both traces one identical excess at a time. All five pairs stay equal and must fail acceptance.

These values describe the fixture only. A real owner must supply the [pool, actor, window and protected allowance](FRESHNESS.md#bound-idle-traffic) independently of measured consumption. A missing control or unknown cost cannot establish compliance.

- Use two instances on machine A and one on B. All draw on the same simulated pool. Each instance issues one Core read and schedules one GraphQL sweep per minute. Five virtual minutes yield 30 transport attempts, 30 admissions and 15 scheduled jobs. The assigned costs of 15 Core units and 30 GraphQL points are arbitrary inputs.
- Compare 0, 1, 3 and 50 viewers. Each viewer contributes five local actions at one-minute intervals, starting with open, then poll, page, detail and reconnect. For each adverse case only the first reconnect injects a change. Even with 50 viewers the detector must catch **one** additional request.
- Record the passive trace through delayed work, including a timer due at second 315. Keep the explicit owner probes separate. At second 316 require one admitted refresh and one successful transport observation for **each** instance and resource. Missing any control in either trial makes the comparison unverified.
- Compare the full collection of observations including duplicate counts, virtual second, instance, actor, pool, resource, operation, stage, value and initiating action. The value records a scheduled deadline, admitted units or response status. A timeout still counts as an attempt. Never subtract a different actor’s savings to excuse a change.

## Observed fixture results

The script exited successfully. Four unmodified traces matched the zero-viewer baseline. For each of the three nonzero populations the following controls gave the same outcomes.

| Injection on one reconnect | Difference from baseline | Verdict |
| --- | --- | --- |
| Direct read or timed-out read | One additional admission and transport attempt | Changed |
| Delayed background sweep on B | One job, one admission and one attempt after the five-minute window | Changed |
| Scheduled job only | One job, no transport attempt | Changed |
| Conditional 304 omitted from the budget ledger | One transport attempt, unchanged admissions and units | Changed |
| Denied request or unused reservation | One extra denial or admission, no transport attempt | Changed |
| Reassign a sweep to a worker, shift one point between instances, or delay one call by a second | Identical aggregate counts and units in each case | Changed |
| Replace a scheduled sweep with one initiated by the view on the same worker | Identical actor, time, units, operations and counts. Only the cause changed | Changed |
| Lose the initiating action for that sweep | Identical visible spend, incomplete attribution | Unverified |
| Lose only B’s GraphQL control response at the observer | Passive trace unchanged, explicit admission still present | Unverified |

The original run contained 30 changed and three unverified trials plus four matches. A separate assertion covers a missing baseline control. Five in-memory edits tested the checker itself. Comparing only totals missed the actor shift. Ignoring controls accepted the missing probe. Dropping 304s, admissions or scheduled jobs respectively missed the conditional attempt, unused reservation or job-only case. Each weakened checker failed its corresponding assertion.

## Who initiated the work?

**21 December supplement.** A [shared counter replay](../../../2026-12-17-reuse-options/probes/ATTRIBUTION.md) exposed a gap between the protocol and this detector. A passive reconnect can send the same worker to do the same work at the same instant as a cancelled timer. The first eight recorded fields are identical. The account pays the same amount, yet the view has triggered a refresh.

The harness assigns the initiating action at the source and carries it through scheduling, admission and transport. On real clients, require independent evidence from the test fixture or isolate the operation. A worker labelling itself as background cannot establish this. Keep quota enforcement at account scope.

The updated run produced **33 changed, 6 unverified and 4 equal** comparisons. The three nonzero viewer counts each exposed the substitution and rejected missing attribution. An unknown cause or viewer in a zero-viewer baseline also invalidated the comparison. Two changes in disposable copies verified the checks.

- Removing the ninth field before comparison accepted the substitution as equal.
- Omitting the cause check classified missing evidence as a change. Diagnosis needs to distinguish an incomplete trace from a confirmed extra effect.

## Limits and next proof

The [V0 page-open test](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur_web/live/zero_fetch_page_open_test.exs#L1-L19) isolates route reads and checks a working transport. [Conditional requests](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/website/docs-app/apis/github-polling.md?plain=1#L307) still reach GitHub even when they incur no primary REST debit. This fixture separates those observations and leaves the simulated background schedule active.

The generator supplies both streams. It cannot find an omitted real transport, a failure shared by both traces, or a substitution identical in every observed field. Exact timestamps are meaningful only under a deterministic clock. Admission units establish no actual spend. The counts above measure detector behavior only. Product performance and savings remain unmeasured.

For the first integrated proof, capture fake upstream receipts independently from the admission and job logs. Include subprocesses and all instances. Run the same cold and warm viewer sequence with scheduled work enabled, drain pending timers and verify the rendered scope, age and degraded state. A missing observer, undrained queue or failed control leaves the result unverified.
