# Three ticket states for V1

**Current acceptance.** [Cross-machine coordination](integration/COORDINATION.md) adds two visible, simultaneous conditions to these phases. Paused and Blocked preserve independent manual and derived causes. The [control routes](integration/INTERFACES.md#ticket-controls) require shared evidence, scoped authorization and guarded release.

**Proposal for read-only replay.** The [V1 brief](https://github.com/aiur-team/aiur/blob/main/docs/research/product-decisions.md#keep-each-v1-change-small-and-measurable) asks for the smallest useful lifecycle. Preserve the [V0 decision in #8626](https://github.com/aiur-team/aiur/issues/8626#issuecomment-7381055884) on live projects. This proposal revises the [earlier five-state design](../DECISIONS.md#one-ticket-decision) for V1 only. It authorizes no tracker edits, label migration or second lifecycle.

## What can be removed?

The [V0 policy](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/tracker/state_transitions.ex#L4-L67) has 47 rule rows. The [expanded table](../archive/transition-writers.tsv) contains **11 named labels** plus `none` for absence. Count the union of both columns because `needs-triage` appears only as a target. Splitting each writer list gives 549 distinct permissions across 102 source-target pairs and 33 writers. Eight writers may request `todo` → `in-progress`. Actual transition frequency remains unknown.

| V0 labels | Proposed V1 interpretation |
| --- | --- |
| `todo`, `needs-triage` | Open until work starts. Keep missing admission evidence visible. |
| `in-progress`, `rework` | Active once launch is confirmed. Record the repair reason and attempt independently. |
| `ci-wait`, `human-review`, `merging` | Active with separately timed check, review and landing evidence. |
| `error`, `budget-exhausted` | Record attempt failure or spending refusal. Preserve the last confirmed disposition. |
| `done`, `cancelled` | Done with an explicit outcome. Check delivery proof separately. |

These are replay hypotheses. Labels alone cannot reconstruct ownership, launch or delivery. An unmapped native value or missing state requires reconciliation.

[Beads lists seven built-ins](https://github.com/gastownhall/beads/blob/4c21ddec803fe9c9c36e23d4605b0eade98af753/internal/types/types.go#L606-L623), including pinned and hooked. The [earlier selection](https://github.com/aiur-team/aiur/blob/main/docs/research/product-decisions.md#lifecycle-design) kept five. V1 retains `open`, `in_progress` and `closed`. Derive `blocked` from unmet requirements and `deferred` from active holds. Both can coexist before or after launch. Keeping either as the sole status loses which phase to resume.

[Gas City names three states](https://github.com/gastownhall/gascity/blob/7b8fe12c52201372714904511380f9d423a01ca2/internal/beads/beads.go#L130) and [retains raw source status internally](https://github.com/gastownhall/gascity/blob/7b8fe12c52201372714904511380f9d423a01ca2/internal/beads/beads.go#L249-L257). Adopt its [distinction between blocking and other edges](https://github.com/gastownhall/gascity/blob/7b8fe12c52201372714904511380f9d423a01ca2/internal/beads/beads.go#L827-L874). Its dependency predicate accepts closure with an unknown outcome. Aiur must require affirmative delivery proof for promised outputs.

## One owner for the next action

| Wire state | Display | Entry and exit |
| --- | --- | --- |
| `open` | Open | New or explicitly reopened work. Waiting for input, capacity or a claim leaves it Open. A confirmed launch under a valid claim makes it Active. |
| `in_progress` | Active | An accepted attempt has started. Keep Active across retries, handoff, waits and intermediate merges. |
| `closed` | Done | Either live state can close with current final proof or authorized cancellation. Only an authorized reopen starts a new generation at Open. |

1. [BO-07](sources/01-13.json#L8) reads the authoritative tracker by provider, instance, project and immutable ID. GitHub owns its native issue state. Project mappings and confirmed work evidence distinguish Open from Active on a two-state tracker. Preserve native reasons without adding a shadow label.
2. [BO-09](sources/01-13.json#L10) alone runs `decide` on a coherent revision. Return one of `start`, `attach`, `requestReview`, `repair`, `close` or `none` with every applicable reason, scope and evidence revision. A timer, webhook or operator can request reevaluation. Missing required evidence yields `incomplete`, superseded evidence yields `stale`. Refresh before effects.
3. BO-07 alone applies a requested tracker change with `ref`, `expectedRevision`, operation key and patch. Bind the key to ticket generation, action and supporting revision. Check [BO-03 ownership](sources/01-13.json#L4) before shared effects. Unsupported conditional writes stay read-only. On a lost reply reconcile the original receipt and read back the tracker before retrying.
4. On reopen, advance the ticket generation and invalidate prior closure, review and launch authority. Preserve history. Distinguish this generation from a claim generation, which can change during handoff. If a close/reopen gap prevents proving continuity, require a fresh lifecycle read before acting.

## Independent facts and recovery

- **Readiness.** Show each unmet requirement, owner, evidence revision and next check. A stale or partial dependency listing gives unknown readiness. A soft ordering hint never blocks. A required artifact needs a matching verified digest even after a successful close.
- **Partial progress.** [Check related work before starting](integration/HANDOFFS.md). Finish permitted independent steps. When none remain, persist the wait, recheck after registration and resume from current evidence. Blocked and Paused remain independent.
- **Hold.** Keep the hold ID, owner, reason, version and expiry. Use the [24-hour operator default](https://github.com/aiur-team/aiur/blob/main/docs/research/product-decisions.md#operator-hold-expiry). Recheck the current version on release or expiry. Clear only that hold and recompute eligibility. Renewal invalidates an older timer.
- **Answer.** An agent opens a Request via [BO-15](sources/14-26.json#L3). A user or authorized Executor answers with a Command for that revision. A recommendation, timeout or superseded answer cannot release a step. A revise Command requests repair. Only dependent work waits.
- **Attempts and slots.** Query BO-01 for an uncertain launch before starting another. Reattach to existing work. BO-19 charges bounded retries only for confirmed retryable step failures. A [refused handoff](https://github.com/aiur-team/aiur/blob/main/docs/research/product-decisions.md#decisionstore-down-worker-handoffs-stay-fail-closed) consumes no worker attempt. Release compute when execution stops for a wait. Recheck capacity and ownership before resuming.
- **Closure.** Require BO-11 final landing evidence or verified no-change for the current scope, with no outstanding requirements, including required children. Authorized cancellation closes with `delivered=false`. A native close with missing proof stays Done with delivery unverified. [Release the slot on final merge](https://github.com/aiur-team/aiur/blob/main/docs/research/product-decisions.md#final-merges-finish-tickets). Retry cleanup independently.
- **Timing.** Keep intake, confirmed start, waits by reason, review, CI, landing, slot occupancy and verified delivery timestamps. Count elapsed request-to-verification once across parallel checks. Retain unfinished age and cancellation outcomes separately. Track attempts, interventions and retries by identity.

## Counterexamples to replay before adoption

| Sequence | Expected result |
| --- | --- |
| Open has blocker B and hold H. H expires. B is cancelled. | Open remains blocked. B is Done with no delivered artifact. A replacement verified output or authorized scope change is required. |
| Active waits for Request revision 2. An answer for 1 arrives, then approval for 2 twice. H was renewed. | Ignore the stale answer, reuse one Command receipt and keep H. Its old expiry releases nothing. |
| Launch reply disappears. Two timers fire. A delayed receipt confirms attempt A. | Reconcile A, then attach. One launch, zero repair attempts and one occupancy interval. |
| Worker exits after opening PR 8. Old CI passes after a head change. PR 8 lands while sibling 9 is unreadable. | Refresh checks and siblings. Keep Active. Neither another worker nor a closure follows from partial evidence. |
| Both required PRs land. The close response is lost. Cleanup fails. A stale rework event arrives. | Recover one confirmed closure. Release the slot once, retry cleanup only and ignore stale rework. |
| Generation 4 closes, then an authorized reopen creates generation 5. A delayed merge notice for 4 arrives. | Open at generation 5. Zero new closures or launches from the old notice. |

Compare each trace with the five-state baseline using read-only fixtures under the [V1 review rule](LEAN.md), including reversed and duplicate deliveries. Reject the reduction on any false launch, lost hold, premature release, duplicate closure or unexplained difference in next action. Identify the missing observation before proposing another state.
