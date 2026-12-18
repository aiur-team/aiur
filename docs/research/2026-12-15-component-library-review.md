# Aiur as a library of factory components: research review

> Copied into the repo on 2026-12-15 from the Claude Doc of the same name so that agents without Claude access can read it. It is research, not a decision record: nothing here changes `product-decisions.md`. Numbers were measured at main `f27f959`; recheck before relying on them.

Review of the refactor, rewrite and decomposition research for Aiur, written 2026-12-15 against aiur-team/aiur main at f27f959 (2026-12-13). Read-only: nothing was changed in the repo, on GitHub or in any artifact.

## Bottom line

- **The research agrees on the diagnosis.** Aiur is slow and tangled because of coupling: one orchestrator GenServer with a 104-field state, ticket state stored as labels that 44 different writers change, and a gate added for every incident. It is not slow because of big files or copy-paste.
- **There are two competing component lists, and neither cites the other.** The Dec 7 artifact *Aiur Replaceable Core* proposes 12 functional components. The repo already has a CI-checked registry of 67 components (`components.json`, `components/*.json`). A component library needs one manifest. I recommend the registry, with the artifact's 12 used as product-level groupings over it.
- **The research disagrees on what to extract first.** The artifact says a Rust Ticket Core first. The September refactor plan, the component map (MP-R1) and the Nov 29 module-boundaries doc all say orchestration and ticket state go *last*. The retrospective's execution handoff (§4) says not to pick a large Rust extraction before cleanup is done. The artifact never explains why it reverses that.
- **Several parts of the artifact are already stale:**
  - Its 8 states were replaced on Dec 7 by Beads statuses (#8626 was redefined that day).
  - The machine lease it calls "in rework" shipped on Dec 8 and has grown since.
  - A lifecycle shadow already runs in Elixir (`PhaseShadow`).
- **The biggest gap is structural.** Every recent fix adds a new mechanism *beside* the old one and deletes nothing, so the code keeps growing: 481,663 lines in `src/lib`, up 10k in the week after the artifact.
  - Earlier refactors split files and set line caps without cutting dependencies.
  - A library effort needs a definition of "standalone" that is tested by a clean consumer, plus a rule that each extraction deletes the old path.

## The component list

This merges every component, boundary, engine or service named or implied in these sources:

- the artifact (C1–C12);
- the registry (67 ids);
- the retrospective (on branch `docs/aiur-retrospective`);
- the Nov 29 module-boundaries doc;
- the Yegge factory research (Beads, Gas City, Gas Town, Wasteland, OTel);
- the September refactor and MP-R1 component map.

How to read the columns:

- **Runs alone today** means a package or proof exists that a clean consumer can install and run without the daemon. "Token" means a package exists but holds only a few lines. "No" means it compiles only inside the single `:aiur` Mix app.
- "Registry" names the ids in `components/*.json`.
- Rows marked **(implied)** are needed for a library but no source names them as a component.

### 1. Foundation

| Component | What it does | Boundary / interface | Depends on | Runs alone today | Discussed in |
| --- | --- | --- | --- | --- | --- |
| Kernel | File, process and data utilities shared by everything | Elixir modules; part is in the `backends` package | none | Partly (`packages/elixir/backends`: fs, disk\_full) | Registry `kernel` (L0); MP-R1 component map; Sept survey (carve first). Not in the artifact. |
| Signal & alerts | Ops signals, alerts and logging | Should be a port that features emit into | event bus, kernel | No | Registry `signal`. The Sept survey found direct calls to alerts and telemetry are the biggest source of upward dependencies. Not in the artifact. |
| Config & policy schema | Loads `.aiur/config`, machine config and env into typed settings per component | Artifact: engines get their policy inside the input frame. Needs schema registration so config stops calling feature modules. | kernel | Partly (workflow-file loader in `backends`) | Artifact C12; registry `config`, `init`; retrospective 06 (about 406 keys, 105 env vars, two config crashes on 10-10). Note: the registry puts `Aiur.Instance.LeaseStore` (Postgres) inside config. |
| Event log / bus | Append-only events, subscriptions, replay | Monotonic sequence plus replay (Beads, Gas City); subscriber identity and ID floors (boundary doc) | config, identity, kernel | Partly (`backends`: journal, topic exchange, counter) | Artifact C9 (merged with Experiments); registry `event-bus` (L1); Yegge research. |
| Wire contracts | One schema source for every cross-process message | npm `@aiur/contracts`; tarball consumer tests | none | Yes | Registry `aiur-contracts`; MP-R1 (clients use contracts only); retrospective QA guard "one contract schema source". Not in the artifact. |
| Identity | Machine and run identity, capabilities | Elixir | config, event bus, kernel | No | Registry `identity`; MP-R1. Not in the artifact. |

### 2. Tracker and GitHub

| Component | What it does | Boundary / interface | Depends on | Runs alone today | Discussed in |
| --- | --- | --- | --- | --- | --- |
| Tracker contract | Common interface over GitHub and Linear issues | `Aiur.Tracker` behaviour; Issue and TicketBranch structs | config, identity, kernel | Partly (`backends`) | Registry `tracker`; boundary doc. Not in the artifact. |
| GitHub access & budget owner | Holds the token, ETag cache, meters every caller, enforces budget | `gh-access` guard (exit codes); budget ledger | config, kernel, signal | Package exists, but it is assembled at build time from `src/priv`, not separate source | Registry `github-access`; retrospective carve-out 2 and 07 (237 budget items, two full-fleet pauses). The boundary doc says budget and cache "need owners". Only implicit in the artifact (inside C2). |
| Mirror / ingest | One read path from GitHub: webhooks plus a paced poll. Produces a versioned, persisted snapshot that every engine reads. A cache, never an authority. | `snapshot(version)` as a JSON file plus an event. Each fact carries `observed_at`. | GitHub access, event log | No. There is no registry entry; the code is spread across `github`, `github-listeners`, `gateway-state` and webhooks. | Artifact C2 (M3); retrospective carve-out 2; product decision: a NUC webhook ingress that relays to the other gateways. The artifact says it would cut the 20–26 min cold restart. |
| Linear adapter | Linear as a tracker backend | Tracker behaviour | config, tracker | Yes (`backends`) | Registry `linear`. The Sept plan's Linear cut was never filed. Linear is still the default fallback. |

### 3. Tickets and scheduling

| Component | What it does | Boundary / interface | Depends on | Runs alone today | Discussed in |
| --- | --- | --- | --- | --- | --- |
| Ticket Core | The lifecycle as a pure function: states, legal transitions by writer, the ready set with computed `is_blocked`, a reason for every held ticket, admit or refuse each state write | Artifact: `ready`, `explain`, `admit` as JSON frames on stdin/stdout plus an `aiur-ticket` CLI | snapshot, lease facts, policy | No. Pieces exist in Elixir: `TicketTransition.write_state` (one write funnel, 57 references), `PhaseShadow`, `is_blocked` on `Issue`, and the 268-line `IssueStates` package. | Artifact C3 (first, Rust); retrospective carve-out 1 (Rust, but with a per-machine SQLite store); lifecycle-states-and-gates; #8626; Beads `bd ready --explain`. No registry entry. |
| Lease / claim | An expiring claim on a ticket per machine and worker, with heartbeat and reclaim | `claim`, `renew`, `release`; a git ref on GitHub is the record | GitHub access | No | Artifact C4; #8625 (closed 12-08 via #8774); #9047 added cross-host claims (+2,850 lines); #9044, "one claim ledger", is open. Boundary doc: GitHub *and* PostgreSQL modes. |
| Scheduler | The tick: read the snapshot, call engines with a deadline, apply decisions, keep slots and weights | Control RPCs (`aiurdev status`, `pause`, `set max-agents`) | Ticket Core, lease, Run Supervisor | No. It is inside `orchestration` (511 files, 100 allowlisted rule breaks). | Artifact C4 (M4, last); registry `orchestration`; Sept survey (orchestration last). |
| Intake & planner | Turns a request into scoped tickets: acceptance list, `blocked_by` edges, workflow type; orders the backlog | `aiur queue`, the `aiur-build` skill, Build Order packs; proposed typed `discovered-from` link | GitHub, Workflows, Ticket Core | Renderer only (`aiur-build-order`) | Artifact C1; registry `build-orders`, `build-queue`, `intent`; Beads `discovered-from`. |
| Workflows engine | Stages, lanes, gates and send-back on one ticket; versioned definitions; instances pinned to a revision | TS engine (`src/priv/workflow_engine`, 1,387 lines) behind a Node port; CLI `aiur workflows` | Commands, Run Supervisor, host callbacks (`parse_yaml`, `open_ticket`) | No. It needs a defined host-operation contract first. | Artifact C7; registry `workflow-engine`; native-workflow-interoperability (adapter execution contract); first-general-workflows. |

### 4. Running agents

| Component | What it does | Boundary / interface | Depends on | Runs alone today | Discussed in |
| --- | --- | --- | --- | --- | --- |
| Workspace | Per-ticket checkout, bootstrap and hooks | Elixir | sandbox (in a cycle), tracker | No | Registry `workspace`; artifact C5; hotspot research (19 incident chains). |
| Agent sandbox | Process, file, network and resource limits for workers | Jail launcher (bubblewrap, seatbelt), egress proxy | config, kernel, workspace | No | Registry `agent-sandbox`; plan `docs/plans/2026-12-01-agent-sandbox` (AS-01 to AS-15). Not in the artifact. |
| Harness adapters / runtime provider | One interface over Claude, Codex and opencode sessions, and over tmux, subprocess or ssh runtimes | `CodingAgent.Backend` (11 callbacks). Gas City adds a Provider interface with a conformance-tested fake. | sandbox, config | No | Registry `harness-adapters`; July target architecture; Gas City; retrospective (end the opencode lock-in). |
| Run supervisor | One worker per claimed ticket: the turn loop, message delivery, a single handoff check that proposes the next state | Agent tools, `aiurdev message`, `logs/agent.ndjson` | lease, Workflows, Commands, adapters | Token (a 22-line `Session.run/3`) | Artifact C5; registry `agent-runner` (73 allowlisted rule breaks). |
| Health patrol & fleet admission | Admits work by memory, disk, file descriptors, CPU, quota and provider. Persisted crash-loop quarantine, zombie capture, frozen-fleet alarm. | Exists today as scattered watchdogs (212 Gate/Guard/Watchdog-type modules) | event log, scheduler | No | Retrospective Option 2 and handoff; Gas City health patrol. **Only partly in the artifact** (quarantine sits inside C5). |

### 5. Landing

| Component | What it does | Boundary / interface | Depends on | Runs alone today | Discussed in |
| --- | --- | --- | --- | --- | --- |
| Lander | From handoff to merge: CI wait, review policy, arm auto-merge, one rerun, conflict to ticket. Completion is a merge commit verified on main. | Artifact: `next(pr_facts, policy, now) → action` | snapshot, Ticket Core, GitHub merge queue | No. There is no registry entry; LandingWatch (64 modules) sits inside `orchestration`, plus `pr-lifecycle` and `local_merge_queue.rs`. | Artifact C6 (M2); retrospective carve-out 3 and 04 (p90 time to merge 7.3 days, 18 h or more of zero-merge windows). |
| PR body & evidence check | Validates the PR body and test evidence before handoff | A value-only adapter | none | No (`pr_body_lint.ex`) | Boundary doc slice #1 (planned in Rust, never done). |

### 6. People in the loop

| Component | What it does | Boundary / interface | Depends on | Runs alone today | Discussed in |
| --- | --- | --- | --- | --- | --- |
| Commands & decisions | Every question that needs a person or supervisor: options, recommendation, answer, timeout. Also workflow gates. | `GET/POST /api/v1/decisions`; `@aiur/commands` | event log, config | UI package yes; server no | Artifact C8; registry `commands`; retrospective (a later carve-out). |
| Executor attention | Executor alerts, wake inbox, pending work | Elixir | Commands, events | No | Registry `executor-attention`; Sept survey (carve early). Not in the artifact. |
| Review | Agent review, quorum or human; review choice per request | Workflow review policy; Khala review artifact | Workflows, Commands | No | Plan for #8762; handoff §13 (reuse Khala, build no new review system). Folded into C6 and C7 in the artifact. |
| Conversations | Agent transcripts and anchors | `@aiur/conversation` | events | UI package yes | Registry `conversations`; boundary doc (OGM's main consumer). Not in the artifact. |
| Listener / delivery modes | Steer, sync and async delivery to agents; shared spec with Khala | Khala spec with goldens | events | No (spec planned) | Registry `listener-modes`, `listener-spec`. Not in the artifact. |

### 7. Measurement and money

| Component | What it does | Boundary / interface | Depends on | Runs alone today | Discussed in |
| --- | --- | --- | --- | --- | --- |
| Telemetry & projections | Run and host telemetry; read models for surfaces | Elixir; OTLP env vars set at launch | events | No | Registry `telemetry`, `projections`; OTel research (one metric registry as the source). Merged into C9 in the artifact. |
| Experiments | Pre-registered metrics, baselines, retain, revise or revert; the delivery-speed pack | `aiur experiments`; analyst skill | events | Stats library yes (`experiment-stats`) | Artifact C9; registry `experiments`. |
| Accounting & spend | Provider accounts, usage, quotas, spend caps | Elixir | events, config | No | Registry `accounting`. Gas City review: spend caps are missing. Not in the artifact. |

### 8. Several machines

| Component | What it does | Boundary / interface | Depends on | Runs alone today | Discussed in |
| --- | --- | --- | --- | --- | --- |
| Gateways | Peer registry and trust, reconciled read-only view across machines, placement | `/api/v1/gateway/*`; `reconcile_policy.rs`, `placement_policy.rs` | identity, lease | No | Artifact C10; registry `gateway-registry`, `gateway-state`, `gateway-trust`, `machine-gateway`, `pairing-discovery`; multi-gateway intent; retrospective 09 (about 0% enabled). |

### 9. Surfaces

| Component | What it does | Runs alone today | Discussed in |
| --- | --- | --- | --- |
| Control CLI, launcher, init | `aiur` and `aiurdev`, daemon start | No (needs daemon RPC) | Artifact C11; registry L4 |
| TUI | Terminal panes | No (needs tmux and RPC) | Artifact C11 (handoff: leave it alone) |
| Dashboard (web shell, web kit, dashboard UI) | Phoenix dashboard, 55k lines | No | Artifact C11 |
| UI packages | Build Order, build activity, ticket detail, style, Commands, conversation | Yes (zero-dependency npm packages) | Registry L5 |
| Stream Deck | Server and sidecar | Sidecar yes | Registry |
| Mobile, watch, push relay | Phone app, watch, push | Push relay yes (its own app); mobile is a scaffold | Registry; MP program (228 open MP tickets, 51% of open issues) |
| Voice | Speech to text, voice chat, ElevenLabs provider | `voice_converse` and `voice_transcribe` yes, each with its own CI | Registry (7 components). Not in the artifact. |
| Docs and skills | Docs site; 49 skills, 4.5 MB | Content | Registry; retrospective 06 |

### 10. Implied by the research but never named as components

- **Release & promotion.** Staged rollout or canary, an alarm when the running build lags main, promotion by workload (aiur fleet first, then OGM). Sources: handoff §10, retrospective Option 2. The artifact uses the idea for M1 but never names it as a component.
- **Conformance harness / differential oracle.** The same fixtures run against old and new implementations, with a divergence ledger. Sources: Beads, the boundary doc's switch-over rules, retrospective QA guards. Every "replaceable" component depends on this.
- **Boundary and language guards in CI.** A dependency-direction check, the language cutoff, one contract source. Sources: retrospective §8. These are not implemented. Since 12-03, about 97% of new code was still Elixir.
- **Packs.** Versioned bundles of skills, workflows and prompts per repo, with a lockfile, and agent docs generated from the binary (Beads `bd prime`). This would address the 4.5 MB of skills and the 72 KB of base instructions each worker gets.
- **Exec orders.** Deterministic scheduled jobs that use no agent slot (Gas City). Many of today's sweeps and watchdogs would fit here.
- **Optimization loop.** Meta-checks run as a service, not as a chat duty for the Executor (handoff §6).

## How the sources relate

| Topic | What they say | Where they conflict |
| --- | --- | --- |
| Diagnosis | All agree: coupling, labels as state, one GenServer, a gate per incident | none |
| Component list | The artifact has 12; the registry has 67; the boundary doc 20 rows; the Sept survey 40 boundaries; the retrospective 3 carve-outs | The artifact never mentions the registry. It groups the event bus (a foundation layer) with Experiments (a feature), and Ticket Core, Mirror and Landing have no registry entries. |
| What goes first | Artifact: Ticket Core in Rust. Retrospective synthesis: Ticket lifecycle in Rust, as one carve-out of three. | Sept plan and MP-R1: GitHub access first, orchestration last. Boundary doc: Ticket Core is slice #6. Handoff §4: no large Rust extraction before cleanup. |
| Ticket states | Artifact: 8 states (backlog to cancelled) | Superseded on 12-07: #8626 now uses Beads statuses (open, in\_progress, blocked, deferred, closed) plus a derived `is_blocked`. |
| Where state lives | Artifact: stateless, GitHub stays the authority | Retrospective synthesis: a per-machine SQLite store. The handoff and the #8815 plan reversed that, so the artifact matches the current direction. |
| Rust packaging | Artifact: grow the existing native-policy pattern | That pattern has no Cargo, no crates, and ad hoc wire formats (argv, TSV), and some "policies" shell out and write files. The handoff wants Rust shipped through npm. |
| Lease | Artifact: #8625 in rework | Closed on 12-08, then extended by #9047. The boundary doc keeps a Postgres mode; product decisions put Postgres on hold. |
| Decisions log | Main's `product-decisions.md` | The retrospective branch holds decisions that main lacks: "simplify and stabilize first, one third of capacity" and "defer to Gas City and Beads, do not invent an Aiur variant". That branch (PR #8605) has not been merged in 12 days. |

## What holds up

- **The diagnosis and the evidence behind it.** I re-measured the artifact's code numbers at its own commit (Dec 6) and they match exactly.
- **The engine contract: snapshot in, decision out, `now` as an input.** Pure engines are the right shape for components that run alone and can be replayed.
- **Shadow, then advisory, then flag, then delete, with a named metric for every milestone.** This is the strongest part of the plan.
- **Rules to keep:**
  - GitHub stays the authority, with no second store.
  - A verified merge commit means done.
  - Leases expire on their own.
  - Workflows, Commands and Gateways are kept.
- **Waiting reasons.** Each reason gets an owner, a recheck time and an expiry, and "unknown" is never guessed.

## What looks wrong, stale or risky

- **State names and ticket numbers in the artifact are out of date.** These are the 8 states, #8625's status, and "C1"/"C3", which mean different things in #8626.
- **A Rust Ticket Core would be a second shadow.** `PhaseShadow` already runs in Elixir, and #8626 step C3 has not started: the `status_labels` flag is off and an Executor decision is unanswered.
- **The flag only works with one project.** It has no effect when `projects` is configured, which matters for a Ticket Core that should run across projects and machines.
- **The Workflows engine is not standalone.** It calls back into the host and keeps instance state on disk.
- **Some numbers are unverified.** The 168 unresponsive alerts, the 20–26 min restart cost and the 55 h versus 1.5 h lead times come from logs and a small trial I could not check. The "\~406 config keys" figure could not be reproduced; components declare 51.
- **Key decisions live only on an unmerged branch.** Epic #8614 and #8626 link to it.
- **Labels are still contradictory.** For example, #8626 carries both `agent:paused` and `agent:queued`.

## Gaps the research misses

### Where the slowness actually comes from

The artifact covers one kind of slow: ticket lead time. The code shows at least four.

1. **Daemon stalls.**
   - One GenServer handles 149 message and call types.
   - Every tick runs config refresh, grant sync, orphan cleanup and a status push synchronously.
   - While a poll is in flight it re-ticks every 100 ms.
   - Fixes so far (#8061, #8562, #8954, #8833) move one call off the hot path at a time and leave the shape unchanged.
   - The artifact puts the scheduler shell last (M4), but this is where daemon slowness lives.
2. **Development drag.**
   - Tests are now larger than the code (604k lines against 482k).
   - 28% of commits since Dec 7 are test, flake or fixture fixes.
   - 855 test files run synchronously, and there are 396 `Process.sleep` calls.
   - At least 5 quarantine entries are past their own expiry dates.
   - All 9 performance-regression tests are excluded from CI.
3. **Surface latency.** Opening a chat pane takes about 7–8 s, as documented in the perf test, and nothing in CI guards it.
4. **Agent context weight.**
   - Each worker starts with about 72 KB of base instructions (AGENTS.md, shared instructions, prompt) before any skills.
   - aiur-build alone is 741 KB.

### Growth by addition

- **Each fix adds a mechanism beside the old one.** Since Dec 7:
  - the lease was added beside the old ownership code;
  - the shadow lifecycle beside the old lifecycle;
  - Beads labels beside the old states;
  - weighted slots beside reserved slots.
- **Only one real deletion:** #8793, −545 lines.
- **Growth in that week:**
  - `src/lib` went from 471,619 to 481,663 lines in 6 days.
  - The orchestrator gained 2.5k lines.
  - 9 new gate-type modules appeared.

### Lessons from earlier refactors are missing from the plan

- **July v2 refactor.**
  - It split every giant file.
  - Yet the code grew 11%.
- **September plan.**
  - It got files under 500 lines.
  - Meanwhile the code roughly doubled.
  - 99 files now sit at 480–500 lines.
- **MP-R1 registry.**
  - It added ownership checks.
  - But 42 of 67 components still have no facade.
  - The allowlist of exceptions is rising again: 475 to 504.
  - The code still compiles as one Mix app, so nothing is actually isolated.
- **Two failure patterns recur:**
  - "All children closed" was treated as done.
  - Prose rules never held.

### No definition of standalone

- **The boundary doc has a good definition.** A component counts only when a clean consumer installs the tarball and runs a fixture, so moving files into a directory changes nothing. The artifact does not use it.
- **A library needs a component spec.** It should include:
  - a registry entry with a real facade;
  - a versioned JSON frame;
  - conformance fixtures;
  - a CLI;
  - a clean-consumer test.

### Components the artifact leaves out

- Kernel and signal
- Accounting and spend
- Health patrol and admission
- Release and promotion
- Conversations
- Listener modes
- Voice
- Executor attention
- Sandbox
- Packs

### Scope

- **228 of 443 open issues (51%) are MP mobile, watch and phone tickets.** They compete with stabilization.
- **Throughput fell after 12-03.** Commits on main dropped from about 50 a day to 25. The sources do not explain why.

## Suggested order of work

This is my suggestion from the evidence above, not something the research decided.

### 0. Decide and write it down (days, no code)

- **Merge or move the retrospective's decisions into main's `product-decisions.md`.**
- **Make the registry the single manifest.** Add the three missing entries (Ticket Core, Mirror, Lander) and map the artifact's 12 onto it.
- **Write a one-page component spec**, as listed above.
- **Record why Ticket Core goes first** if that order stays, since it reverses three earlier plans.
- **Decide what happens to the MP backlog** while the core is rebuilt.

### 1. Finish half-done work by deleting

- **Finish #8626.**
  - Answer the status-label flag decision.
  - Retire the old states and `PhaseShadow`.
- **Merge the lease work into one claim ledger (#9044).**
- **Add a CI rule:** a PR that replaces a mechanism must delete the old one or link a dated deletion ticket.

### 2. Add the guards that prose rules failed to hold

- Dependency direction
- Language cutoff
- One contract source
- Perf tests in CI
- Expired quarantines fail the build
- A Cargo workspace (or a Rust-through-npm build) with versioned frames, before any new Rust engine

### 3. Take the daemon stalls out structurally

- **Run tick work and engine calls outside the GenServer with deadlines.**
- **Persist the snapshot so restart is warm.** This pulls the artifact's M3 Mirror snapshot and part of M4 forward, because that is where daemon slowness lives.

### 4. Extract the first library components, each shadowed and with the old path deleted

1. **Ticket Core** as a pure library over the snapshot, using Beads statuses and ported from the Elixir pieces that already exist.
2. **GitHub access and budget owner** with the Mirror.
3. **Commands server.**
4. **Workflows**, once its host-operation contract is defined.

### 5. Then the rest

- **Lander (M2).**
- **Runtime provider interface** with a conformance fake.
- **Health patrol and exec orders**, absorbing the watchdogs.
- **Scheduler shell.**
- **Packs**, to cut the skills and instruction weight.

## Where I looked

- **Artifact:** *Aiur Replaceable Core* (Dec 7), read in full.
- **Repo, main:**
  - `docs/refactor/` (July)
  - `docs/research/refactor-2026-09-26/`
  - `docs/research/2026-12-03-yegge-factory/`
  - `docs/research/2026-11-29-module-boundaries.md`
  - native-workflow-interoperability
  - first-general-workflows
  - product-decisions
  - multi-gateway intent
  - the #8626 and review-choice plans
  - `docs/build-order/`
  - the MP-R1 component map
  - `components.json` and `components/*.json`, and the checker scripts
  - `packages/` and `packages/elixir/`
  - the code itself, re-measured
- **Branch `docs/aiur-retrospective`:** the whole 2026-12-03 retrospective (synthesis, 01–11, cleanup plan, execution handoff, lifecycle states and gates) and the Gas City verification.
- **GitHub search:**
  - epic #8614 and its children
  - \#8605
  - \#8626
  - open issue and PR counts

## What I could not open or only read in part

- **Other artifacts.** I did not read *Workflow per request*, *Skills consolidation review* or *Aiur Fleet Autopilot*. One of these may be the second artifact Kevin mentioned, or it may sit on his other Claude login.
- **Sessions elsewhere.** Kevin's Codex sessions and his other Claude login were out of reach.
- **Runtime evidence.** There are no runtime logs or alert history in the repo, and CI run times are not visible (the direct GitHub API returned 403), so the stall and restart numbers are unverified.
- **Branches read only in part.**
  - The `research/refactor-*` branches (about 40) were read only where main links to them.
  - The `docs/refactor/research-arch/giant-*` and `feature-inventory/*` files were skimmed, not read in full.
