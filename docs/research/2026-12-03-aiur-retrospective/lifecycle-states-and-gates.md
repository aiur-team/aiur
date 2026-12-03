# Lifecycle states and gates

**Status:** proposal for review. Section 3 of the [execution handoff](execution-handoff.md).
**Sources:** code on `origin/main` at `0929d28c02` (2026-12-03 04:02Z); GitHub labels and open issues of `aiur-team/aiur` read on 2026-12-03 (about 04:50Z). Paths are relative to the repository root. Line numbers are for that commit.

## Summary

- **Labels.** GitHub has 198 labels. 27 are `agent:*` and 20 are `nuc:*`. The code knows 11 workflow states, 9 "reason modifiers" and 7 "markers" (`src/lib/aiur/github/labels.ex:27-42`, `packages/elixir/backends/lib/aiur/github/label_names.ex:9-24`). Thus the code already separates state from waiting reasons, but GitHub stores all three as peer labels that any writer can combine.
- **Writers.** One function writes state (`TicketTransition.write_state/3`, `src/lib/aiur/orchestrator/ticket_transition.ex:44`), but 44 different writer identities call it. No table says which writer may make which transition.
- **Gates.** Dispatch can decline a ticket for 34 reasons (`src/lib/aiur/orchestrator/dispatch_policy.ex:217-252`). Fleet admission has 7 more host signals. Worker handoff has 11 refusal paths. Landing and completion add 7 more. About 59 blocking conditions in total. Most have no owner, no recheck and no expiry that the operator can see.
- **Open backlog now (647 open issues).** 368 carry only `agent:parked`, 87 only `nuc:parked`, 138 carry no state label (the daemon cannot see them), and 254 carry both `needs-triage` and `agent:parked`. The cause is intake: every new ticket that has no disposition, and every worker follow-up, is filed `needs-triage` + `agent:parked` (`src/lib/aiur/github/ticket_intake.ex:41-47`). Nothing clears those labels automatically.
- **Label residue on closed work.** Closed issues that still carry an active label: `agent:human-review` 110, `agent:body-fix` 132, `agent:paused` 132, `agent:in-progress` 59, `agent:ci-wait` 58, `agent:todo` 57, `agent:rework` 49.
- **Invalid combinations now.** 36 open issues carry more than one lifecycle label. None has two workflow states (the resolver and #6085 fixed that), but many combine a state with a hold that cancels it, for example `agent:body-fix + agent:paused-agent + agent:queued + agent:rework` (#7488) and `agent:todo + agent:parked + agent:queued` (#3485, #3456).
- **Proposal.** 8 states, one label per ticket, exactly one writer table. Waiting reasons, retry details and machine ownership become attributes that the daemon keeps and shows, not labels.

## (a) Canonical inventory as it is today

### `agent:*` labels (27 on GitHub, plus dynamic ones)

"Kind" is the code's own class: **state** (`labels.ex:27`), **reason** (`labels.ex:28-42`, `label_names.ex:25`) or **marker** (`label_names.ex:9-24`). "Open" is the number of open issues with the label.

| Label | Kind | Meaning | Main writers (writer identity, file) | Open |
| --- | --- | --- | --- | --- |
| `agent:todo` | state | Ready for an agent | `:cli_todo`, `:ticket_reopen`, `:redispatch`, `:build_queue`, operator, Executor | 11 |
| `agent:in-progress` | state | An agent holds the ticket | `:dispatcher` (`orchestrator/todo_dispatch_claim.ex`, `rework_dispatch_claim.ex`) | 4 |
| `agent:rework` | state | Existing PR was rejected; agent must change it | `:comment_wake`, `:head_verdict_router`, `:rework_requeue`, `:landing_watch`, `:executor_rework`, `:ci_lifecycle` (gated by `orchestrator/rework_gate.ex`) | 4 |
| `agent:ci-wait` | state | PR open, waiting for CI; no agent work | `:agent_tool` (`agent_runner/ci_wait_transition.ex:7`), `:ci_lifecycle` | 10 |
| `agent:human-review` | state | Waiting for a review verdict; no agent work | `:agent_tool`, `:human_review`, `:merged_ticket_reconciler` (outcome gate) | 3 |
| `agent:merging` | state | Approved PR in the merge queue | `:landing_watch`, merge writers (`orchestrator/merge_state_writer.ex`) | 0 |
| `agent:done` | state | Finished | `:merged_ticket_reconciler`, `:landing_watch`; workers may not write it (`ticket_transition.ex:67`) | 0 |
| `agent:error` | state | Agent failed; needs a person | `:retry_engine`, `:turn_loop`, `:agent_teardown` | 0 |
| `agent:cancelled` | state | Closed without delivery | `:usage_api_cancel`, operator | 0 |
| `agent:canceled` | state | Same as `cancelled` (second spelling) | operator | 0 |
| `agent:budget-exhausted` | state | Spend cap stopped the agent (always terminal, `dispatch_policy/issue_states.ex:38`) | `:spend_cap` | 0 |
| `agent:merge-queued` | reason | PR is queued for merge | `:ci_lifecycle` (`ticket_transition.ex:90-112`) | 0 |
| `agent:ci-red` | reason | Required checks failed | `:ci_lifecycle` (`orchestrator/ci_lifecycle/outcome/apply.ex`) | 0 |
| `agent:body-fix` | reason | PR body needs an evidence fix | `:pr_body_evidence` (`orchestrator/push_routing/pr_body_evidence.ex:110`), on every push (#6120) | 17 |
| `agent:retrying` | reason | Backing off before a retry | runtime reason `:backing_off` | 0 |
| `agent:blocked` | reason | Open `blocked_by` dependency | runtime reason `:blocker_dependency`, `:issue_sync_dependencies` | 0 |
| `agent:handed-off` | reason | Workspace held by another owner | runtime reason `:handed_off`, `:workspace_wait` | 0 |
| `agent:paused-agent` | reason | The agent asked to pause | runtime reason `:agent_pause_request` | 1 |
| `agent:paused-decision` | reason | Waiting for a Command answer | runtime reason `:input_required`, `:waiting_for_human` | 0 |
| `agent:paused-usage-limit` | reason | Model provider limit | runtime reason `:usage_limit_exhausted`, `:provider_limited` | 0 |
| `agent:paused` | marker | Operator pause; dispatch skips it (`dispatch_policy/eligibility.ex:43`) | `:pause_resume`, operator, Executor | 9 |
| `agent:parked` | marker | Operator hold; dispatch skips it (`eligibility.ex:44`) | `:parking` (`orchestrator/parking.ex:9`), ticket intake (`github/ticket_intake.ex:41`) | 390 |
| `agent:queued` | marker | Member of a build queue, not yet ready | `:build_queue` | 14 |
| `agent:watch` | marker | Opt-in PR watch | operator (`config/schema/pr_watch.ex`) | 0 |
| `agent:rate-limit-fallback` | marker | Records an automatic provider fallback | `:rate_limit_fallback` (`orchestrator/rate_limit_fallback.ex`) | 0 |
| `agent:needs-triage` | none | No code writes it; only read as a triage alias (`orchestrator/merged_ticket_reconciler/outcome_gate.ex:208`) | nobody | 0 |
| `agent:review` | none | No code reads or writes it | nobody | 0 |
| `agent:executor:<owner>` | marker (dynamic) | Executor took the ticket; dispatch skips it (`eligibility.ex:45`) | `:executor_ownership` (`aiur take`) | 0 |
| `agent:premise-changed` | marker (dynamic) | A `Premises:` decision changed | `:premise_changes` (`orchestrator/premise_changes.ex`) | 0 |
| `agent:conversation` | marker (dynamic) | Held conversation | `:held_conversation_release` | 0 |

Related labels outside the prefix that act as lifecycle:

| Label | Meaning | Writers | Open |
| --- | --- | --- | --- |
| `needs-triage` | "Needs human triage before any agent picks it up". Read as deliberate parking by the stranded-ticket sweep (`orchestrator/issue_sync/missing_labels.ex:158`) and as "not finished" by the epic outcome gate (`outcome_gate.ex:208`). Written by intake and by the lifetime dispatch latch (`orchestrator/dispatcher/budget_trip.ex:56`) and by non-closing merges (`orchestrator/merge_transition.ex:78`). | intake, `:dispatcher`, merge transition | 359 |
| `human:todo` | Human-only work; treated as deliberate parking | operator | 3 |
| `paused` (no prefix) | "Deprioritized; not in scope but not closed" | operator | 0 |
| `aiur:rework` | Stray; no code reads it | nobody | 0 |
| `design:approved` | Releases the DesignGate (`orchestrator/dispatch_policy/design_gate.ex:16-21`) | operator | n/a |
| `creator-facing`, `epic` | Make the merge outcome gate hold the ticket open (`outcome_gate.ex:136-152`) | planner, operator | n/a |

State writes carry 44 writer identities (`writer: :x` in `src/lib`). 32 of them have only one or two call sites. The largest are turn_loop 9, dispatcher 7, comment_wake 6, ci_lifecycle 6, remote_control_mode 4, merged_ticket_reconciler 4 and landing_watch 4. This shows how spread the transitions are.

### Machine family: `nuc:*` (20 labels)

The second machine uses the same states under its own prefix (`tracker.github.label_prefix`). The labels are: `nuc:todo`, `in-progress`, `rework`, `ci-wait`, `human-review`, `review`, `merging`, `merge-queued`, `ci-red`, `body-fix`, `retrying`, `blocked`, `done`, `error`, `paused`, `paused-agent`, `parked`, `queued`, `watch`, `needs-triage`. A ticket that has an active label of the other prefix is skipped as `{:foreign_owner, label}` (`dispatch_policy/eligibility.ex:40`, `dispatch_policy/issue_states.ex:83-128`). Open now: `nuc:parked` 90, three others 1 each. The prefix is therefore a machine-ownership lock, stored as a full copy of the lifecycle.

### Gates, holds and blocking conditions

#### Dispatch eligibility, per ticket (in evaluation order)

| # | Decline reason | What it checks | Where |
| --- | --- | --- | --- |
| 1 | `contradictory_state_labels` | Two or more state labels: resolved by precedence, then re-checked | `dispatch_policy/eligibility.ex:19-28`, `issue_states.ex:155-235` |
| 2 | `invalid_issue` | Missing id, title or state (includes every unlabelled issue) | `eligibility.ex:32`, `:59-63` |
| 3 | `epic` | Epics never dispatch | `eligibility.ex:33` |
| 4 | `foreign_owner` | Active label of another prefix (other machine) | `eligibility.ex:40` |
| 5 | `not_routable` | Issue not assigned to a worker | `eligibility.ex:41` |
| 6 | `waiting_state` | State is `ci-wait`, `human-review` or `error` | `eligibility.ex:51` |
| 7 | `unauthorized` / `authorization_deferred` | Trusted-actor provenance of the trigger label; deferred when the timeline fetch is budget-held | `eligibility.ex:52-57`, `src/lib/aiur/github/dispatch_authorization.ex` (486 lines) |
| 8 | `paused` | `agent:paused` | `eligibility.ex:43` |
| 9 | `parked` | `agent:parked` | `eligibility.ex:44` |
| 10 | `executor_owned` | `agent:executor:<owner>` | `eligibility.ex:45` |
| 11 | `design_required` | UI ticket in `todo` without `design:approved` and a `Design:` line | `eligibility.ex:46`, `dispatch_policy/design_gate.ex:16-21` |
| 12 | `spend_cap_exhausted` / `spend_cap_unavailable` | Per-ticket spend cap; fails closed when the store is unreadable | `eligibility.ex:47`, `dispatch_policy/spend_cap.ex` |
| 13 | `terminal_state` / `no_agent_work_state` / `inactive_state` | State not in `tracker.active_states`, or in `merging`/`ci-wait`/`human-review` | `issue_states.ex:29`, `:260-266` |
| 14 | `build_queue_hold` | Build-queue row is held (`agent:queued` set) | `dispatch_policy.ex:385` |
| 15 | `blocked_on_decision` | Open blocking Command; **fails closed** when the decision store is unreadable | `dispatch_policy.ex:397`, `eligibility.ex:236-242` |
| 16 | `dependency` | Open `blocked_by` issue, or a worker-declared blocker | `dispatch_policy.ex:398`, `eligibility.ex:142-155`, `orchestrator/dependency_gate.ex` |
| 17 | `already_running` | Ticket has a running entry | `dispatch_policy.ex:399` |
| 18 | `retry_backoff` / `dispatch_pending` | A tracker task for this ticket is in flight | `dispatch_policy.ex:400`, `:408-415` |
| 19 | `auto_resume_pending` | Auto-resume scheduled | `dispatch_policy.ex:401` |
| 20 | `workspace_bootstrap_failure` | Last bootstrap failed in this state | `dispatch_policy.ex:402`, `:419-428` |
| 21 | `claimed_without_runtime` / `model_fallback_waiting` / `workspace_ownership_waiting` | Claimed but not running | `dispatch_policy.ex:403`, `:440-450` |
| 22 | `queue_set_order` | An earlier queue set must start first | `dispatch_policy.ex:433`, `orchestrator/queue_set_slots.ex` |
| 23 | `optimistic_share` | Cap on tickets started before their blockers merge | `dispatch_policy.ex:434`, `orchestrator/optimistic_slots.ex` |
| 24 | `state_capacity` | Per-state cap (`agent.max_concurrent_agents_by_state`) | `dispatch_policy.ex:435`, `eligibility.ex:70-93` |
| 25 | `worker_capacity` / `fleet_capacity` / `machine_capacity` | Slots; paused entries with a reservation count as used | `dispatch_policy.ex:436`, `orchestrator/slots.ex:330-334`, `:411-423` |

#### Fleet admission (all tickets at once)

Evaluated in `src/lib/aiur/orchestrator/dispatch_policy/gates.ex:236-293`, first hold wins: memory floor, disk stop (`src/lib/aiur/disk_watchdog.ex`), file descriptors, GitHub quota (core or GraphQL under 10%), CPU pressure (run queue or load, corroborated by CPU headroom), provider (every backend usage-limited or no authorized route), plus the pre-warm gate (`gates.ex:82-85`) and the global pause (`orchestrator/pause_guard.ex:8`, `orchestrator/global_pause_store.ex`; survives restart).

#### Running worker and handoff guards (`src/lib/aiur/agent_runner/`, `orchestrator/`)

| Guard | What it refuses | Where |
| --- | --- | --- |
| Worker cannot write `done` | `done` from `:agent_tool`/`:turn_loop` | `orchestrator/ticket_transition.ex:67` |
| Pending-input fence | Handoff to `ci-wait`/`human-review` while queued input is not delivered (#8591) | `ticket_transition.ex:70-86`, `orchestrator/lifecycle_fence.ex:189`, expiry 120 s in `lifecycle_fence_expiry.ex:9` |
| No-op rework | Handoff from `rework` with an unchanged head and red checks | `agent_runner/rework_handoff_guard.ex:14-20`, `:62-66`, `orchestrator/rework_gate.ex` |
| Evidence | Stale or missing `pre-pr` evidence; PR body that fails `mix pr_body.check` | `rework_handoff_guard.ex:74-117` |
| Conflict | PR is `CONFLICTING` | `rework_handoff_guard.ex:190-200` |
| Findings | Latest review findings not addressed or unreadable | `rework_handoff_guard.ex:210-350` |
| Agent review | Agent-review handoff check | `rework_handoff_guard.ex:53` (`AgentReviewHandoff.check`) |
| Creator outcome | `creator-facing`/`engineering-only` ticket without a recorded outcome | `agent_runner/ci_wait_transition.ex:19-36` |
| PR presence | `ci-wait` with no open PR (#8102); draft PR to `human-review`; unreadable PR | `ci_wait_transition.ex:55-127` |
| Dependency hold (running) | Next turn while a `blocked_by` issue is open (fails open on read errors) | `agent_runner/dependency_hold.ex:29-43` |
| Skill gate | Mandatory skill missing, under `agent.skills.strict` | `agent_runner/skill_gate.ex:26-45` |
| Repeated-command, local-gate wait, no-op wait | Stop or steer loops in a turn | `agent_runner/repeated_command_guard.ex`, `local_gate_wait_guard.ex`, `noop_wait.ex:16` (120 s) |
| Lifetime dispatch latch | After `agent.max_dispatches_per_ticket` (default 0 = off), writes `needs-triage` | `orchestrator/dispatcher/budget_trip.ex:22-56` |

#### Landing and completion

| Gate | What it does | Where |
| --- | --- | --- |
| Queue admission | Re-validates the approved head and refuses AI commit attribution before enqueue | `src/lib/aiur/landing_watch/queue_admission.ex:7` |
| Policy landing | Review-policy merge gate | `landing_watch/policy_landing.ex:10-18` |
| Held approval | Attention when an approved PR is not armed for merge | `landing_watch/held_approval.ex` |
| Stuck approval | Alert after 30 min approved but blocked | `landing_watch/stuck_approval.ex:7` |
| Merge-queue watchdog | Recovery after 20 min without progress | `landing_watch/merge_queue_watchdog.ex:14` |
| Merge outcome gate | After merge, holds the ticket at `human-review` when it is `creator-facing`, an `epic` with unfinished children, or has an open post-deploy checklist row; **fails closed** (holds) on any read error | `orchestrator/merged_ticket_reconciler/outcome_gate.ex:120-152` |
| Non-closing merge | A merge without a closing keyword writes `needs-triage` | `orchestrator/merge_transition.ex:78-80`, `orchestrator/comment_wake/merged_pr.ex:30` |

**Count.** 25 per-ticket checks that produce 34 decline reasons, 9 fleet admission signals, 13 handoff and running guards, 7 landing and completion gates. About 59 blocking conditions in total, before the build-queue triggers and the CI-lifecycle routing.

## (b) Proposed minimal lifecycle

One GitHub label per ticket, from 8 values. The state answers one question: **who acts next, and does the ticket hold a worker slot?**

| State | Next actor | Holds a slot | Leaves by |
| --- | --- | --- | --- |
| `backlog` | Planner or operator | no | Planner sets `ready`, or `cancelled` |
| `ready` | Dispatcher | no | Dispatch → `working` (only when no blocking waiting reason) |
| `working` | Agent | **yes** | Agent hands off → `checking` or `review`; failure → `ready` + retry attributes |
| `checking` | CI | no | Green → `review` (or `merging` when the review policy allows); red → `ready` + reason `ci_red` |
| `review` | Reviewer (agent or human, by review policy) | no | Approve → `merging`; changes requested → `ready` + reason `changes_requested` |
| `merging` | Merge queue | no | Merge evidence → `done`; dequeue → `ready` + reason |
| `done` | nobody | no | Reopen → `ready` |
| `cancelled` | nobody | no | Reopen → `backlog` |

**Why 8.** Gas City uses 3 bead statuses (`open`, `in_progress`, `closed`) and puts every gate in typed dependencies ([gascity.md](../2026-12-03-yegge-factory/gascity.md)). Beads uses 7 statuses, including `deferred` with `defer_until` ([beads.md](../2026-12-03-yegge-factory/beads.md)). Aiur needs more than 3 because most of its time goes into PR phases that different actors own (CI, reviewer, merge queue). Creation-to-merge time must split by those owners, so each one gets a state. Aiur needs no more than 8, because every other current label describes *why* a ticket waits or *who* owns it, not *who acts next*. `rework` is `ready` with a review round above zero. `error` is `ready` with a retry attribute that needs a person. `parked`, `queued` and `needs-triage` are all `backlog`.

**Attributes (not labels).** The daemon keeps these in its ticket ledger (`src/lib/aiur/ticket_ledger/`), derives them again from GitHub after a restart where it can, and shows them in `aiur status`, the dashboard and one status comment. GitHub stays the authority for the state.

| Attribute | Fields | Replaces |
| --- | --- | --- |
| `waiting_reason` (zero or more) | `kind`, `owner` (agent, operator, reviewer, dispatcher, CI, host), `since`, `recheck` (event or interval), `release` (condition) or `expires_at` | 9 reason labels, `paused`, `parked`, `executor:<owner>`, DesignGate, decision holds |
| `retry` | `attempts`, `lifetime_dispatches`, `last_error`, `next_at`, `needs_person` (bool) | `error`, `retrying`, `budget-exhausted`, the lifetime latch |
| `owner_lease` | `machine`, `worker`, `granted_at`, `expires_at`, heartbeat | `nuc:*` family, `foreign_owner`, `handed-off` |
| `review` | `round`, open PR numbers, final PR flag, findings | `rework`, `human-review` vs agent review |
| `options` | `watch`, `premise_changed`, `rate_limit_fallback` | the remaining markers |

Waiting-reason kinds (closed list): `dependency`, `decision`, `design_approval`, `operator_hold`, `spend_cap`, `retry_backoff`, `needs_person`, `ci_red`, `changes_requested`, `pr_body`, `conflict`. Fleet-wide holds (host pressure, provider limit, GitHub quota, global pause, slots) are **not** per-ticket reasons. They are one fleet attribute, shown once.

**Lease, not prefix.** A machine claims a ticket with a lease that expires unless the holder renews it (the Beads model: 5-minute TTL, heartbeat, reclaim of expired claims). The Gateways work (#8529, #8484) is the place for it. One state label set serves every machine.

**Single transition table.** One module lists every legal `{from, to, writer}`. `TicketTransition.admit_state_write/4` (`ticket_transition.ex:67-88`) already refuses two cases; it becomes the only check, driven by the table. A write that the table does not allow fails and emits an alert. The label write replaces the old state label in one call, so a ticket cannot carry two.

## (c) Before-to-after mapping

| Current | New state | Attribute | Notes |
| --- | --- | --- | --- |
| `agent:todo` | `ready` | none | |
| `agent:in-progress` | `working` | `owner_lease` | |
| `agent:rework` | `ready` | `review.round+1`, reason `changes_requested` (owner agent) | Dispatch gives it priority, as today |
| `agent:ci-wait` | `checking` | none | |
| `agent:human-review` | `review` | `review.reviewer` from review policy | |
| `agent:merging` | `merging` | none | |
| `agent:done` | `done` | none | Closed issue |
| `agent:error` | `ready` | `retry.needs_person = true`, reason `needs_person` (owner operator, release: operator resume or a new comment) | |
| `agent:cancelled`, `agent:canceled` | `cancelled` | none | One spelling |
| `agent:budget-exhausted` | `ready` | reason `spend_cap` (owner operator, release: cap raised) | Stays non-dispatchable; no longer a terminal state |
| `agent:merge-queued` | `merging` | none | Delete label |
| `agent:ci-red` | `ready` | reason `ci_red` | Delete label |
| `agent:body-fix` | unchanged | reason `pr_body` (owner agent) | Delete label; CI already checks the body |
| `agent:retrying` | unchanged | `retry.next_at` | Delete label |
| `agent:blocked` | unchanged | reason `dependency` | Delete label; GitHub `blocked_by` stays the source |
| `agent:handed-off` | unchanged | `owner_lease` | Delete label |
| `agent:paused-agent` | unchanged | reason `decision` or `needs_person` | Delete label |
| `agent:paused-decision` | unchanged | reason `decision` (owner: Command recipient; release: answer or timeout) | Delete label |
| `agent:paused-usage-limit` | unchanged | fleet attribute `provider_limit` | Delete label |
| `agent:paused` | unchanged | reason `operator_hold` with `expires_at` | Keep a visible marker only if the operator wants GitHub-side control (operator review) |
| `agent:parked` | `backlog` | reason text optional | |
| `agent:queued` | `backlog` | build-queue membership | Build queue promotes to `ready` |
| `agent:watch` | unchanged | `options.watch` | |
| `agent:rate-limit-fallback` | unchanged | `retry` / provider routing record | Delete label |
| `agent:executor:<owner>` | unchanged | reason `operator_hold` (owner = that Executor, expiry) | |
| `agent:premise-changed` | unchanged | `options.premise_changed` | |
| `agent:conversation` | unchanged | reason `operator_hold` | |
| `agent:review`, `aiur:rework`, `paused` (unprefixed) | deleted | none | No readers |
| `agent:needs-triage`, `nuc:needs-triage`, `needs-triage` | `backlog` | none | One meaning: not yet accepted for agents |
| `human:todo` | `backlog` | reason `needs_person` | |
| every `nuc:<x>` | same as `agent:<x>` | `owner_lease.machine = nuc` | Delete all 20 after the lease exists |
| no state label (138 open) | `backlog` | none | Counted and shown, never invisible |
| `creator-facing` outcome hold after merge | `done` | follow-up ticket or Command for the outcome | See (e) |
| post-deploy checklist hold after merge | `done` | checklist row stays on the deploy record | See (e) |

## (d) Gate audit

Verdicts: **keep**, **merge** (into another gate), **visibility** (show it, do not block), **delete**.

| Gate | Verdict | Blocks | Why | Owner | Recheck | Release or expiry |
| --- | --- | --- | --- | --- | --- | --- |
| Contradictory-label resolver (1) | delete | n/a | Exclusive state labels make it impossible | n/a | n/a | n/a |
| Invalid / unlabelled (2) | merge into `backlog` | Dispatch | An issue with no state is `backlog`, counted | Planner | Each poll | Planner sets `ready` |
| Epic (3) | keep | Dispatch | Epics hold no code work | Planner | n/a | Never dispatches |
| Foreign owner (4) | merge into `owner_lease` | Dispatch on other machines | Two machines must not work one ticket | Lease holder | Heartbeat | Lease expiry |
| Not routable (5) | merge into `backlog` | Dispatch | Same meaning | Planner | Poll | Assignment |
| Waiting state (6), no-agent-work (13) | keep (structural) | Dispatch | Only `ready` dispatches | State owner | n/a | State change |
| Authorization (7) | keep | Dispatch | Trust boundary: only trusted actors start agents | Daemon | Per trigger label event | Trusted actor applies the label; deferred check retries on next poll, not only on budget recovery |
| Paused (8), Executor take (10), conversation | merge into `operator_hold` | Dispatch | Operator control, explicit user requirement | Operator or named Executor | Expiry timer | `expires_at` (default proposed: 24 h, renewable) |
| Parked (9), queued, needs-triage | merge into `backlog` | Dispatch | One "not accepted yet" state | Planner | Daily backlog report | Planner or build queue promotes |
| DesignGate (11) | keep, add visibility | Dispatch of UI `todo` | Explicit operator rule (#8325) | Operator | Label event | `design:approved`; emits a Command when it holds (#8426 row) |
| Spend cap (12) | keep | Dispatch | Cost safety | Operator | Cap change event | Cap raised; `spend_cap_unavailable` fails open with alert after 15 min |
| Build-queue hold (14) | merge into `backlog` | Dispatch | Queue membership is planning, not runtime | Build queue | Trigger events | Promotion to `ready` |
| Blocking decision (15) | keep, change failure mode | Dispatch | Agent needs an answer | Command recipient | Answer event | Answer, or Command timeout (agent proceeds on its recommendation, #8426); store unreadable → hold at most 10 min, then alert and proceed |
| Dependency (16), running dependency hold | keep | Dispatch and next turn | Stacked work must not start on unmerged code | Blocker ticket | Blocker close or merge event | Blocker `done`; one check used by every dispatch path (#8606) |
| Already running, in-flight, auto-resume, bootstrap, claimed (17-21) | visibility | Duplicate dispatch | Internal bookkeeping, not gates | Dispatcher | Each cycle | Automatic |
| Queue-set order (22) | keep | Later sets | Operator ordering | Planner | Set progress | Earlier set started |
| Optimistic share (23) | merge into slots | Dispatch | A capacity rule | Dispatcher | Each cycle | Slot frees |
| State capacity (24) | delete | Dispatch | No configured per-state caps are needed with 8 states; one global cap is enough | n/a | n/a | n/a |
| Worker / fleet / machine capacity (25) | keep | Dispatch | Real capacity | Dispatcher | Each cycle | Slot frees; paused entries **do not** reserve slots after 30 min (`orchestrator/paused_reservation_attention.ex:9` already alerts at 30 min) |
| Host admission (memory, disk, fds, CPU) | keep | All dispatch | Host safety (host froze 08-16, load 132 on 10-10) | Host | Each cycle | Signal clears; shown as one fleet reason |
| GitHub quota | keep | All dispatch | API budget | Daemon | Quota reset time | Reset |
| Provider limit | keep | All dispatch | No model available | Daemon | Probe timer | Reset or fallback |
| Pre-warm | visibility | First dispatch after boot | Short, self-clearing | Daemon | Boot | Ready |
| Global pause | keep, add visibility | All dispatch | Operator control | Operator | n/a | Operator resume; dashboard shows "paused since" always (it survives restart) |
| Worker cannot write `done` | keep | Worker | Completion comes from merge evidence | Daemon | n/a | n/a |
| Pending-input fence | keep | Handoff | Input must reach the agent | Daemon | 120 s expiry | Delivery or expiry |
| No-op rework | keep | Handoff | Stops loops | Agent | Next push | New head |
| Evidence (pre-pr freshness) | merge into one handoff check | Handoff | Saves a CI round | Agent | Handoff | Fresh evidence |
| PR body lint at handoff | visibility | Handoff | CI checks the same body; the handoff refusal and `agent:body-fix` label add rounds (#6120, #8586) | Agent | CI | CI result |
| Conflict | merge into one handoff check | Handoff | Conflicting PR cannot merge | Agent | Handoff | Rebase |
| Findings / agent review | merge into one handoff check | Handoff | Review must be answered | Agent | Handoff | Findings answered |
| Creator outcome at handoff | keep for `creator-facing` only | Handoff to review | Explicit operator rule (#8129) | Operator | Command answer | Outcome recorded |
| PR presence / draft | merge into one handoff check | Handoff | `checking` needs a PR | Agent | Handoff | PR opened |
| Skill gate (strict) | visibility | Dispatch under `strict` | Alert is enough; strict mode is off by default | Operator | n/a | n/a |
| Repeated-command, local-gate wait, no-op wait | keep | Turn loops | Cut wasted turns | Daemon | Per turn | Automatic |
| Lifetime dispatch latch | merge into `retry.needs_person` | Dispatch | Stops thrash | Operator | n/a | Operator resume |
| Queue admission (head, attribution) | keep | Enqueue | Merge safety; attribution is an operator rule | Daemon | Per head | New head |
| Policy landing | keep | Merge | Review policy (#8302) | Reviewer | Review event | Verdict |
| Held / stuck approval, merge-queue watchdog | visibility (already alerts) | nothing | Recovery alerts | Daemon | 20-30 min | Automatic |
| Merge outcome gate (creator-facing, epic, post-deploy) | **downgrade**: epics keep it; others → visibility | Completion | Holds finished work active and fails closed | Operator | Command | See (e) |
| Non-closing merge → `needs-triage` | delete | Completion | A merged PR with `Refs` should leave the ticket `ready` for its next PR, not hidden in triage (#6116) | Agent | n/a | n/a |

Result: about 59 conditions become about 22 kept gates plus visibility rows. Each kept gate has an owner, a recheck and a release.

## (e) Completion rule

1. **A ticket is `done` when its final PR has merged into the base branch and the ticket's acceptance is met.** The merge evidence is the merge commit on the target branch, as in Gas City, where a PR bead stays blocked until the merge commit is verified ([gascity.md](../2026-12-03-yegge-factory/gascity.md)).
2. **The final PR is the PR that closes the ticket** (closing keyword, or the ticket's last listed PR). A review-round or partial PR with `Refs #N` does not finish the ticket. After it merges the ticket goes to `ready` with `review.round` unchanged, so the next PR can start. It does not go to `needs-triage`.
3. **Acceptance** is the ticket body's acceptance list plus, for `creator-facing` tickets, a recorded outcome Command. When acceptance needs a step after deploy, the daemon files or updates one follow-up item (a Command or a linked ticket). The merged ticket still becomes `done`. (Open question for the operator, because #8052 asks the opposite.)
4. **Read failures do not hold completion.** If the outcome or checklist store is unreadable, the ticket becomes `done` and the daemon raises an alert. Today the gate holds the ticket (`outcome_gate.ex:149-152`).
5. **Finished work frees its slot at once.** On `done`, `cancelled`, or a merged final PR, the daemon stops the worker, drops the lease, clears retries and auto-resume, and removes every other lifecycle label in the same write. This prevents the 59 to 132 closed issues per label that still carry active labels today, and the dispatch retries on merged tickets (#6090).
6. **Epics** finish when every child is `done` or `cancelled`. This is the one place where a merged PR does not finish the item.
