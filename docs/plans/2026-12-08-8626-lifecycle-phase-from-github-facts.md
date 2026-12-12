# #8626 PR C: take the lifecycle phase from GitHub facts

Status: plan, 2026-12-08. Follows PR A (#8793, per-state capacity removed) and
PR B (#8797, `status:*` label writer behind `tracker.github.status_labels`).

## Decision: the phase stays on GitHub, not in the local ledger

The earlier split plan said PR C would read the phase (ci-wait, human-review,
merging, rework) "from the ticket ledger reason". That does not hold up:

- `Aiur.TicketLedger.Reasons` is a per-machine JSON file (`JsonStore`, mode
  0600). Another daemon in the fleet, the Executor CLI and the Stream Deck on
  another host cannot see it. Making it the dispatch authority would break the
  "PC first, then fleet" rollout and the ticket's "deviate only for GitHub
  authority" rule.
- Beads itself keeps a small status set and *derives* the rest
  (`is_blocked`). The GitHub equivalent of the phase is already derivable from
  pull-request facts the daemon fetches.

So the phase becomes a derived value: the `status:*` label (one per open
issue) plus facts about the linked pull request. The ledger keeps only the
*why* for holds (#8624), as today.

| Old `agent:*` state | Status | Phase derived from |
|---|---|---|
| todo, queued | open / deferred | no open PR |
| in-progress | in_progress | running agent or claim |
| rework | open | open PR exists (draft, CHANGES_REQUESTED, red CI or conflict) |
| ci-wait | in_progress | open ready PR, checks pending on head (the private `ci_handoff_state` in `ReworkGate`) |
| human-review | in_progress | open ready PR, checks green, not approved (`reviewDecision`) |
| merging | in_progress | `mergeQueueEntry` or `autoMergeRequest` present |
| error | blocked | retry exhaustion (a new ledger reason, rebuilt from the `error` label during the alias release) |
| budget-exhausted | deferred | spend-cap ledger |

Executor-requested rework is an open ticket with an open PR: "open + PR" is
rework by definition, so no extra label is needed.

## Scope found (survey, 2026-12-08)

- Readers: `Issue.state` comes from `IssuePayload.extract_state_labels`, with
  conflicts settled by `IssueStates.resolve_state_labels/1`. Roughly 60 branch
  sites across dispatch, reconcile, CI lifecycle, landing watch, comment wake
  and pause/resume.
- Pollers select issues by label: `ci_lifecycle/poll.ex` (ci-wait,
  human-review, merging) and the human-review comment target selector. These
  must switch before the label can go.
- Writers: one funnel, `TicketTransition.write_state` (57 references, 46
  files), plus `aiur_set_ticket_state`, the CLI and `ClosedIssue`.

## Slices

Each slice ships alone and is deployed on PC before the fleet. C2 turned out
to need C3's reader, so it now ships inside C3.

1. **C1: shadow phase (shipped, #8815).** `CiLifecycle.PhaseShadow.derive/1`
   maps a classified CI poll result to a phase. The CI poll compares it with
   the label state and counts mismatches (log plus telemetry). No behavior
   change. Exit: one week of mismatch data on PC with `status_labels` on.

   Census, PC logs 2026-12-08 16:00 to 12-09 11:00 PT: 479 mismatches on 15
   tickets. One ticket gave 369 (`human-review`, derived `rework`). The log
   line had no head, so it could not tell lag that the next poll fixes (red
   CI on a `ci-wait` ticket) from a lasting disagreement.

   So each mismatch now also says `persistent`: the previous poll saw the
   same issue, head, label and derived phase. The exit judges persistent
   mismatches only, and each one is either explained or fixed in `derive/1`.
2. **C2: folded into C3.** The original C2 had the CI and comment pollers
   select issues by `status:*` plus a linked open PR, before any reader used
   the derived phase. It cannot ship alone, for two reasons:
   - The CI poll path writes as well as reads. For each target,
     `GithubCIPoller` runs `BaseRepair.ensure_pull_request_base`, which can
     retarget the PR base. On the poll results, CI recovery
     (`Outcome.Apply`) reruns Actions jobs. Widening the poll set before C3
     would run these writes on tickets whose `agent:*` label still says
     `rework` or `in-progress`. That is a behavior change, not a selection
     change.
   - Selecting by `status:*` needs the labels to exist. While
     `status_labels` is off, no issue carries one.

   Poll selection therefore switches in C3, under the same reader flag as
   the derived phase.
3. **C3: read the derived phase and poll by status.** Behind one reader flag:
   - `Issue.state` for the PR phases comes from the derived phase.
   - The CI and comment pollers select open issues that have
     `status:in_progress`, or `status:open` with an open ticket-branch pull
     request from the open-PR listing.

   `agent:*` labels are still written.
4. **C4: stop writing phases.** `TicketTransition.write_state` writes the
   status label only. `aiur_set_ticket_state` keeps its argument names and
   maps them to statuses.
5. **D: retire repair.** Delete `IssueSync.LabelHeal` contradictory-pair
   repair, `heal_missing_state_label`, the stranded-label restore, the
   `dispatch_authorization/state_labels.ex` pair allowance and
   `resolve_state_labels` precedence. Remove the stale wording in skills.

Prerequisite for C1's exit and everything after: `tracker.github.status_labels`
enabled on PC (asked of the Executor, decision `dec_37cb48e7abfe5c61`).
On 2026-12-12 that decision was still open and no open issue had a
`status:*` label, so C1's week of data had not started. C3, C4 and D wait
for it.
C1's shadow covers only `ci-wait` and `human-review` tickets, the two states
the CI poll fetches today. `rework` and `merging` get no mismatch data until
C3 widens the poll set. C3's own rollout (reader flag on PC first, then the
fleet) is therefore the check for those two phases.

## Metrics

Capture the delivery-speed baseline (creation-to-merge p50/p90, hung tickets)
and the lifecycle label count before C3 deploys; compare 7 days after.
