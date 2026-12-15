# Gates, fences, labels and state

**Summary.** Ticket state lives in GitHub labels. The label set grew to 198 labels in 15 families. The `agent:` lifecycle alone has 27 states, and a parallel `nuc:` family has 20 more for the second machine. Each new failure got a new gate, hold or state. Tickets now strand in states that nothing moves, and the Executor spends much of its time "lifting our own fences".

## Evidence

### Label and state inventory (GH, 2026-12-02)

- 198 labels, 15 prefix families, plus 21 labels with no prefix.
- Families: `model:` 34, `build-lane:` 33, `agent:` 27, `feature:` 23, `nuc:` 20, `lane:` 10, `phase:` 9, `area:` 7, `complexity:` 5, `priority:` 4, others 1 to 2.
- The 27 `agent:` states: todo, queued, in-progress, review, human-review, rework, ci-wait, ci-red, merge-queued, merging, done, error, parked, paused, paused-agent, paused-decision, paused-usage-limit, blocked, watch, handed-off, retrying, body-fix, budget-exhausted, rate-limit-fallback, needs-triage, canceled, cancelled.
- Defects visible in the set: two spellings of cancelled; an unprefixed `paused` beside `agent:paused`; a stray `aiur:rework`.

### Open backlog shape (GH, 2026-12-02)

| State | Open issues |
| --- | --- |
| `agent:parked` | 390 |
| `nuc:parked` | 90 |
| no `agent:` or `nuc:` label (cannot dispatch) | 138 |
| `agent:body-fix` | 22 |
| all active states together | about 30 |

480 of 649 open issues (74%) are parked. 138 (21%) have no state label, so the daemon cannot see them. 510 of the open issues were filed in October.

### Gate and fence growth

- Title counts (GH): gate 326, hold 189, pause 176, label 164, orphan 50, park 49, lease 36, no-op 21, fence 16.
- Commit subjects on main (GIT): gate 137, label 87, hold 80, pause or park 80, lease 72, orphan 21.
- "gate" appears 490 times in 208 meta logs (META).
- Fences the Executor met on one day, 12-02: a phantom `executor_message_pending` state (#8591), body-fix and ledger states, the DesignGate for UI asks, the disk stop, lint, PR-body and ci-gate races, always-human paths, and a merge-queue stall. "Most Executor work today was lifting our own fences or patching around them" (META/20261203T0308Z-aiur-complexity-baseline.md).

### Strands and slot holds

- #2420: label swaps used remove-then-add and stranded tickets at zero labels. The Executor lesson "add before remove" came from it (MEM/label-edits-add-before-remove.md). On 10-28 the Executor itself stranded #2786 and #6622 the same way (MEM/read-labels-before-removing.md).
- #6085: contradictory state labels stranded tickets: 68 dispatch denials on 34 tickets in 13 h.
- #4397: a `stale_review_base` check refused handoff of an approved PR and stranded the worker.
- #5060: stranded-requeue loops with dispatcher backoff.
- 08-23: 7 tickets deadlocked by a label that was never cleared (META/20260823T033000Z-seven-tickets-deadlocked-by-a-label-never-cleared.md).
- Pause labels hold slots: 08-22 (8 held, forced restart), 10-16 (24 paused tickets held all 10 slots; about 1 h at zero), 10-25 (7 of 16), 10-26 (12 of 16) (META; MEM/pause-labels-hold-slots.md).
- 32 `dispatch.unlabelled_supply` alerts in 4 days (ALERTS).

### Fix chains in this area

- #2422, then #2450: `merged_ticket_reconciler` still routed rework on a sticky reviewDecision, on a second path.
- #2815, then #2817: a request-changes review still stranded a human-review ticket.
- #6117: `startup_orphan_claim_released` repeated every 5 min.

### Human and authority gates

- The September research ranked "human and authority gates hold agents for hours to weeks" second of its recurring problem classes (about 110 citations, 08-03 to 09-26). Worst stated costs: 4 workers held about 17 h each (about 68 worker-hours) on one permission question; green PRs waiting 15 to 16 days. It marked the fix as not held (`~/.aiur/research/refactor-2026-09-26/meta/recurring-issues.md`, class 2).
- The same table: rework not re-dispatched after a request-changes review, 10 or more fix attempts from #1427 to #2817 (class 5).
- 10-19/20: the MP-E8 critical path waited 4 h 15 min on one decision that only the operator could record (META/20261020T014236Z-hourly.md).
- 62 modules have Gate in their name, 32 Guard, 28 Pause, 22 Sweep, 22 Recover, 28 Reconcil, 35 Ledger, 12 Hold, 11 Lease, 10 Watchdog, 5 Fence. 276 modules (8.7% of all) match at least one of these terms (`src/lib`).
- `src/test/quarantine.txt` has 39 entries; 13 are past their expiry date. The file has 120 commits.

## Cost

- About 68 worker-hours lost to one permission gate (September); PRs green for 15 to 16 days behind gates.
- 74% of open issues parked; 21% invisible to dispatch.
- Slot holds took up to 12 of 16 slots (75% of capacity) on 10-26, and 100% for about 1 h on 10-16.

## Observations

- The state machine is implicit. It lives in label strings, in gate modules (276 modules carry a gate, guard, hold, lease or similar name), in Executor scripts and in prose rules. No single table defines the legal states and transitions.
- Labels are not atomic. Two writers (two machines, the daemon and the Executor, a worker and the reconciler) can leave a ticket in a state no rule handles.
- Each "stuck in state X" bug got a repair sweep for state X, not a change that made state X impossible.
