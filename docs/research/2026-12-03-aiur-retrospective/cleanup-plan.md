# Lifecycle and gate cleanup plan

**Status:** proposal for review. Section 3 of the [execution handoff](execution-handoff.md). It uses the inventory and the proposed lifecycle in [lifecycle-states-and-gates.md](lifecycle-states-and-gates.md).
**Sources:** `origin/main` at `0929d28c02`; GitHub `aiur-team/aiur` read on 2026-12-03. No tickets are filed yet.

## Core failure mechanisms

1. **Completion does not follow merge evidence.** After a merge, the outcome gate holds the ticket at `human-review` for `creator-facing` work, open post-deploy checklist rows, or *any read error* (`src/lib/aiur/orchestrator/merged_ticket_reconciler/outcome_gate.ex:136-152`). A merge without a closing keyword writes `needs-triage` (`orchestrator/merge_transition.ex:78`). Labels are not cleared on close: 110 closed issues still carry `agent:human-review`, 132 `agent:body-fix`, 132 `agent:paused`, 59 `agent:in-progress`. In OGM this cost about 5,700 ticket-hours after final merges ([OGM ops](https://github.com/its-everdred/open-game-maker/blob/research/docs/research/2026-12-03-ogm-retrospective/ops.md)).
2. **Ready work is filed as not ready.** Intake gives every ticket without a disposition, and every worker follow-up, `needs-triage` + `agent:parked` (`src/lib/aiur/github/ticket_intake.ex:41-47`). No process clears it. Now 368 open issues are only `agent:parked`, 87 only `nuc:parked`, and 138 have no state label, so dispatch cannot see them. Together that is 593 of the 647 open issues (92%).
3. **Holds have no owner, recheck or expiry.** Dispatch has 34 decline reasons (`orchestrator/dispatch_policy.ex:217-252`). Three fail closed when a store is unreadable (decision store, spend cap, outcome gate). Paused workers keep their slots (`orchestrator/slots.ex:333`); this took 12 of 16 slots on 10-26 ([05](05-gates-labels-and-state.md)). In OGM, core had 69.6 fleet-hours with zero workers while work was ready ([OGM ops](https://github.com/its-everdred/open-game-maker/blob/research/docs/research/2026-12-03-ogm-retrospective/ops.md)).
4. **State, reasons and ownership share one label space.** 27 `agent:*` + 20 `nuc:*` labels, 44 writer identities, no transition table. 36 open issues carry more than one lifecycle label. Each strand got a repair sweep instead of a rule that prevents it ([05](05-gates-labels-and-state.md)).

## Measurement first (runs in parallel with ticket 1)

**T0. Add the three primary metrics to the existing delivery pack.**
- *Problem:* the Experiments pack measures `start_to_merge`, `idle_slot_hours` and `binding_gate` (`src/lib/aiur/experiments/packs/delivery_speed.ex`), but not creation-to-merge, hung tickets or no-progress time. Every ticket below needs a before-and-after number.
- *Evidence:* [execution-handoff.md §5](execution-handoff.md); metric ticket #8556 is in `ci-wait` now.
- *Change:* add `creation_to_final_merge` (with the long tail: p50, p90, max), `hung_tickets` (open, not `backlog`/`done`, no lifecycle event for N hours), `no_progress_hours` (split into real inactivity vs. deliberate `backlog` or an owned hold), and `post_merge_open_hours`. Reuse the pack's capture and coverage rules. Take the first baseline on the current build.
- *Removes:* hand-counted metrics in hourly meta reports.
- *Metric:* the metrics exist with a 7-day baseline.
- *Links:* extend #8556; no new system.

## Ordered tickets

### 1. Finish on merge evidence and free the slot at once
- *Problem:* finished work stays active.
- *Evidence:* `outcome_gate.ex:120-152` (holds at `human-review`, fails closed); open #8570 (no-change handoff cannot complete), #6116 (strands in `human-review` after a `Refs` PR merges), #6090 (closed ticket keeps a dispatch retry).
- *Change:* apply the completion rule in [lifecycle-states-and-gates.md §(e)](lifecycle-states-and-gates.md#e-completion-rule). A merged final PR writes `done`. Post-deploy steps and `creator-facing` outcomes become one follow-up Command or linked ticket, not a hold. A read error alerts and completes. A merged `Refs` PR returns the ticket to `todo`, not `needs-triage`. The `done` write stops the worker, drops retries and auto-resume, and removes every other lifecycle label in the same call (extend `orchestrator/merge_state_writer.ex:35`).
- *Removes:* the fail-closed branch of the outcome gate; the non-closing-merge → `needs-triage` path.
- *Metric:* `post_merge_open_hours` toward zero; slot-hours used by tickets with a merged final PR.
- ***Operator review:*** **yes.** It reverses #8052 ("keep a ticket open after merge until the Executor confirms its post-deploy step") and changes when `creator-facing` tickets close.

### 2. Sweep label residue and keep it at zero
- *Problem:* closed issues carry active labels; dashboards, counts and dependency checks read them.
- *Evidence:* closed issues with `agent:human-review` 110, `agent:body-fix` 132, `agent:paused` 132, `agent:in-progress` 59, `agent:ci-wait` 58, `agent:todo` 57, `agent:rework` 49, `agent:queued` 10.
- *Change:* one paced script (GitHub budget aware, see [07](07-github-budget.md)) removes lifecycle labels from closed issues. Add one assertion to the closed-issue path (`orchestrator/issue_sync/closed_issue_cleanup.ex`) so a closed issue keeps only `done` or `cancelled`.
- *Removes:* residue that later sweeps must interpret.
- *Metric:* closed issues with an active label = 0; dispatch declines on closed tickets = 0.
- *Operator review:* no.

### 3. Stop the `agent:body-fix` label and the PR-body handoff refusal
- *Problem:* `body-fix` is written on every mid-work push and sits beside other states; the handoff refuses a body that CI will check anyway.
- *Evidence:* #6120 (15 adds on 9 tickets in 4.5 h); 17 open + 132 closed issues carry it; #8586 (CI gate fails before the body check reports); `agent_runner/rework_handoff_guard.ex:74-117`; `orchestrator/push_routing/pr_body_evidence.ex:110`.
- *Change:* keep the PR-body result as a CI check and a dashboard row. Delete the label write and the handoff refusal for body lint only. Keep the pre-pr freshness check.
- *Removes:* one reason label, one handoff refusal path.
- *Metric:* handoff refusals per merged ticket; review rounds; time in `ci-wait`.
- *Operator review:* no.
- *Links:* close #6120 by this change; coordinate with #8586.

### 4. File ready work as ready; triage the parked backlog once
- *Problem:* ready work cannot dispatch because intake parks it.
- *Evidence:* `github/ticket_intake.ex:41-47`; 368 + 87 parked, 138 unlabelled, 254 with `needs-triage` + `agent:parked`; #6336 (dispatch empty with free slots); OGM 69.6 zero-worker fleet-hours with ready work.
- *Change:* (a) A ticket filed with an acceptance section and a feature or epic link gets `agent:todo`. Worker follow-ups stay parked, but appear in one daily "backlog to accept" list with the filer and age. (b) An open issue without a state label counts as backlog and shows in that list; it is never invisible. (c) One bulk pass over the 593 parked or unlabelled issues: accept, close as obsolete, or keep parked with a reason. Close an acceptance ticket of a finished program only after a check of its acceptance list.
- *Removes:* "parked by default"; the separate meaning of `needs-triage`.
- *Metric:* idle slot-hours while backlog is non-empty; creation-to-first-dispatch time; count of unlabelled open issues = 0.
- ***Operator review:*** **yes.** More work starts without a manual step, and the operator places new feature scope in the build order himself.
- *Links:* #5858 (assign new tickets to a vertical epic), #6336.

### 5. Give every non-dispatch a named reason with an owner and a release
- *Problem:* holds are not explainable or recoverable; some fail closed forever.
- *Evidence:* 34 decline reasons; `eligibility.ex:236-242` (decision store unreadable → hold); `dispatch_policy/spend_cap.ex` (`spend_cap_unavailable`); #6336 (no per-ticket reason); #8363; #2941 (expired Commands leave a ticket blocked).
- *Change:* map the 34 decline reasons to the 11 waiting-reason kinds and one fleet reason ([lifecycle-states-and-gates.md §(b)](lifecycle-states-and-gates.md#b-proposed-minimal-lifecycle)). Show kind, owner, since and release for every `todo` ticket in `aiur status` and the dashboard (`binding_gate` already records the reason). Bound the three fail-closed holds to 10 minutes, then alert and proceed. Bookkeeping declines (17-21 in the inventory) are shown, not counted as gates.
- *Removes:* silent holds; three fail-closed paths.
- *Metric:* share of idle slot-hours with a named reason = 100%; `no_progress_hours` split by owner.
- *Operator review:* no (visibility). The decision-store timeout is a behaviour change; flag it in the PR.
- *Links:* child of #8426 (every state has an automatic exit).

### 6. Holds expire; paused workers release their slots
- *Problem:* pause labels and paused workers hold slots for hours.
- *Evidence:* `orchestrator/slots.ex:333` counts reserved paused entries; `orchestrator/paused_reservation_attention.ex:9` only alerts after 30 min; slot holds of 8/10 (08-22), 10/10 (10-16), 7/16 (10-25), 12/16 (10-26) ([05](05-gates-labels-and-state.md)).
- *Change:* a paused worker's slot is released after 30 minutes (the existing alert point); resume re-queues it with priority (as #5788 does for usage limits). `agent:paused`, `agent:executor:<owner>` and `agent:conversation` get an `expires_at` (proposed default 24 h, renewable) and a reminder before expiry.
- *Removes:* open-ended slot reservations; open-ended holds.
- *Metric:* slot-hours held by paused entries; zero-worker hours with ready work.
- ***Operator review:*** **yes** for the expiry default on operator holds. The slot release alone needs no review.
- *Links:* #8426.

### 7. One dependency check on every dispatch path (in flight)
- *Problem:* rework, resume and retry skip the `blocked_by` gate.
- *Evidence:* #8606 (open-games #1329 cycled to `agent:error`).
- *Change:* none here; #8606 is in `ci-wait` with PR #8610. Track it as part of this initiative.
- *Metric:* `agent:error` from dependency cycling = 0.

### 8. Delete unused and duplicate labels
- *Problem:* labels that no code reads still confuse people and sweeps.
- *Evidence:* `agent:review`, `aiur:rework` and unprefixed `paused` have no reader; `agent:canceled` duplicates `agent:cancelled`; `agent:needs-triage` and `nuc:needs-triage` duplicate `needs-triage` (all 0 open).
- *Change:* delete the five labels; keep one spelling (`cancelled`) in `github/labels.ex:27` and `dispatch_policy/issue_states.ex:39`, with a read alias for old closed issues.
- *Removes:* 6 labels.
- *Metric:* lifecycle label count (supporting).
- *Operator review:* no.

### 9. One table of legal transitions
- *Problem:* 44 writers can produce any combination; each strand got its own repair.
- *Evidence:* closed fix chains #2420, #6085, #2422 → #2450, #4397, #5060; open #6108, #7554, #6117; contradictory-label resolver `issue_states.ex:155-235`.
- *Change:* add one module listing every legal `{from, to, writer}`. `TicketTransition.admit_state_write/4` (`orchestrator/ticket_transition.ex:67-88`) checks it; a refused write alerts. The state write replaces the old state label in the same call. After two weeks with zero refused or contradictory writes, delete the contradictory-label resolver and its heal in `IssueSync`.
- *Removes:* the resolver, the heal sweep, ad hoc writer checks.
- *Metric:* open issues with more than one lifecycle label = 0 (36 now); strand alerts.
- *Operator review:* no.

### 10. Move reason labels into the ticket ledger
- *Problem:* 9 reason labels cost API writes and create invalid combinations.
- *Evidence:* `github/labels.ex:28-42`; reason writes in `ticket_transition.ex:90-140`; GitHub budget holds ([07](07-github-budget.md)).
- *Change:* after ticket 5 shows the reasons, stop writing `merge-queued`, `ci-red`, `retrying`, `blocked`, `handed-off`, `paused-agent`, `paused-decision`, `paused-usage-limit` and `rate-limit-fallback` to GitHub. Keep them in `src/lib/aiur/ticket_ledger/` and rebuild them after a restart from events and GitHub facts.
- *Removes:* 9 labels and their writers.
- *Metric:* label writes per hour; GitHub REST calls per merged ticket.
- *Operator review:* no, if the dashboard and Stream Deck show the same reasons (verify the Stream Deck reads, `src/lib/aiur_web/streamdeck/`).

### 11. Machine ownership as a lease; retire `nuc:*`
- *Problem:* a full second lifecycle exists only to say which machine owns a ticket.
- *Evidence:* 20 `nuc:*` labels; `foreign_owner` decline (`dispatch_policy/eligibility.ex:40`); 90 `nuc:parked`; crossed relabels and duplicate work ([09](09-multi-machine.md)); #8426 row on orphaned prefixes.
- *Change:* an expiring lease (machine, worker, expiry, heartbeat; the Beads claim model in [beads.md](../2026-12-03-yegge-factory/beads.md)) under the Gateways work. Then migrate the 91 `nuc:*` issues and delete the family.
- *Removes:* 20 labels, the foreign-owner check, prefix-specific sweeps.
- *Metric:* duplicate-work incidents; `foreign_owner` declines; orphaned-prefix tickets.
- ***Operator review:*** **yes.** It changes how the second machine takes work.
- *Links:* #8529, #8484 (Gateways).

### 12. Collapse to the 8 states
- *Problem:* `rework`, `error`, `budget-exhausted`, `parked` and `queued` are states or markers that mean "ready or backlog, with a reason".
- *Evidence:* [lifecycle-states-and-gates.md §(c)](lifecycle-states-and-gates.md#c-before-to-after-mapping).
- *Change:* after tickets 5, 9 and 10, migrate labels to `backlog`, `ready`, `working`, `checking`, `review`, `merging`, `done`, `cancelled` with the mapping table; keep read aliases for one release. Test on the Aiur fleet first; keep OGM on the known release until results support it ([execution-handoff.md §10](execution-handoff.md)).
- *Removes:* 3 states and 3 markers; per-state capacity config.
- *Metric:* creation-to-merge; hung tickets; lifecycle label count (11 + 9 + 7 now → 8).
- ***Operator review:*** **yes.** The CLI, dashboard, Stream Deck and the skills show state names.

## Order and dependencies

| Order | Ticket | Depends on | Main outcome |
| --- | --- | --- | --- |
| 0 | T0 metrics | none | Baseline |
| 1 | Finish on merge evidence | T0 baseline | Finished work leaves at once |
| 2 | Residue sweep | 1 | Clean counts |
| 3 | No `body-fix` label | none | Fewer rounds |
| 4 | Ready by default, triage once | none | Ready work dispatches |
| 5 | Named reasons, bounded fail-closed | none | Waits explainable |
| 6 | Hold expiry, slot release | 5 | Slots used |
| 7 | #8606 (in flight) | none | No dependency cycling |
| 8 | Delete unused labels | none | Smaller set |
| 9 | Transition table | 8 | No invalid combinations |
| 10 | Reasons to ledger | 5, 9 | Fewer writes |
| 11 | Lease, retire `nuc:*` | Gateways #8529 | One lifecycle |
| 12 | 8 states | 9, 10 | Small lifecycle |

## Decisions for the operator

1. Ticket 1: merged final PR closes the ticket; post-deploy and creator outcomes become follow-ups. This reverses #8052.
2. Ticket 4: tickets with acceptance and a feature link start without a manual step.
3. Ticket 6: default expiry for operator holds (proposed 24 h, renewable).
4. Ticket 11: machine lease replaces `nuc:*`.
5. Ticket 12: the 8 state names shown in every surface.
