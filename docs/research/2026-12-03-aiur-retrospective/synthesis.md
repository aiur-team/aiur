# Synthesis: aiur, OGM and the Yegge factory

Research spike, final pass, 2026-12-03. Status: **recommendation for discussion**. This document plans no code changes and cuts no tickets. Kevin makes the decisions in [Open decisions](#open-decisions).

It combines three research sets with Kevin's constraints of 2026-12-03:

- the aiur retrospective in this folder ([README.md](README.md) and files 01 to 11);
- the OGM retrospective on the `research` branch of its-everdred/open-game-maker (`docs/research/2026-12-03-ogm-retrospective/`: README, ops, core, games);
- the Yegge factory research on the `yegge-factory-research` worktree (`docs/research/2026-12-03-yegge-factory/`);
- Kevin's recorded decisions in `docs/research/product-decisions.md` and `docs/research/multi-gateway/intent.md` on aiur main.

A spoken version for a voice conversation is in [voice-handoff.md](voice-handoff.md).

## Kevin's constraints (binding)

1. **Game speed comes first.** Build Open Game Maker and Open-Games as fast as possible. Every aiur change must serve that. aiur rework is a long-term project, and current components stay maintained.
2. **Most of aiur is good.** The ticket lifecycle thrashes the most. The dashboard burns GitHub budget. The CLI is mostly for agents. The TUI is janky and forces OpenCode instead of a bring-your-own harness. These last two are small.
3. **Core focus:** more factory speed, with fewer hangs, pauses, CI failures and lint failures.
4. **Scope stays:** end-to-end ticket workflows, Commands, the dashboard, one-way and two-way voice. aiur is a suite of AI developer tools, each a component of the larger factory.
5. **Modularity matters,** so that others can adopt small pieces and so that parts stop tangling.
6. **No full rewrite.** It costs too many tokens, and it would repeat the same problems because Kevin will not be deep in the implementation. A better QA process must prevent spaghetti and failures.
7. **Gas Town family:** open to running pieces of Gas City, Beads and other open-source factory parts, and open to a hybrid: run Gas City and decompose from aiur what Gas City lacks.
8. **Language:** new or rewritten code goes in Rust, or TypeScript for front ends. Using Gas City (Go) as-is is acceptable; rewritten parts lean to Rust or TS.
9. **No big cutover.** Small changes over time that raise stability and speed toward a target.
10. **Budget:** two Claude 200-hour subscriptions and one Codex 500-hour subscription, mostly for Game Maker. Very little goes to aiur rework. Carve out one small component at a time.
11. **In-flight and planned features stay.** New features are built with the new design in mind.

## Themes across aiur and OGM

The two retrospectives were written apart, but they found the same root causes. OGM is the main customer of aiur, so most aiur defects show up again as OGM cost.

### 1. Ticket state is remembered, not derived from facts

| Evidence | Source |
|---|---|
| aiur has 27 `agent:` states plus 20 `nuc:` copies. 74% of open aiur issues are parked. 21% have no state label, so dispatch cannot see them. | aiur 05 |
| OGM tickets stayed active after their PR merged: about 5,700 ticket-hours, and 1,108 wasted agent turns on 76 games tickets. | OGM ops theme 3 |
| OGM: 614 hand-set `todo` events; 160 no-op human-review bounces; 452 issues still carry `agent:queued`. | OGM core 9, games 2 |
| aiur fixed one transition at a time (#7407, #7970, #8017, #8066, #8114 and more). #8114 notes that earlier fixes came undone. | OGM ops theme 3 |

Root cause: a ticket's state is a set of labels written by past events and by several writers (daemon, worker, reconciler, Executor, second machine). Nothing recomputes it from facts such as "PR merged", "issue closed" or "blocker open". This is the "lifecycle thrash" Kevin names.

### 2. Fences without owners or expiry

| Evidence | Source |
|---|---|
| 276 aiur modules carry Gate, Guard, Hold, Lease, Pause or similar names. Each incident added one. | aiur 05 |
| OGM core sat at zero workers with ready work for about 70 fleet-hours. About 4,600 ticket-hours were ready but not dispatched. | OGM ops theme 5 |
| New gates arrived with aiur upgrades and blocked silently: DesignGate held four priority-1 UI asks for 6 h; the broker budget declined tickets as unauthorized. | OGM ops theme 5 |
| Pause labels held all 10 aiur slots for about 1 h on 10-16. | aiur 05 |

Yegge names the same failure "over-fencing": a large backlog, idle agents and fuel left over means the rules froze the fleet.

### 3. The landing path is slow and fragile

| Evidence | Source |
|---|---|
| At least 18 h of logged zero-merge windows in aiur. Up to 40 approved PRs waited at once. Recent p90 time to merge is about 7 days. | aiur 04 |
| 881 aiur flake or quarantine items, about 10% of the tracker. | aiur 04 |
| OGM `ci` workflow: about one run in five failed; a green run takes a median 34 min. | OGM core 3 |
| About one in three games publishes failed. 28% of all games merges were core bumps, each holding a shared lock for about 1.5 h. | OGM games 3, 5 |

### 4. Supervision lives in chat sessions

| Evidence | Source |
|---|---|
| Feature work was 5% to 33% of aiur merges on measured days, typically about 18%, against a 95% target. | aiur 08 |
| The Executor wrote 465 review bodies and 27 workaround scripts, and keeps 127 lesson notes that workers cannot read. | aiur 08 |
| OGM had about 190 h with no hourly audit, because duties died with session compaction. The review relay needed 71 successor agents. | OGM ops theme 4 |
| OGM has 56 Executor scripts outside git, with 110 hand backups. | OGM ops theme 11 |

### 5. One coupled daemon

| Evidence | Source |
|---|---|
| The Elixir code grew about 12 times in under six months, to about 460,000 lines in 3,123 files. Duplication is low (0.14%). | aiur 01 |
| One orchestrator process owns a 100-field state. 35 of 36 candidate module boundaries form one dependency knot (measured in September). | aiur 01 |
| The orchestrator stopped answering 168 times in 4 days. Each restart costs 20 to 26 min with no dispatch. | aiur 03 |
| A 500-line file gate split files but left the knot. The module-split acceptance (U8) reads "incomplete". | aiur 01 |

This is the "monolith with no subpackages" lesson. The mess is coupling, not copy-paste or deep nesting.

### 6. GitHub is the database, so every read costs budget

| Evidence | Source |
|---|---|
| 237 aiur issues and PRs about budget or rate limits. Two full-fleet pauses. Up to 605 holds in 30 min. | aiur 07 |
| On 12-02, one daemon function still made about 1,230 REST calls an hour (#8534). | aiur 07 |
| Each budget fix added a layer (broker, holds, leases, caches), and each layer then failed on its own. | aiur 07 |

Kevin reports that the dashboard burns GitHub budget. The retrospectives do not measure the dashboard's share separately. That number is needed before the fix is sized.

### 7. Rules grow faster than mechanisms

| Evidence | Source |
|---|---|
| aiur: about 4.5 MB of skills, a 32 KB AGENTS.md, a 26 KB CONTRIBUTING.md, 313 to about 406 config keys. | aiur 06 |
| OGM: CLAUDE.md grew from about 1 KB to about 41 KB in five weeks. 52 of its rules encode hand workarounds, about 30 of them for aiur defects. | OGM ops theme 12 |
| The Rust/TS language cutoff started on 11-29. In the next four days, about 90% of new code was still Elixir. | aiur 01 |

A rule in prose does not hold. The language cutoff is the clearest proof.

### 8. Checks that pass while the real path is broken

| Evidence | Source |
|---|---|
| OGM prod surfaces were broken for about 14 to 16 days in total across at least 6 outages, while checks passed on stand-in paths. | OGM core 1 |
| Merged aiur code stayed inert for up to a day several times, because nothing compared the running build with main. | aiur 03 |
| A crash-looping aiur build reached both machines on 11-28: about 3 h at zero dispatch. | aiur 03 |

### 9. Repair work does not shrink

About one in three merged aiur PRs repairs earlier behaviour, every month since May. Fixes come in chains (179 "still", "again" or "after #N" titles). More rules did not lower the rate.

## What to keep

- **The ticket-to-PR loop:** one issue, one agent, one branch, one PR, review, merge. aiur merged 3,701 PRs; OGM core 909 in 43 days; Open-Games 792 in 30 days. Throughput was never the limit.
- **Hourly meta-checks with a named bottleneck,** run as a service that writes a report, not as a chat duty.
- **Measure-then-fix:** the August budget burn was fixed in about a day; #8456 cut `blocked_by` calls by 78%.
- **Quarantine-first for flakes,** with an enforced expiry.
- **Research, plan, build order, tickets.**
- **The standalone packages:** `@aiur/contracts`, `@aiur/commands`, `@aiur/conversation`, `aiur-build-order`, `aiur-style`, the Stream Deck package (about 13,500 lines of TS, 21 bugs in its life, never stopped the fleet). They prove that small separate packages stay stable.
- **Provider fallback** between model vendors.
- **From OGM:** batch merge with bisect, per-game CI, non-blocking picks with a shipped default, contracts as data with positive and negative fixtures, real-path checks on WebKit iPhone, systemd units with caps (the one fix class that never recurred).
- **Kevin's scope:** ticket workflows, Commands, the dashboard, voice.

## What to drop

- GitHub labels as the store of record for ticket state. Labels become a view.
- A new gate, hold or sweep for each new failure.
- Line count as the measure of modularity.
- Lessons kept only in Executor memory.
- Deploying every merge straight to every live fleet.
- Ops glue outside git, and always-on duties inside chat sessions.
- Gates that ship as hard blocks with no dry run.
- The TUI as a required surface, and the OpenCode lock-in (small; low priority).

## What we learned from Yegge's factory

### Lessons that hold up

- **Every factory becomes "garbage mountain".** He rebuilds his about every two months. Plan for that: keep the core small and replaceable.
- **A factory that builds itself dies.** Gas Town failed partly because its agents kept improving Gas Town instead of the product. This matches aiur's feature share of about 18%, and it supports Kevin's "games first" rule.
- **Over-fencing freezes a factory.** About 2,000 open tickets beside 20 idle agents. His later factory runs fourteen mechanical fences.
- **Prune the context pile** on a schedule, with an owner.
- **Keep the bottom layer boring** (merge queue, CI, review loops) and own it.
- **Supervision in code, judgment in agents.** Gas City moved health patrol out of LLM roles into plain Go: crash-loop quarantine, config-drift restart, zombie capture.
- **The orchestrator decides "done", not the agent.** A script checks the evidence. Dependents unblock only when the merge commit is on main.
- **Humans are the last bottleneck.** "The more agents I deploy, the more humans I need."

### Claims that did not hold up

- **"100+ gates cut to 14."** "100+ fences" is the size of his fence system in an August essay, not the cause of the freeze. "Fourteen mechanical fences" is from October. No source links the two.
- **"46 features a week."** Not in any source. He gives 50 to 100 features a day, which is a self-report with no definition of "feature".
- **No post dated 2026-12-01** was found.
- **"Kindness saves tokens"** is one story, not a measurement.

### What the components are worth to us

| Component | Licence | Verdict |
|---|---|---|
| Gas Town | MIT, Go | Lesson only. Maintenance mode, superseded. |
| Gas City | MIT, Go plus TS dashboard | Spec. Active (v1.5.1), but about 1,960 open issues and needs Dolt and `bd`. |
| Gas City packs | No licence (all rights reserved) | Ideas only. |
| Beads | MIT; Rust test harness MIT or Apache-2.0 | Spec for the ready query, typed edges, gates as nodes, CAS claim with lease. The Rust differential harness may be imported as a pattern. |
| Wasteland | MIT, Go | Spec for the reconciled multi-machine view as a fold. |
| gascity-otel | Apache-2.0 | May be imported as a starting point, with the notice. |
| gastown-otel | No licence | Ideas only. |
| Wheelhouse | Closed | Lessons from talks only. |

Warnings: Beads changed its storage three times in about five months, and Dolt CPU cost and store bloat are Gas City's top open issues. Gas City's merge logic is about 1,500 lines of shell inside a prompt.

## Options

All options below fit "no full rewrite" and "no big cutover". Token costs are rough guesses in tickets, because no token totals exist (aiur methods.md). As a scale: one small aiur ticket costs one worker run of one to three hours.

### Option 1: Lifecycle and fence cleanup, in place

**What.** Fix the ticket lifecycle and gates inside the current Elixir daemon, without a new component:

- a merged PR always releases its slot and closes or hands off the ticket;
- every waiting state (ci-wait, human-review, paused, error) gets an age alarm and an owner;
- transient errors (CI infra, expired fixtures) retry once main is green;
- a "frozen fleet" alarm: ready work, idle slots and budget left means a gate problem; the alarm names the gate;
- a gate inventory with a count; every gate gets an owner, an expiry and a dry-run mode; gates that never caught a real fault are deleted;
- collapse the 27 `agent:` states toward about 8, and remove the duplicate spellings;
- the dashboard reads only from the daemon's cache and never calls GitHub itself; meter its calls first.

**Token cost.** Low: about 15 to 25 small tickets.
**Game speed.** Highest and soonest. OGM's two largest losses (about 5,700 ticket-hours after merge, about 4,600 ready but undispatched) are lifecycle and gate losses.
**Risk.** Low to medium. It touches the hot orchestrator files, which attract repairs. It does not cut the knot, so new regressions stay possible.
**Fit with Rust/TS.** Neutral. It defines the state model that a later Rust service takes over.

### Option 2: QA-process upgrade that stops spaghetti

**What.** Mechanical guards in CI and in the rollout, so that quality does not depend on Kevin's attention or on prose rules:

1. **Boundary-direction check.** CI fails a PR that adds a new dependency edge against the agreed layering (for example, a feature calling the orchestrator facade). This measures coupling, which the line-count gate did not.
2. **Language cutoff as a check.** A new module under the Elixir tree needs a listed exemption (fixes, glue, in-flight gateway modules). Prose alone produced 90% Elixir after the cutoff.
3. **Staged rollout.** A new build runs on one machine or a canary first. A crash loop rolls back on its own. The running build reports its SHA, and an alarm fires when it lags main past a deadline.
4. **Gates ship dry-run first,** with a report over current state, an owner, an expiry and a message that names the one command that clears it.
5. **Contract tests at every seam.** One schema source (the `@aiur/contracts` package is the seed) generates the types on both sides of each carve-out.
6. **Differential conformance harness** for each carve-out: old and new run the same scenarios; zero tolerated drift (the Beads Rust harness pattern).
7. **Real-path checks** as the done signal for OGM features (already proven by the WebKit iPhone check).
8. **Flake quarantine expiry enforced** (13 of 39 entries are past date now).
9. **Rule retirement.** Each rule in AGENTS.md, CLAUDE.md or a skill links to the mechanism that will retire it, and a scheduled prune removes rules whose mechanism landed.
10. **Two-provider agent review** before the Executor sees a PR, to save Executor attention.

**Token cost.** Low to medium: about 10 to 15 tickets. Most items are small scripts and CI jobs.
**Game speed.** Medium and lasting: fewer red merges, fewer crash loops, fewer silent prod breaks. Several items (staged rollout, real-path checks, gate dry-run) apply to OGM directly.
**Risk.** A new check is itself a gate. Item 4 must apply to these checks too.
**Fit with Rust/TS.** Strong. Items 2, 5 and 6 are what make an incremental move to Rust safe.

### Option 3: Strangler carve-outs to Rust, one at a time

**What.** Take one component out of the daemon, rewrite it in Rust behind a contract, run it in shadow mode beside the old code, compare, switch, then delete the old code. Finish one before starting the next.

Proposed order:

1. **Ticket lifecycle service.** A small Rust service owns ticket state as one enum per ticket with legal transitions and an audit log, in a local store per machine (for example SQLite). GitHub labels become a projection that it writes. It provides one explainable ready query, a compare-and-swap claim with a lease, and gates as typed blockers with expiry. Ideas come from Beads as a spec; no Dolt. **Why first:** it is the largest thrash for aiur and OGM, it drives much of the GitHub reads, and the reconciled multi-machine view (#8529) needs exactly this data as each machine's partition. **Shadow mode:** it computes state beside the daemon and raises an alarm on any difference before it writes anything.
2. **GitHub sync and budget owner.** One Rust component holds the token, ingests webhooks, keeps a read-through cache with ETags, meters every caller (daemon, dashboard, Executor, agents), and serves the dashboard. **Why second:** the budget class (237 items) and the dashboard burn. It also makes the lifecycle service cheap to feed.
3. **Lander.** Verifies the merge commit on main before dependents unblock, files conflicts as blocking tickets, retries flakes once before blame, and offers a pre-verified fast path. It sits on the GitHub merge queue; it does not replace it. **Why third:** landing is the second-largest aiur cost.

Later candidates, not ranked: health patrol (crash-loop quarantine, zombie capture), Commands, the harness adapter that ends the OpenCode lock-in.

**Token cost.** Medium per carve-out: about 15 to 30 tickets each, plus shadow-mode time. At "one at a time", this is a long project measured in months.
**Game speed.** Indirect at first, then high once each component switches. Carve-out 1 gives the most.
**Risk.** Medium. Half-finished strangles are the main danger: U8 and the gateways (89 tickets, about 0% enabled) both stalled before switch-over. A new Elixir-Rust seam can drift (OGM's contract-drift lesson).
**Fit with Rust/TS.** Direct. Each carve-out moves real load to Rust.

### Option 4: Gas City hybrid

**What.** Run Gas City (`gc`) for worker sessions and supervision, and keep aiur for what Gas City lacks.

Gas City could replace: session start and stop, health patrol, crash-loop quarantine, pool scaling, formula-driven review lanes.

Gas City lacks, so aiur keeps: GitHub issues as the tracker and GitHub-based ownership; the Commands decision inbox; the dashboard as Kevin knows it; one- and two-way voice; the Build Order planner; the multi-gateway reconciled view; the GitHub merge queue integration (Gas City's merge logic is prompt-embedded shell); the Executor review loop.

**Token cost.** Medium to high, mostly integration and adapter work, plus learning a large system (a 205 KB testing policy, about 2,700 non-test Go files).
**Game speed.** Uncertain. A migration period slows games. Gains depend on Gas City being more stable than aiur's supervision, and its top open issues (Dolt CPU, version skew, stalled pool workers) say it is not yet.
**Risk.** High:
- Go and Dolt enter the stack, against the Rust goal;
- two systems can both believe they own a ticket, which is the exact failure in theme 1;
- Gas City changes fast; aiur would track a moving target;
- its tracker is Beads, not GitHub, so the seam sits at the most fragile point.
**Fit with Rust/TS.** Poor for the core; acceptable only as a black box.

### Option 5: Beads as the ticket store

**What.** Replace GitHub labels with `bd` as the store of ticket state.

**Token cost.** Medium.
**Game speed.** Possibly high once stable, because the ready query and leases exist.
**Risk.** High: Dolt CPU and bloat, three storage changes in five months, an issue record of about 60 fields, issue state not tied to code branches, a Go dependency. It also conflicts with Kevin's recorded decisions: GitHub-based ownership, and no shared store for now.
**Fit with Rust/TS.** Poor. Copying its ideas into carve-out 1 gives most of the value without the dependency.

### Ruled out: full rebuild

Kevin ruled this out. The evidence agrees: a full rebuild would repeat the same patterns without the guards in Option 2, and it would stop game work for months.

## Recommended direction

The evidence leans toward **Options 1 and 2 now, then Option 3 one carve-out at a time, using Gas City and Beads as specifications rather than running them.** Reasons:

- Option 1 hits the largest measured OGM losses at the lowest token cost.
- Option 2 is what Kevin asked for: a process that prevents spaghetti without his deep involvement. It also makes Option 3 safe.
- Option 3 meets the Rust goal and the modularity lesson without a cutover.
- Options 4 and 5 add Go and Dolt, and put a second owner on ticket state, which is the root cause of the worst theme.

This is a lean, not a decision. A time-boxed Gas City trial on a sandbox repo is a reasonable hedge if Kevin wants first-hand evidence.

## Incremental roadmap

Stages, not dates. Each stage keeps the fleet shipping games and keeps in-flight features moving.

1. **Stage 0: measure.** Meter the dashboard's GitHub calls. Re-measure the dependency knot. Build a per-module repair map from blame. Set a cap on aiur's share of fleet work (for example, a fixed share of merges) and report it hourly.
2. **Stage 1: lifecycle and fence cleanup (Option 1)** plus the first QA guards: language-cutoff check, staged rollout with build SHA alarm, gate dry-run rule.
3. **Stage 2: remaining QA guards (Option 2)**: boundary-direction check, contract tests, flake expiry, rule retirement, two-provider review.
4. **Stage 3: carve-out 1, the Rust ticket lifecycle service,** in shadow mode, then switched, then the old Elixir code deleted. The reconciled gateway view is built on its per-machine data.
5. **Stage 4: carve-out 2, the GitHub sync and budget owner.**
6. **Stage 5: carve-out 3, the lander.**
7. **Ongoing:** in-flight features continue. Each new feature is built against the new contracts where they exist. Finish enabling the gateway work before new multi-machine scope.

In parallel, on the OGM side and outside the aiur budget: games load a versioned core runtime from the host instead of vendored tarballs (core #1849). This removes daily bump PRs, about 28% of games merges, and is likely the single largest game-speed lever in the evidence.

## Risks foreseen

- **Go in the stack.** Any Gas City or Beads runtime adds Go and Dolt, against the Rust goal, and adds a toolchain to keep in step.
- **Hybrid seams.** Two systems that both write ticket state recreate theme 1. Any hybrid needs one owner per fact.
- **Half-finished strangles.** U8 and the gateways stalled before switch-over. Rule: finish and delete before starting the next carve-out.
- **Shadow mode cost.** A shadow service that reads GitHub itself doubles the budget burn. It must read from the existing cache.
- **Rules that do not stick.** The language cutoff produced 90% Elixir. Every guard here must be a CI check or a daemon feature, not prose.
- **The factory building itself.** aiur rework competes with games for the same fleet. Without a cap, it grows (Gas Town's failure).
- **Seam drift.** Each Elixir-Rust seam is a new contract. Without one schema source, OGM's contract-drift failures repeat.
- **Some costs are operational, not design.** Free CI runners, one shared API budget, one loaded host and model limits stay under any code base.
- **Gaps in the evidence.** No token or dollar totals. The knot was last measured in September. November has no aiur meta logs. The dashboard's share of the budget is not measured. No per-module defect rate.

## What we are not doing

- No full rewrite and no big cutover.
- No pause of in-flight or planned features.
- No Dolt, and no running Gas Town.
- No shared Postgres store (on hold per Kevin's 12-02 decision).
- No new gate without an owner, an expiry and a dry run.
- No more file-split programs judged by line count.
- No code changes or tickets from this spike until Kevin picks a direction.

## Open decisions

1. What share of fleet capacity may aiur rework use each week?
2. Do Options 1 and 2 start now, ahead of any carve-out?
3. Is the first carve-out the ticket lifecycle service, or the GitHub sync and budget owner?
4. Is a local store per machine acceptable as the source of ticket state, with GitHub labels as a projection?
5. May the lifecycle drop from 27 states to about 8?
6. Gas City: specs only, or a time-boxed trial on a sandbox repo?
7. Is any Go acceptable in the long-term stack, or only as a temporary black box?
8. May one machine run new builds first as a canary?
9. Should OGM's core-runtime-from-host work (core #1849) move ahead in the OGM queue?
10. TUI: keep it minimal, drop it, or replace it with a bring-your-own-harness adapter later?
11. Which current gates may be deleted outright, or made advisory (for example, DesignGate)?
