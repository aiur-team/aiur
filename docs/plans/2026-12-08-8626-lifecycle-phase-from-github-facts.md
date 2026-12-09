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

Each slice ships alone and is deployed on PC before the fleet.

1. **C1: shadow phase.** A pure `LifecyclePhase.derive/2` (status plus PR
   facts → phase). The CI poll computes it next to the label state and counts
   mismatches (log plus telemetry). No behavior change. Exit: one week of
   mismatch data on PC with `status_labels` on.
2. **C2: poll by status.** The CI and comment pollers select open issues with
   `status:in_progress` or `status:open` and a linked open PR, not by
   `agent:ci-wait|human-review|merging`.
3. **C3: read the derived phase.** `Issue.state` for the PR phases comes from
   `LifecyclePhase`, behind a reader flag. `agent:*` labels are still written.
4. **C4: stop writing phases.** `TicketTransition.write_state` writes the
   status label only. `aiur_set_ticket_state` keeps its argument names and
   maps them to statuses.
5. **D: retire repair.** Delete `IssueSync.LabelHeal` contradictory-pair
   repair, `heal_missing_state_label`, the stranded-label restore, the
   `dispatch_authorization/state_labels.ex` pair allowance and
   `resolve_state_labels` precedence. Remove the stale wording in skills.

Prerequisite for C1's exit and everything after: `tracker.github.status_labels`
enabled on PC (asked of the Executor, decision `dec_37cb48e7abfe5c61`).

## Metrics

Capture the delivery-speed baseline (creation-to-merge p50/p90, hung tickets)
and the lifecycle label count before C3 deploys; compare 7 days after.
