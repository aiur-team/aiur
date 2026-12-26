# Aiur Replaceable Core

> Copied on 2026-12-15 from Kevin's Claude artifact of the same name (last updated 2026-12-07) so agents without Claude access can read it. Interactive parts are flattened to text. It is a point-in-time document; check the repo for what has changed since.

aiur-team/aiur · Factory core · Architecture

Follow a request from arrival to a verified merge, see which parts of aiur do each step today, and how to replace those parts one at a time while the factory keeps shipping. The first replacement is a stateless Ticket Core that runs in shadow next to the live dispatcher before it takes over any decision.

- **Repo:** aiur-team/aiur @ origin/main f817582962 (2026-12-06)
- **Status:** Proposal for review
- **Updated:** 2026-12-07
- **Related:** P1 epic #8614 · Workflows #8294 · Lease #8625 · States #8626

---

## 01 · Problem

*Most of the time between a request and its merge is spent waiting, not working, and the waiting is decided inside one tangled process that grew a patch for every failure.*

Aiur ships. It merged 3,701 PRs from May to early December, and the median PR merges 3.5 h after it opens. Throughput was never the limit. The problems sit around the agent's work: deciding what is ready, keeping ticket state correct, and finishing work that is already merged.

The clearest single number comes from the small matched Gas City trial: creation-to-merge was about **55 h on either system**, while start-to-merge was **1.5 h on aiur** (4.1 h on Gas City; different hardware, not isolated). If that sample holds, roughly 97% of a ticket's life on aiur is spent before or around the agent run, not in it. That is where a replacement must pay off.

### Stalled work: Ready work did not dispatch

On 2026-12-03, 593 of 647 open issues (92%) were parked or had no state label, so dispatch could not see them. Intake filed every ticket without a disposition as `needs-triage` + `agent:parked` (`github/ticket_intake.ex`). #8619 has since changed intake; the hung-ticket metric (#8615) now tracks the rest.

### Ticket state: Too many states, too many writers

27 `agent:*` plus 20 `nuc:*` labels on 2026-12-03, 44 writer identities, about 59 blocking conditions (34 dispatch decline reasons alone). No owner, recheck or expiry for most holds. Strands got a repair sweep, not a rule that makes them impossible.

### Accumulated patches: A gate for every incident

On origin/main, 203 modules have Gate, Guard, Hold, Sweep, Recover, Reconcil, Fence or Watchdog in their name. `orchestrator/issue_sync/` alone holds `label_heal`, `missing_labels`, `stranded_tickets` and `terminal_verification`: repairs for states that should not exist.

### One process knot: Every decision waits on one GenServer

`src/lib/aiur/orchestrator/` is 62,444 lines in 314 files around one GenServer whose state struct has about 100 fields. 168 `orchestrator.unresponsive` alerts in about 4 days (to 12-03). Each restart costs 20 to 26 min of zero dispatch while the daemon re-polls GitHub cold.

If nothing changes, each new failure adds another gate, the knot grows, and the time before an agent starts stays the dominant cost. The P1 epic (#8614) has already removed much of the label debris: 10 of its 12 numbered children are closed. What it cannot do alone is take decisions out of the orchestrator.

| Severity | Symptom | Cost | Evidence |
|---|---|---|---|
| Risk | Waiting dominates the ticket's life | About 55 h creation-to-merge vs 1.5 h start-to-merge (trial sample) | Gas City matched comparison; delivery-speed pack now measures `creation_to_final_merge` (#8615) |
| Risk | Slots held by paused or stuck work | Up to 12 of 16 slots (10-26); 0 working for about 1 h with 163 waiting (10-16) | Retrospective 03 and 05; fixed in part by #8621 |
| Risk | Orchestrator stops answering | 168 unresponsive episodes in 4 days; dispatch stalls with it | Retrospective 03; latest mitigation #8061 |
| Warn | Restart is expensive | 20 to 26 min without dispatch per restart; about 5 to 6.5 h/week at the late-October rate | Retrospective 03 (cold poll of about 130 tickets) |
| Warn | Finished work stays active | About 5,700 ticket-hours after final merge in OGM; closed issues with active labels (110 `human-review`) | Cleanup plan item 1; fixed by #8616 and #8617 |
| Warn | Policy spread over four stores | About 406 config keys, 105 env vars, 4.5 MB skills, 198 labels | Retrospective 06; two live-config crashes on 10-10 |
| OK | Agent work itself | Fast: median 3.5 h PR open-to-merge; 1.5 h start-to-merge in the trial | Retrospective 10. Keep this loop. |

---

## 02 · Solution

*Move each decision out of the orchestrator into a small stateless engine that reads a snapshot and returns a decision. Run each engine in shadow, then let it decide for the aiur fleet, then for OGM.*

### Proposal

Aiur keeps GitHub as the only ticket authority and keeps the BEAM for what it does well: supervising agent processes. The decisions that stall work (what is ready, which state a ticket may enter, what a PR needs next) move into pure engines with one contract: *snapshot in, decision out*. Each engine replaces one area at a time, behind a flag, measured on the three P1 metrics.

- **Retain — The ticket-to-PR loop.** One issue, one agent, one branch, one PR. GitHub issues, `blocked_by` and the merge queue. Commands, Workflows, Gateways view, Experiments.
- **Simplify — Orchestrator, runner, config.** Improve Elixir in place: the orchestrator becomes a scheduler shell; one handoff check; typed config per component.
- **Replace or retire — Decisions and repairs.** Ready, transition and landing policy move to Rust engines. Label heals, stranded-ticket sweeps, `nuc:*` and per-state capacity retire.

The pattern already exists in the repo. `Mix.Tasks.Compile.NativePolicies` builds 10 Rust policies (1,563 lines) into the release as stdin/stdout executables, for example `gateway/reconcile_policy.rs`. The Workflows engine is TypeScript (`src/priv/workflow_engine/*.mts`, 1,010 lines) behind an Erlang Port. This proposal grows that pattern into the decision core instead of adding a new one.

- **In scope — Decision boundaries and their order.** The request-to-done flow, a component list with verdicts, the first replacement and its shadow validation, the engine contract, and a measured build order.
- **Out of scope — Engine or store migration.** No Gas City or Beads runtime, no Dolt, no new database, no second ticket authority. The TUI stays as it is. No big-bang cutover; no line-count target.

### A. Why engines over a snapshot, not new services

A stateless engine has no store to corrupt, no network hop and nothing to recover after a crash: rerun it on the same snapshot and it gives the same answer. That makes shadow comparison exact and rollback a flag. A service with its own store would become a second ticket authority, which the GitHub-authoritative model forbids.

### B. Why Rust for decisions and Elixir for processes

The knot is not the BEAM. It is that policy, I/O and process ownership share one GenServer and one 100-field struct. Rust engines force the policy to be pure, with typed inputs, and ship as single binaries (npm-distributable per handoff §9). Process supervision (workers, tmux panes, ports) stays in Elixir, where it already works. Front ends stay or become TypeScript.

### C. Why the first replacement is the ready decision

The time sink is before the agent starts. The ready decision is where that time is spent or saved, it has a clean input (GitHub facts plus leases and reasons) and output (ready set plus a reason per held ticket), and a wrong answer in shadow costs nothing. A wrong write path would cost tickets; a wrong read path in shadow only costs a diff row.

### D. Gas City and Beads: design reference, not a migration

Taken: Beads-style statuses with computed `is_blocked`, one explainable ready query, claim with an expiring lease and heartbeat, verified merge commit as completion, persisted crash-loop quarantine. Not taken: Dolt as the store (CPU and compaction cost, client churn of about 0.15 CPU-s per `bd` call), LLM supervisors, the 60-field issue struct. The OGM trial is on hold, and its matched sample showed no creation-to-merge gain.

### E. Every replacement names its metric before it starts

Primary: creation-to-final-merge (p50, p90, max, open tickets censored), hung tickets, no-progress hours split by owner. All three exist in the delivery-speed pack (`experiments/packs/delivery_speed.ex`, #8615). Each milestone takes a 7-day baseline on the build before it, then records retain, revise or revert. A milestone that cannot name a metric does not start.

---

## 03 · Design

*A request becomes scoped tickets in GitHub, a snapshot feeds the Ticket Core, the scheduler claims and runs the work, Landing merges it, and a merge commit on main finishes it. Click any component tag to open its detail.*

### Request to verified completion

Read the top row left to right, then the middle row right to left. The bottom row is how new context, human gates and evidence enter the flow. Colour and border show status; the **C** tags open the component list below.

*Diagram flattened to text. Status key: (retained) = exists, retained; (simplified) = exists, simplified or extended; (new) = new boundary, replaced first.*

**Row 1 — REQUEST → READY**

| Box | Subtitle | Status | Component |
|---|---|---|---|
| Request (actor) | issue, voice, Executor | actor | — |
| Intake & Planner | scope, acceptance, edges | simplified | C1 |
| GitHub | authority: issues, labels | retained | — |
| Mirror | poll + webhooks → snapshot | simplified | C2 |
| Ticket Core | ready, reasons, transitions | new | C3 (first replacement) |

**Row 2 — READY → DONE** (read right to left)

| Box | Subtitle | Status | Component |
|---|---|---|---|
| Scheduler + Lease | slots, claim, apply | simplified | C4 |
| Run Supervisor | workspace, agent, handoff | simplified | C5 |
| Landing | CI, review, merge queue | simplified | C6 |
| Verified done | merge commit on main | retained | — |

**Row 3 — CONTEXT, GATES, EVIDENCE**

| Box | Subtitle | Status | Component |
|---|---|---|---|
| Fresh context | comments, findings | simplified | C7 (context intake) |
| Workflows | stages, gates, send-back | retained | C7 |
| Commands | human / supervisor gates | retained | C8 |
| Events + Experiments | metrics, shadow diff | retained | C9 |

**Numbered arrows**

1. Request → Intake & Planner: scoped tickets
2. Intake & Planner → GitHub: file issues + `blocked_by`
3. GitHub → Mirror: webhooks + paced poll
4. Mirror → Ticket Core: snapshot
5. Ticket Core → Scheduler + Lease: ready set + reason per held ticket ("ready + why")
6. Scheduler + Lease → Run Supervisor: claim lease, start worker
7. Run Supervisor → Landing: PR handoff
8. Landing → Verified done: merge commit verified on main
9. Verified done → GitHub: one admitted label write: `done`, slot freed ("admitted write: done")

**Other arrows**

- Fresh context → Workflows → Commands.
- Workflows → Run Supervisor (dashed, asynchronous): "stage work / send back".
- Run Supervisor → Events + Experiments (dashed, asynchronous): "events".

Gateways (C10), Surfaces (C11) and Config (C12) read or configure every box and are left out of the drawing. Every write to GitHub state goes through Ticket Core's transition table (arrow 9 is one example), so no box writes labels on its own authority.

### Current structure and the proposed boundary

Today one GenServer owns dispatch, CI lifecycle, issue sync, merged-ticket reconciliation, waiting reasons and pause logic, and many writers change labels. The proposal keeps the process but takes the policy out of it.

*Diagram flattened to text.*

**TODAY · `src/lib/aiur/orchestrator/` · 62,444 lines · 314 files**

- Orchestrator GenServer — `state.ex`: about 100 fields, one mailbox. Inside it (code to simplify or move):
  - dispatch_policy · 34 reasons
  - issue_sync heals · 2,931 l
  - ci_lifecycle · 2,951 l
  - merged_ticket_reconciler
  - waiting_reason · 497 l
  - slots, pause, holds
- \+ landing_watch (10,566 l) outside, calling back into the facade
- The GenServer writes to GitHub labels (kept) through 44 writers.

**PROPOSED · same process, policy moved out**

- Scheduler shell — Elixir: tick, slots, apply (code to simplify).
- It sends a snapshot in and gets a decision out from three engines:
  - Ticket Core — Rust · M1 (new engine)
  - Landing policy — Rust · M2 (new engine)
  - Workflows — TypeScript · exists (kept)
- Ticket Core admits (dashed arrow) a single write to GitHub: 1 label.

Line counts from `git archive origin/main` on 2026-12-07.

### Ticket states the core works with

Ticket Core uses the eight states proposed for #8626, so the label migration and the engine land on one model. The state answers one question: who acts next, and does the ticket hold a slot. Readiness is computed, never stored: a `ready` ticket dispatches only when no blocking reason applies, its `blocked_by` issues are done, and no other machine holds its lease (the Beads `is_blocked` idea, derived from GitHub facts).

| State | Next actor | Holds slot | Leaves by | Replaces today |
|---|---|---|---|---|
| `backlog` | Planner or operator | no | Accepted → `ready`; or `cancelled` | `parked`, `queued`, `needs-triage`, no label |
| `ready` | Dispatcher | no | Claim → `working` | `todo`, `rework`, `error`, `ci-red` (as reasons) |
| `working` | Agent | **yes** | Handoff → `checking` or `review`; failure → `ready` + retry | `in-progress` |
| `checking` | CI | no | Green → `review`/`merging`; red → `ready` + `ci_red` | `ci-wait` |
| `review` | Reviewer by policy | no | Approve → `merging`; changes → `ready` | `human-review` |
| `merging` | Merge queue | no | Merge commit on base → `done` | `merging`, `merge-queued` |
| `done` | nobody | no | Reopen → `ready` | `done` |
| `cancelled` | nobody | no | Reopen → `backlog` | `cancelled`, `canceled` |

Waiting reasons (closed list: `dependency`, `decision`, `design_approval`, `operator_hold`, `spend_cap`, `retry_backoff`, `needs_person`, `ci_red`, `changes_requested`, `pr_body`, `conflict`) carry an owner, since, recheck and release or expiry. Fleet holds (host, provider, GitHub quota, global pause) are one fleet attribute. Source: `lifecycle-states-and-gates.md` §(b).

### Sequence: one ticket, happy path

Dashed arrows are replies. Every state write goes through Ticket Core's admit check before it reaches GitHub.

Participants: Requester (actor), Planner + Workflows, GitHub, Ticket Core, Scheduler + Run, Landing.

| # | From → To | Message |
|---|---|---|
| 1 | Requester → Planner + Workflows | request; workflow type chosen |
| 2 | Planner + Workflows → GitHub | scoped tickets with acceptance, blocked_by |
| 3 | GitHub → Ticket Core | snapshot (Mirror) |
| 4 | Ticket Core → Scheduler + Run | ready set + reason per held ticket |
| 5 | Scheduler + Run → GitHub | claim lease; admit ready → working |
| 6 | Scheduler + Run → Planner + Workflows | stage gate or fresh context (send back if rejected) |
| 7 | Scheduler + Run → Landing | PR handoff; admit working → checking |
| 8 | Landing → GitHub | CI, review policy, arm merge queue |
| 9 | GitHub → Landing (reply, dashed) | merge commit on base branch |
| 10 | Landing → Ticket Core | admit merging → done (merge evidence) |
| 11 | Ticket Core → GitHub (reply, dashed) | one label write: done; slot and lease freed |

### Components

Twelve components, each usable and testable on its own. Open a row for its responsibilities, dependencies, interfaces and internal pieces. Sizes are lines of `.ex` (or `.rs`, `.mts`) on origin/main. Verdicts and target languages are *proposed*.

| Component | Today | Verdict | Language | Metric that shows it helped |
|---|---|---|---|---|
| C1 Intake & Planner | ticket_intake, build_order, build_queue · about 28.7k | Simplify | Elixir in place; TS planning UI | Creation-to-first-dispatch |
| C2 Mirror | github, webhooks · about 42k | Replace later | Rust (M3) | Restart-to-first-dispatch; REST calls per merged ticket |
| C3 Ticket Core | dispatch_policy, waiting_reason, transitions, ticket_ledger · about 2.9k + sweeps | Replace first | Rust (M1) | Idle slot-hours with ready work; hung tickets; no-progress hours with an owner |
| C4 Scheduler & Lease | orchestrator 62.4k; ownership 1.8k | Simplify | Elixir in place | Unresponsive alerts per day; duplicate-work incidents |
| C5 Run Supervisor | agent_runner, workspace, provider adapters · about 52k | Simplify | Elixir in place | Hung `working` tickets; no-change-cap errors |
| C6 Landing | landing_watch, ci_lifecycle, reconciler · about 14.4k | Replace second | Rust (M2) | Start-to-merge; post-merge open hours |
| C7 Workflows | TS engine 1,010 + glue 0.6k | Retain, extend | TypeScript | Creation-to-final-merge for staged work; send-backs per stage |
| C8 Commands | commands, decision_store · about 14.6k | Retain | Elixir + @aiur/commands | Decision wait hours |
| C9 Events & Experiments | events, run_telemetry, experiments · about 32k | Retain | Elixir | It is the judge, not the judged |
| C10 Gateways view | gateway 3.7k + reconcile_policy.rs | Retain | Elixir + Rust | Duplicate claims seen across machines |
| C11 Surfaces | aiur_web 54k, CLI engine, TUI, Stream Deck | Simplify | TypeScript for new UI | Screens that recompute policy = 0 |
| C12 Config | config 10.2k · about 406 keys | Simplify | Elixir in place | Config-caused crashes; key count |

#### C1 Intake & Planner — Simplify · Elixir

- **Responsible for:** Turning a request into scoped tickets: a title, an acceptance list, a feature or epic link, `blocked_by` edges and a workflow type. Filing them as `ready` when they are accepted, `backlog` when they are not. Ordering the backlog (build queue) without blocking runtime dispatch.
- **Depends on:** GitHub (writes issues and edges), C7 Workflows (chooses the stage ladder), C3 (admits the first state write).
- **Interfaces:** `aiur queue …`, the `aiur-build` skill, Build Order packs; proposed: a typed `discovered-from` link for agent-filed follow-ups (Beads idea) so new context points back to its source ticket.
- **Change:** **Keep** research → plan → build order → tickets. **Simplify** the build queue to backlog ordering only; it already stopped holding spare slots (#8678). Ready-by-default intake is done (#8619).
- **Metric:** Creation-to-first-dispatch (p50, p90) and its share of creation-to-final-merge. Unlabelled open issues = 0.

Internal pieces:

| Piece | Path | Size | Verdict |
|---|---|---|---|
| Ticket intake | `src/lib/aiur/github/ticket_intake.ex` | 183 | Keep, ready by default |
| Build Order model and renderer | `src/lib/aiur/build_order/` · `packages/aiur-build-order` | 22,535 · 155 files | Keep; already usable alone |
| Build queue | `src/lib/aiur/build_queue/` | 5,993 · 53 files | Simplify to ordering |

#### C2 Mirror — Replace later · Rust

- **Responsible for:** One read path from GitHub: webhooks plus a paced poll with ETags, inside the GitHub budget. Produces a versioned, persisted snapshot of the facts every engine reads: issues, labels, `blocked_by`, sub-issues, PRs, checks, reviews, merge commits, ownership refs. A cache, never an authority.
- **Depends on:** GitHub App credential and the budget ledger (`website/docs-app/apis/` is the reference); C9 for the event of each new snapshot.
- **Interfaces:** `snapshot(version) → Snapshot` as a JSON file and an event. Every fact carries `observed_at`, and the snapshot carries its age, so a stale read is visible (AGENTS rule: a computed age is rendered).
- **Why a boundary:** **Failure recovery:** a persisted snapshot lets a restarted daemon decide at once from the last known facts, marked stale, instead of re-polling about 130 tickets cold for 20 to 26 min. **Evidence:** engines become replayable: any decision can be reproduced from its snapshot version.
- **Metric:** Restart-to-first-dispatch (baseline 20 to 26 min). REST and GraphQL points per merged ticket from `aiur github-cost`.

Internal pieces:

| Piece | Path | Size | Verdict |
|---|---|---|---|
| GitHub area (poll, cache, labels, budget) | `src/lib/aiur/github/` | 39,495 · 228 files | Read path moves to Mirror; write path stays behind C3 admit |
| Webhooks | `src/lib/aiur/webhooks/` · `native/webhook_replay.rs` | 2,650 | Feed the Mirror |
| Poll snapshots | `src/lib/aiur/github/poll_snapshots.ex` | 274 | Becomes the persisted snapshot writer (M1 freezes its schema) |

#### C3 Ticket Core — Replace first · Rust

- **Responsible for:** The ticket lifecycle as a pure function. (1) The eight states and the table of legal `{from, to, writer}` transitions. (2) The ready set: computed `is_blocked` from `blocked_by`, waiting reasons, leases and capacity facts. (3) An explanation for every held ticket: reason kind, owner, since, recheck, release or expiry. (4) Admit or refuse each proposed state write, and return the exact label change (add one, remove the rest).
- **Does not:** Do I/O, read the clock (`now` is an input), write labels, start workers or store state. The scheduler applies its decisions.
- **Depends on:** The snapshot schema (C2; in M1 the existing poll data, serialized), C4 lease facts, policy values from C12 passed in the input frame.
- **Interfaces:** `ready`, `explain`, `admit` as stdin/stdout JSON frames and an `aiur-ticket` CLI (see API). Built by `Mix.Tasks.Compile.NativePolicies` like the 10 existing Rust policies; publishable to npm later.
- **Why a boundary:** **Failure recovery:** stateless, so a crash is a rerun; on timeout the scheduler keeps the Elixir path and alerts instead of holding. **Evidence:** every decision is reproducible from (snapshot, policy, now), which is what makes shadow diffing exact. **Retirement:** once states cannot be contradictory, the repair sweeps that exist only to heal them can go.
- **Metric:** Idle slot-hours while ready work exists; hung tickets; share of no-progress hours with a named owner = 100%; shadow disagreement rate (M1 gate).

Internal pieces (today → after M1):

| Piece | Path | Size | After M1 |
|---|---|---|---|
| Dispatch eligibility (34 decline reasons) | `orchestrator/dispatch_policy.ex` + `dispatch_policy/` | 496 + 660 | Replaced by `ready`; kept as fallback until R-08 |
| Legal transitions by writer | `tracker/state_transitions.ex` (`@rows`) | 70 | Ported into the table, then deleted |
| State writer and admit check | `orchestrator/ticket_transition.ex` | 271 | Kept as the I/O shell; asks `admit` |
| Waiting reasons and owners | `orchestrator/waiting_reason.ex` + `ticket_ledger/` | 497 + 763 | Reasons computed by the core; ledger keeps display |
| Dependency gate | `orchestrator/dependency_gate.ex` | 108 | Folded into computed `is_blocked` |
| Label repair sweeps (risk) | `issue_sync/label_heal.ex`, `missing_labels.ex`, `stranded_tickets.ex` | about 36 KB | Retired after two weeks with zero refused writes |

#### C4 Scheduler & Lease — Simplify · Elixir

- **Responsible for:** The tick: read the latest snapshot, call engines off its own process with a timeout, apply their decisions, keep slots. Claim a ticket with an expiring lease (machine, worker, expiry, heartbeat) before starting it; renew while it runs; reclaim expired leases.
- **Depends on:** C2 snapshot, C3 decisions, C5 to start runs, GitHub refs for the lease (the existing `Ownership.GitHubRef` claim).
- **Interfaces:** Existing control RPCs (`aiurdev status`, `agents`, `set max-agents`, `pause`/`resume`). Lease: `claim`, `renew`, `release` (#8625, in rework).
- **Why a boundary:** **Failure recovery:** a lease expires on its own, so a dead machine frees its tickets without a sweep, and `nuc:*` (20 labels) and the `foreign_owner` decline retire. A slow engine cannot freeze the tick, because calls run outside the GenServer with a deadline (the #8061 lesson, made structural).
- **Metric:** `system.orchestrator.unresponsive` per day (168 in about 4 days to 12-03); duplicate-work incidents; orphaned claims.

Internal pieces:

| Piece | Path | Size | Verdict |
|---|---|---|---|
| Orchestrator GenServer and state | `orchestrator.ex`, `orchestrator/state.ex` | 493 + 498 | Shrinks to the tick and slot table (M4) |
| Everything under orchestrator/ | `src/lib/aiur/orchestrator/` | 62,444 · 314 files | Policy leaves in M1 and M2; shell remains |
| Slots | `orchestrator/slots.ex` | 465 | Keep; paused entries already release after 30 min (#8621) |
| Ownership claim | `src/lib/aiur/ownership/` | 1,839 | Extend with expiry (#8625) |

#### C5 Run Supervisor — Simplify · Elixir

- **Responsible for:** One worker per claimed ticket: workspace bootstrap and hooks, provider session (Claude, Codex, opencode), the turn loop, message delivery, and one handoff check (PR present, fresh evidence, no conflict, findings answered) that proposes the next state to C3.
- **Depends on:** C4 lease and slot, C7 for the current stage's work and context, C8 for blocking questions, provider CLIs.
- **Interfaces:** Agent tools (`agent_tools/`), `aiurdev message`, TUI chat panes, `logs/agent.ndjson` per workspace.
- **Change:** **Keep** BEAM supervision and provider fallback. **Simplify** the 11 handoff refusal paths into one check (cleanup gate audit). **Add** deterministic supervision from Gas City: one mandatory terminal action per session, crash-loop quarantine persisted across restarts, pane capture before a restart.
- **Metric:** Hung tickets in `working`; no-change-cap errors (#8740, #8743, #8746 were three separate fixes); worker restarts per ticket.

Internal pieces:

| Piece | Path | Size |
|---|---|---|
| Agent runner and handoff guards | `src/lib/aiur/agent_runner/` | 12,780 |
| Workspace | `src/lib/aiur/workspace/` | 9,134 |
| Provider adapters | `claude/`, `codex/`, `opencode/`, `coding_agent/` | 7,926 · 5,464 · 8,983 · 4,134 |
| Agent tools | `src/lib/aiur/agent_tools/` | 3,122 |

#### C6 Landing — Replace second · Rust

- **Responsible for:** From handoff to merge: wait for CI, apply the review policy (agent review, quorum, or human), arm auto-merge, rerun a cancelled run once, update a conflicting branch, turn a conflict into a `ready` + `conflict` reason. Completion is a merge commit verified on the base branch (Gas City rule), not an agent claim.
- **Depends on:** C2 PR, check and review facts; C3 admit; GitHub merge queue (kept; aiur does not run its own queue).
- **Interfaces:** Proposed engine frame `next(pr_facts, policy, now) → action`; the shell performs the action.
- **Why a boundary:** landing_watch has many recover-and-watchdog pairs (`merge_queue_watchdog*`, `approved_recovery`, `agent_review_recovery`, `main_red_rearm`). A single policy over the PR facts makes most of them cases of one function, testable from recorded snapshots.
- **Metric:** Start-to-merge (trial baseline 1.5 h); hours in `checking` and `merging`; post-merge open hours (target 0).

Internal pieces:

| Piece | Path | Size |
|---|---|---|
| Landing watcher | `src/lib/aiur/landing_watch/` | 10,566 · 60 files |
| CI lifecycle | `orchestrator/ci_lifecycle/` | 2,951 |
| Merged-ticket reconciler, outcome gate | `orchestrator/merged_ticket_reconciler/` | 893 |
| Local merge policy (Rust) | `native/local_merge_policy.rs`, `local_merge_queue.rs` | in 1,563 Rust |

#### C7 Workflows — Retain, extend · TypeScript

- **Responsible for:** Running the real structure of the work on one ticket: definitions with stages, lanes, `needs`, gates and `return_to`; instances and their history. Request → mock → prototype → implementation with a review gate between stages and a verify stage at the end. A rejected gate sends the instance back to the named stage with the feedback and earlier rounds kept.
- **Fresh context:** Proposed: `context.append(ticket, stage, source, body)` so an agent, reviewer or operator can add new evidence to the current stage without a new ticket; the next turn of that stage receives it. Agent follow-ups get a `discovered-from` link instead.
- **Depends on:** C8 for gate outcomes (no second approval store), C9 for flow timing, C5 to run stage work.
- **Interfaces:** `aiur workflows list | start <type> <ticket> | show <ticket>` (exists). Engine ops over the Port: `start`, `show`, `timing`, `work`, `expedite_*`.
- **State:** Epic #8294; engine core #8298, fast lane #8299, flow timing #8300 and the verified stage #8052 are closed. Already the new-language pattern: a TS engine behind `Aiur.WorkflowEngine` (176 lines of glue).
- **Metric:** Creation-to-final-merge for workflow tickets; send-backs and rounds per stage; stage wait time by cause.

Internal pieces:

| Piece | Path | Size |
|---|---|---|
| Definition parser (Stage, Gate, authority basis) | `src/priv/workflow_engine/definition.mts` | 4.9 KB |
| Engine, service, store, timing, review policy | `src/priv/workflow_engine/*.mts` | 9 files · 1,010 lines |
| Elixir glue and Command gates | `src/lib/aiur/workflow_engine*` | about 600 |

#### C8 Commands & Decisions — Retain · Elixir + TS package

- **Responsible for:** Every question that needs a person or a supervisor: options, recommendation, attachments, answer, timeout. Workflow gates are Commands of kind `workflow_gate` with approve, request changes, reject.
- **Change:** **Simplify:** `supervisor_allowed` questions time out to the recommendation; `human_required` stays blocking only for the bases the Gate type already names (product, spend, external publication, security). An unreadable store holds at most 10 minutes, then alerts and proceeds (#8620 did this for dispatch).
- **Interfaces:** `GET /api/v1/decisions`, `POST /api/v1/decisions/:id/decide`, `@aiur/commands` package.
- **Metric:** Decision wait hours; tickets held with reason `decision`.

Internal pieces:

| Piece | Path | Size |
|---|---|---|
| Commands | `src/lib/aiur/commands/` (+ `delivery_policy.rs`) | 5,819 |
| Decision store | `src/lib/aiur/decision_store/` | 8,748 |

#### C9 Events & Experiments — Retain · Elixir

- **Responsible for:** The append-only event bus, run telemetry, alerts, and the Experiments packs that pre-register a metric, take a baseline and judge a change. The delivery-speed pack holds `creation_to_final_merge`, `hung_tickets` and `no_progress_hours`.
- **Change:** Add `shadow_disagreement` (M1) and `restart_to_first_dispatch` (M3). Every milestone below is judged here.
- **Interfaces:** `aiur experiments …`, the `aiur-experiment` analyst skill, event subscriptions.

Internal pieces:

| Piece | Path | Size |
|---|---|---|
| Events | `src/lib/aiur/events/` | 14,052 |
| Run telemetry | `src/lib/aiur/run_telemetry/` | 8,405 |
| Experiments and packs | `src/lib/aiur/experiments/` | 9,513 |

#### C10 Gateways view — Retain · shipped #8552

- **Responsible for:** A read-only, repository-qualified fold of every machine's snapshot with ownership from observed GitHub refs. No authority: it reports double claims; the lease prevents them.
- **Interfaces:** `GET /api/v1/gateway/reconciled`, `/gateway/snapshot`, `/gateway/summary`; `aiur gateway …`.
- **Pieces:** `src/lib/aiur/gateway/` 3,654 lines in 29 files; `reconcile_policy.rs` and `placement_policy.rs` are the Rust policies it calls.

#### C11 Surfaces — Simplify · TypeScript for new UI

- **Responsible for:** CLI engine (`packaging/npm/aiur-cli/libexec/aiur-engine.sh`, shared by `aiur` and `aiurdev`), dashboard (`src/lib/aiur_web/`, 53,954 lines), TUI, Stream Deck (`packages/streamdeck`).
- **Change:** Surfaces show the core's `explain` output instead of recomputing why a ticket waits. New front ends are TypeScript and consume `packages/aiur-style`. The TUI stays as it is for now.
- **Metric:** Places that compute a waiting reason outside C3 = 0.

#### C12 Config — Simplify · Elixir

- **Responsible for:** Loading `.aiur/config`, `~/.aiur/machine` and env into typed settings per component.
- **Change:** Engines receive their policy inside the input frame, so a policy shape ships with the binary that reads it; this removes the "new keys before the build" crash class (10-10). Unknown keys are refused and the last good config is kept (#3961 already keeps it). Routing labels (`model:*` 34, `build-lane:*` 33) are config stored as labels and are candidates to move.
- **Pieces:** `src/lib/aiur/config/` 10,177 lines in 102 files; `env/schema.ex` about 105 variables; about 406 documented keys.

### Retained, simplified, retired

| Mechanism | Verdict | Replaced by | When |
|---|---|---|---|
| **Retained** | | | |
| GitHub as ticket authority; `blocked_by`; GitHub merge queue | Retain | — | — |
| Workflows engine, Commands, Gateways view, Experiments | Retain | Extended in place | — |
| BEAM supervision of workers; provider fallback | Retain | — | — |
| **Simplified** | | | |
| Orchestrator GenServer | Simplify | Scheduler shell | M4 |
| 11 handoff refusal paths | Merge | One handoff check in C5 | with M2 |
| Build queue as a dispatch gate | Simplify | Backlog ordering only | done (#8678) |
| Executor as a required step | Optional | Review policy and Command timeouts | ongoing |
| **Retired** | | | |
| Contradictory-label resolver, `label_heal`, `missing_labels`, `stranded_tickets` | Retire | C3 transition table; one label per write | R-08 |
| `dispatch_policy` eligibility, `dependency_gate`, `tracker/state_transitions` | Retire | C3 `ready` and `admit` | R-08 |
| `nuc:*` family (20), `foreign_owner` decline | Retire | Expiring lease | #8625 |
| 11 workflow states + 9 reason labels + markers | Retire | 8 states + reasons in the ledger | #8624 done; #8626 |
| Per-state capacity; outcome-gate hold after merge | Retire | One global cap; merge evidence completes | #8616 done; M2 |
| Watchdog-and-recovery pairs in landing_watch | Retire | C6 landing policy | M2 |

### First replacement: Ticket Core in service

Ticket Core starts as a read-only shadow. The live dispatcher keeps every decision. Each tick, the same input goes to both, and Experiments records every disagreement. The engine takes authority only after the numbers say so, and only on the aiur fleet first. OGM and Open Games stay on their known release until the aiur fleet shows the gain (handoff §10).

*Diagram flattened to text.*

1. **Same input each tick** — poll data serialized as a Snapshot, plus leases, reasons, policy, now.
2. Fan out to two paths, which are compared on ready set and reason kinds:
   - **DispatchPolicy (live)** — Elixir · decides · unchanged. *(decides today)*
   - **aiur-ticket ready (shadow)** — Rust · separate OS process · 2 s deadline. *(runs beside it, decides nothing)*
3. Diff rows go to **Experiments** — shadow_disagreement + the three P1 metrics. *(judges)*

| Stage | Action | Exit | Risk |
|---|---|---|---|
| Stage 1 | Shadow: engine runs every tick; each disagreement is logged with both answers and the snapshot version | Disagreement below 0.5% of ticket-ticks for 7 days, and every remaining case explained or fixed | no risk |
| Stage 2 | Advisory: `aiurdev status` and the dashboard show the engine's reason, owner and release for every held ticket | Operator and Executor use it for a week without a wrong reason report | display only |
| Stage 3 | Authoritative on the aiur fleet behind a config flag; the Elixir path stays compiled as fallback | 7-day window vs baseline: idle slot-hours with ready work and hung tickets down, no-progress hours with an owner = 100%, no rise in duplicate dispatch | flag on aiur |
| Stage 4 | Promote to OGM and Open Games; after two weeks with no fallback, delete the Elixir eligibility and the repair sweeps | Revert at any stage: flag off, same release | retire old path |

#### F1. Failure recovery while in service

- **Engine crash or timeout:** the scheduler uses the Elixir decision for that tick, raises one alert, and counts a fallback. It never holds dispatch to wait for the engine.
- **Bad decision after Stage 3:** flip the flag; the next tick uses the Elixir path. No data to migrate back, because the engine stores nothing.
- **Snapshot stale or partial:** the engine returns `held` with reason `snapshot_stale` and the snapshot age for affected tickets, never a silent empty ready set (AGENTS "collapsed cause" rule).
- **Daemon restart:** the engine has no warm-up; the first tick after boot decides from the first snapshot.

#### F2. Success evidence and how it is read

A baseline window of 7 days on the build before Stage 3, a comparison window of 7 days after, the same workload class (aiur fleet), and the experiment result recorded as retain, revise or revert. The numbers come from the delivery-speed pack, not from hand counts. The PR that flips the flag states the counted population: how many ticket-ticks the engine decided in shadow, and how many disagreed (AGENTS "a claimed saving must be measured", item 5).

What would show it did not help: idle slot-hours with ready work unchanged, or the disagreement cases clustering in one reason kind that the engine names but cannot release. That would point at the release path (C8 or the lease), not at the ready computation.

#### F3. Why the shadow comparison is exact

Both paths read the same in-memory facts for the same tick, serialized once. The engine takes `now` as input. So a disagreement is either a policy difference (fix one side or accept it in the record) or a serialization gap (missing fact in the Snapshot schema, fixed in R-01). There is no timing noise to explain away.

---

## 04 · API

*Engines speak one JSON frame per line over stdin and stdout, like the existing Rust policies and the Workflows Port. Each also has a CLI for people and tests. HTTP stays for surfaces.*

### Engine calls: `aiur-ticket`, lease, Workflows, Landing

Open a row for a request and a response. The switch shows each call as a CLI command or as the wire frame the scheduler sends. Names of new calls are *proposed*.

Same call, as a person types it or as the scheduler sends it.

#### `aiur-ticket ready --explain` / `{"op":"ready"}` — Ready set and a reason for every held ticket · New

The one decision that M1 replaces. Pure: the same snapshot, policy and `now` always give the same answer, so shadow diffs and replays are exact.

CLI request:

```
aiur-ticket ready --snapshot snap-4812.json \
  --now 2026-12-07T10:00:00Z --explain
```

CLI response:

```
READY  #8701 rank 1 · #8702 rank 2
HELD   #8625 decision · owner operator
       since 2026-12-06T21:10Z · release answer
```

Wire frame request:

```
{"op":"ready","now":"2026-12-07T10:00:00Z",
 "snapshot":{"version":4812,"observed_at":"…",
   "tickets":[…],"leases":[…],"fleet":{…}},
 "policy":{"max_agents":10,"hold_expiry_h":24}}
```

Wire frame response:

```
{"ready":[{"id":"8701","rank":1}],
 "held":[{"id":"8625","state":"ready",
   "reasons":[{"kind":"decision","owner":"operator",
     "since":"…","release":"answer_or_timeout"}]}],
 "fleet":[], "snapshot_age_ms":4100}
```

#### `aiur-ticket admit` / `{"op":"admit"}` — Check one state write against the transition table · Extend

Every writer asks before it writes. Extends the `@rows` table in `tracker/state_transitions.ex` and the check in `TicketTransition`. The response is the exact label change, so a ticket can never carry two states.

CLI request:

```
aiur-ticket admit --from working --to checking \
  --writer agent_tool --pr 8710
```

CLI response:

```
ADMIT  working → checking
       add checking · remove working
```

Wire frame request:

```
{"op":"admit","ticket":"8701","from":"working",
 "to":"checking","writer":"agent_tool",
 "evidence":{"pr":8710}}
```

Wire frame response:

```
{"admit":true,"add":"checking",
 "remove":["working"]}
// refused:
{"admit":false,"error":"not_in_table",
 "row":["working","done","agent_tool"]}
```

#### `aiur-ticket explain 8625` / `{"op":"explain"}` — Why one ticket is or is not ready · New

The Beads `ready --explain` idea. Surfaces (C11) render this instead of computing reasons themselves.

CLI request:

```
aiur-ticket explain 8625 --snapshot latest
```

CLI response:

```
#8625 ready, not dispatchable
  blocked_by #8529 open (dependency)
  lease none
```

Wire frame request:

```
{"op":"explain","ticket":"8625",
 "now":"…","snapshot":{…}}
```

Wire frame response:

```
{"ticket":"8625","state":"ready","ready":false,
 "checks":[{"check":"blocked_by","ok":false,
   "detail":"#8529 open"},
  {"check":"lease","ok":true}]}
```

#### `lease claim | renew | release` / `{"op":"claim"}` — Expiring machine lease on a ticket · Extend (#8625)

Extends the git-ref claim in `Ownership.GitHubRef` with expiry and heartbeat (Beads model: 5-minute lease, renew, reclaim). GitHub ref stays the record, so no new store.

CLI request:

```
aiur ownership claim 8701 --ttl 5m
```

CLI response:

```
CLAIMED #8701 by pc/w-17 until 10:05:00Z
```

Wire frame request:

```
{"op":"claim","ticket":"8701","machine":"pc",
 "worker":"w-17","ttl_s":300}
```

Wire frame response:

```
{"ok":true,"epoch":42,"expires_at":"…"}
// held elsewhere:
{"ok":false,"error":"held","holder":"nuc/w-3",
 "expires_at":"…"}
```

#### `aiur workflows start <type> <ticket>` / `{"op":"start"}` — Start a staged workflow on one ticket · Now

Exists (`Aiur.WorkflowEngine.CLI`: list, start, show). The engine validates the definition and refuses a terminal ticket.

CLI request:

```
aiur workflows start feature 8701
```

CLI response:

```
{ "stage": "request", "round": 1, … }
```

Wire frame request:

```
{"op":"start","type":"feature","ticket":"8701"}
```

Wire frame response:

```
{"ok":{"stage":"request","round":1}}
// {"error":"terminal_ticket"} · {"error":"workflow_exists"}
```

#### `aiur workflows context <ticket>` / `{"op":"context_append"}` — Add fresh context to the current stage · New

Lets an agent, reviewer or operator add evidence without a new ticket. The next turn of that stage receives it; the history keeps who added what.

CLI request:

```
aiur workflows context 8701 --stage mock \
  --source review --file notes.md
```

CLI response:

```
ADDED context #3 to mock (round 2)
```

Wire frame request:

```
{"op":"context_append","ticket":"8701",
 "stage":"mock","source":"review","body":"…"}
```

Wire frame response:

```
{"ok":{"stage":"mock","round":2,"context_id":3}}
```

#### `aiur-land next <pr>` / `{"op":"next"}` — Next landing action for one PR · New (M2)

One function over PR facts replaces the watchdog-and-recovery pairs. The shell performs the action and records it.

CLI request:

```
aiur-land next 8710 --snapshot latest
```

CLI response:

```
ARM 8710 (agent review approved at head)
```

Wire frame request:

```
{"op":"next","pr":{"number":8710,"head":"…",
 "checks":[…],"reviews":[…],"auto_merge":false},
 "policy":{"review":"agent","rerun_cancelled":1}}
```

Wire frame response:

```
{"action":"arm","reason":"approved_at_head"}
// others: wait, rerun, update_branch,
// request_changes, complete
```

### HTTP for surfaces

The status tag says how much work each route needs.

#### `GET /api/v1/gateway/reconciled` — Reconciled view across machines · Now

Shipped with #8552. Read-only; reports double claims, never resolves them.

Request:

```
GET /api/v1/gateway/reconciled?gateway=all
```

Response:

```
200 OK
{ "gateways": [ … ], "tickets": [ … ] }
```

#### `POST /api/v1/decisions/:id/decide` — Answer a Command or workflow gate · Now

Gate outcomes for Workflows come only from here. Approve advances; request changes or reject sends the instance to `return_to`.

Request:

```
POST /api/v1/decisions/d_91/decide
{ "option": "request_changes", "note": "…" }
```

Response:

```
200 OK
```

#### `GET /api/v1/tickets/:id/explain` — The core's explanation for one ticket · New

Dashboard and Stream Deck read reasons from the core (Stage 2) instead of computing them.

Request:

```
GET /api/v1/tickets/8625/explain
```

Response:

```
200 OK
{ "state": "ready", "ready": false,
  "checks": [ … ], "snapshot_age_ms": 4100 }
```

### Types

| Type | Fields | Notes |
|---|---|---|
| `Snapshot` | `version`, `observed_at`, `tickets`, `leases`, `fleet`, `truncated` | Frozen in R-01 from today's poll data; Mirror (M3) writes it to disk |
| `TicketFacts` | `id`, `state`, `labels`, `blocked_by`, `prs`, `reasons`, `retry`, `review`, `created_at` | GitHub facts plus ledger attributes; each with `observed_at` |
| `State` | `backlog` · `ready` · `working` · `checking` · `review` · `merging` · `done` · `cancelled` | Names pending #8626; label aliases map today's names |
| `WaitingReason` | `kind`, `owner`, `since`, `recheck`, `release` \| `expires_at` | Closed list of 11 kinds; unknown → `unknown`, never a guessed kind |
| `Lease` | `ticket`, `machine`, `worker`, `epoch`, `expires_at` | Git ref on GitHub is the record (#8625) |
| `Transition` | `from`, `to`, `writer`, `evidence` | Admitted only if the row exists |
| `LandingAction` | `wait` · `arm` · `rerun` · `update_branch` · `request_changes` · `complete` | `complete` requires a merge commit on the base branch |

---

## 05 · Build order

*M1 puts Ticket Core in service through shadow, advisory and flag stages. Landing (M2), a persisted Mirror (M3) and the scheduler shell (M4) stay locked until M1 reports its numbers.*

### M1 — Ticket Core in service (Provisional)

Proves that one decision can leave the orchestrator, run beside it, and take over without a cutover. Done when the engine decides dispatch on the aiur fleet, the Elixir eligibility path and the label heals are deleted, and the 7-day comparison shows fewer idle slot-hours with ready work and fewer hung tickets. No tickets are filed yet.

*Dependency graph flattened to a table. Lanes: Ticket Core · Rust; Daemon glue · Elixir; Measurement; In flight. "Unblocks" is the number of tickets that depend on it; complexity is 1 to 5.*

12 tickets (10 proposed, 2 existing).

| Phase | Ticket | Title | Lane | Complexity | Blocked by | Unblocks | Note |
|---|---|---|---|---|---|---|---|
| 1 | R-02 | aiur-ticket crate: 8 states, transition table, alias map | Ticket Core | 3 | — | 1 | |
| 1 | R-01 | Freeze the Snapshot schema from today's poll data | Daemon glue | 2 | — | 1 | |
| 1 | R-00 | 7-day baseline: P1 metrics on current build | Measurement | 1 | — | 1 | |
| 1 | #8625 | Machine lease replaces nuc:* (in rework) | In flight | 5 | — | 1 | Existing ticket outside this plan; in progress |
| 2 | R-03 | ready + explain with computed is_blocked | Ticket Core | 4 | R-01, R-02 | 1 | |
| 3 | R-04 | Shadow runner: off-process call, 2 s deadline, diff log | Daemon glue | 3 | R-03 | 2 | |
| 4 | R-06 | Advisory: status and dashboard show engine reasons | Daemon glue | 2 | R-04 | 1 | |
| 4 | R-05 | shadow_disagreement metric in Experiments | Measurement | 2 | R-04, R-00 | 1 | |
| 5 | R-07 | Flag: engine decides on the aiur fleet; Elixir fallback | Daemon glue | 3 | R-05, R-06 | 3 | |
| 6 | R-08 | Retire eligibility, dependency gate, label heals | Daemon glue | 3 | R-07 | 0 | |
| 6 | R-09 | Promote to OGM after a 7-day aiur window | Measurement | 1 | R-07 | 0 | |
| 6 | #8626 | Collapse labels to eight states via admit | In flight | 5 | R-07, #8625 | 0 | Existing ticket outside this plan |

Lanes are columns and phases are rows, so a dependency always points down. Hover a ticket to trace its chain. #8625 and #8626 are existing P1 tickets; the plan proposes that #8626 lands its label migration through the engine's `admit`, so both use one state model.

#### Ticket details

- **R-00 Baseline the P1 metrics** (blocked by: none) — Take a 7-day window of `creation_to_final_merge`, `hung_tickets`, `no_progress_hours` and idle slot-hours with ready work on the current build. Record build, workload and window. Uses the pack from #8615; no new system.
- **R-01 Freeze the Snapshot schema** (blocked by: none) — Serialize the facts dispatch reads today (issues, labels, `blocked_by`, reasons, leases, slots, fleet holds) as one versioned JSON `Snapshot`, written once per tick off the orchestrator process. Test: a recorded tick round-trips with no dropped field that `DispatchPolicy` reads.
- **R-02 aiur-ticket crate** (blocked by: none) — Rust crate and stdio executable built by `NativePolicies`. Eight states, transition rows ported from `tracker/state_transitions.ex`, alias map from today's labels, `admit`. Conformance test: every row in the Elixir table gives the same verdict.
- **R-03 ready and explain** (blocked by: R-01, R-02) — Computed `is_blocked` from `blocked_by`, blocking reasons, leases and capacity. One reason per held ticket from the closed list; unknown causes become `unknown`. Replay test over at least 100 recorded snapshots.
- **R-04 Shadow runner** (blocked by: R-03) — Each tick, call the engine in its own OS process with a 2 s deadline, outside the orchestrator mailbox. Log disagreements with both answers and the snapshot version. A timeout logs and moves on.
- **R-05 shadow_disagreement metric** (blocked by: R-04, R-00) — Add the metric to the delivery-speed pack, grouped by reason kind. This is the Stage 1 exit gate (below 0.5% of ticket-ticks for 7 days).
- **R-06 Advisory reasons in surfaces** (blocked by: R-04) — `aiurdev status`, `aiurdev agents` and the dashboard show kind, owner, since and release from the engine, with the snapshot age. New route `/api/v1/tickets/:id/explain`.
- **R-07 Engine decides on the aiur fleet** (blocked by: R-05, R-06) — Config flag; the Elixir path stays compiled and is used on timeout. The PR states the shadow population counted (ticket-ticks decided, disagreements) and the comparison window.
- **R-08 Retire the old path** (blocked by: R-07) — After two weeks with no fallback and zero refused writes: delete `dispatch_policy` eligibility, `dependency_gate`, `tracker/state_transitions`, `issue_sync/label_heal`, `missing_labels` and `stranded_tickets`.
- **R-09 Promote to OGM** (blocked by: R-07) — Move OGM and Open Games to the build only after the aiur window shows the gain; keep the previous release as rollback.

### M2 — Landing policy engine (locked)

Rust `aiur-land next` over PR facts, run in shadow against landing_watch the same way. Metric: start-to-merge, hours in `checking` and `merging`, post-merge open hours.

Locked until M1 reaches Stage 3. The shadow harness from R-04 is reused.

### M3 — Mirror with a persisted snapshot (locked)

One GitHub read path writing the R-01 Snapshot to disk. Metric: restart-to-first-dispatch (baseline 20 to 26 min), API points per merged ticket.

Locked until M2 has results. Read `website/docs-app/apis/` before any design work.

### M4 — Scheduler shell (locked)

With policy gone, cut the orchestrator state to the tick and slot table. Metric: unresponsive alerts per day, dispatch latency.

Locked. Scope depends on what M1 to M3 leave behind.

### Phases at a glance

| Phase | Tickets | Content |
|---|---|---|
| Phase 1 | 4 | No blockers: snapshot schema, crate, baseline; #8625 in flight |
| Phase 2 | 1 | ready and explain |
| Phase 3 | 1 | Shadow runner (Stage 1 starts) |
| Phase 4 | 2 | Disagreement metric, advisory reasons (Stage 2) |
| Phase 5 (not yet reachable) | 1 | Engine decides on aiur fleet (Stage 3) |
| Phase 6 (not yet reachable) | 3 | Retire old path, eight states, promote to OGM (Stage 4) |

---

## 06 · Open questions

*Five decisions block parts of M1. The operator owns the ones that change what people see; the Executor owns the engineering defaults.*

| Question | Options | Owner | Blocks | Decide by |
|---|---|---|---|---|
| Are the eight state names final? | Proposed names · keep today's names as labels and use the eight only inside the engine | Operator (#8626) | R-02 alias map, #8626 | 2026-12-14 |
| Does Ticket Core proceed as the first replacement? | Yes as proposed · start with Landing (M2) instead · Elixir-only repair of DispatchPolicy | Operator | All of M1 | 2026-12-14 |
| Shadow exit threshold | 0.5% of ticket-ticks for 7 days · a fixed count of explained cases | Executor | R-05, Stage 1 exit | 2026-12-21 |
| How the engine ships | Bundled in the release via `NativePolicies` · also as an npm package for standalone use | Executor | R-02 | 2026-12-14 |
| Lease TTL and heartbeat | 5 min / 1 min (Beads) · longer TTL for slow hosts | Executor with #8625 | R-03 lease facts | with #8625 |

### Q. How answers are recorded

Answers go into this page's Solution or Design section with the date and who decided, and into the matching ticket. The rejected option stays as one line so nobody reopens it by accident.

---

## 07 · Research

*The retrospective, the lifecycle inventory and the Gas City and Beads studies, plus the code itself. Four alternatives were rejected.*

| Source | What it says | Used for |
|---|---|---|
| `docs/research/2026-12-03-aiur-retrospective/05-gates-labels-and-state.md` (branch `docs/aiur-retrospective`) | 198 labels, 27 + 20 lifecycle states, 74% parked, gate growth | Problem |
| `…/06-config-skill-and-instruction-bloat.md` | About 406 keys, 105 env vars, 4.5 MB skills; two config crashes | C12, Problem |
| `…/01-growth-and-structure.md`, `03-daemon-stability.md`, `10-what-worked.md`, `11-keep-and-drop.md` | One knot of 35 of 36 boundaries; 168 unresponsive alerts; restart cost; what to keep | Problem, Solution |
| `…/lifecycle-states-and-gates.md` | The eight-state proposal, reason kinds, gate audit, completion rule | State table, C3, C6 |
| `…/cleanup-plan.md` and P1 epic #8614 | Twelve ordered tickets; #8615 to #8624 closed, #8625 in rework, #8626 open | Consistency with work in flight |
| `docs/research/2026-12-03-yegge-factory/aiur-mapping.md`, `beads.md`, `gascity.md` | Explainable ready query, claim lease, verified merge commit, deterministic supervision; what not to copy | C3, C4, C5, C6 |
| `docs/research/2026-12-03-yegge-factory-verification/gascity-capabilities.md` | Claim CAS with 5-min lease; quarantine resets on restart; `bd` call cost; 4.5 to 7.5 weeks for a wholesale switch | Alternatives |
| Epic #8294 and children | Native Workflows: stages, lanes, gates, send-back; engine core shipped | C7 |
| Code on origin/main f817582962 | Module paths and line counts via `git archive`; `Mix.Tasks.Compile.NativePolicies`; `src/priv/workflow_engine/` | Every size quoted |

### Alternatives considered

- **Rejected — Big-bang Rust rewrite.** Stops shipping for weeks and bets on a design no one has measured. The handoff forbids choosing a large extraction before the cleanup shows what remains.
- **Rejected — Migrate to Gas City and Beads.** The trial is on hold. Its matched sample showed about 55 h creation-to-merge on both systems and a slower start-to-merge on Gas City (4.1 h vs 1.5 h). It adds Dolt, a second ticket store and an upkeep tax.
- **Rejected — Keep patching inside the orchestrator.** The P1 cleanup removed label debris, but each fix still lands in the same process and struct. 203 gate-like modules show where that leads.
- **Rejected — Separate services with a shared database.** Creates a competing source of ticket authority and a store to recover. Engines over a snapshot give the same separation with nothing to recover.

What would change this plan: if Stage 1 shows that most disagreements come from facts the Snapshot cannot carry (for example, timing inside the orchestrator), the boundary is in the wrong place and M1 should stop at advisory reasons. If idle slot-hours with ready work are already near zero after the P1 cleanup, the first replacement should be Landing instead.

---

Aiur Replaceable Core · proposal · origin/main f817582962 · 2026-12-07
