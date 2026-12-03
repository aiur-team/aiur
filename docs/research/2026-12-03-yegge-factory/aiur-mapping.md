# Mapping the Yegge factory to aiur

This file maps each component to aiur's concepts. For each concept it says what the
factory does, what aiur does now, and what a rewrite could take. Sources are the component
files in this folder. Aiur facts come from `SPEC.md`, `AGENTS.md` and
`docs/research/multi-gateway/`.

## Vocabulary map

| Yegge term | Component | Nearest aiur concept | Note |
|---|---|---|---|
| Bead | Beads | GitHub issue (ticket) | A bead also stores mail, MRs and agent identity. Aiur keeps only tickets in GitHub. |
| Bead status, `in_progress`, assignee | Beads | `agent:*` state labels (`todo`, `in-progress`, `human-review`, `rework`, `merging`, `done`) | Beads has a claim lease. Aiur derives ownership from labels and, in multi-gateway, from a git-ref claim. |
| `blocks`, `parent-child`, `waits-for` edges | Beads | GitHub `blocked_by` and sub-issues; Build Order graph | Same idea. Beads stores a materialized `is_blocked` flag; aiur caches `blocked_by` reads. |
| `discovered-from` edge | Beads | Agent-filed follow-up tickets | Aiur has no typed link back to the source ticket. |
| `bd ready` | Beads | The orchestrator's candidate fetch and dispatch filter | One explainable query in Beads (`--explain`). |
| Gate bead (`gh:pr`, `gh:run`, `timer`, `human`) | Beads, Gas City | `human-review` label, CI checks, Commands decisions | Beads models each wait as a node in the graph. |
| `safety_stop`, E-stop | Gas Town | `agent:paused`, global pause | Same: durable operator stop that the daemon respects. |
| Mayor | Gas Town | Executor | Both are the top LLM coordinator that talks to the human. |
| Deacon, Witness, Boot, Dogs | Gas Town | Daemon reconcile loop, stall and orphan recovery, `aiur-meta` audit | Gas City moved these into Go code. Aiur already does most of this in the daemon. |
| Polecat | Gas Town | Ticket worker agent in a per-issue workspace | Same. |
| Refinery | Gas Town | GitHub merge queue plus Executor review | Gas Town runs its own queue. Aiur uses GitHub's. |
| `gt done` / mandatory terminal action | Gas Town | Handback to `human-review`; no-op handoff limit | Aiur has had loops from missing or refused handbacks (#7979, #8017). |
| `gt handoff`, session cycling | Gas Town, Gas City | Session resume; Executor handoff doc (`aiur-handoff`) | Gas City lets an agent pour its successor and ask for a fresh context. |
| Formula, molecule | Gas City, Beads | Skills plus the workflow prompt; Build Order | A formula v2 compiles to a graph that the orchestrator drives. Aiur skills run inside one agent session. |
| Pack | Gas City | Skills repo, `.aiur/config` | A pack bundles agents, formulas, skills and hooks with a lockfile. |
| Order (exec) | Gas City | Daemon timers, Executor tools scripts | An exec order runs a script with no agent slot. |
| Town / city / rig | Gas Town, Gas City | Gateway (machine) / instance / repo | A Gas City supervisor runs many cities on one machine. |
| Wasteland commons fork | Wasteland | Gateway in the multi-gateway design | Each rig writes its own fork. The board is a computed fold. |
| Pressure gate | Gas Town | Load governor, GitHub budget hold | Same idea. |
| OTel stack | otel | Dashboard meters, analytics, alert feed | Aiur has no OTLP export to a metrics store. |

## Concept by concept

### Tickets and labels

- **Factory.** Beads stores tickets in Dolt, with hash IDs, typed edges, field-level
  three-way merge and an atomic compare-and-swap claim with a 5-minute lease
  ([beads.md](beads.md)). Its own history shows the cost: three storage rewrites in about
  five months, and heavy Dolt CPU load in Gas City.
- **Aiur now.** GitHub issues are the source of truth. State is a label slug. Edges are
  GitHub `blocked_by`. Writes cost GitHub API budget.
- **Take.** Keep GitHub as the store; do not adopt Dolt. Copy these parts as spec:
  - one ready-work query with an explain mode that says why each ticket is or is not ready;
  - gates as first-class nodes (PR merged, CI green, timer, human), so every wait is visible
    in the graph and not hidden in label combinations;
  - a typed `discovered-from` link for agent-filed follow-ups;
  - the `row_lock` lesson: a write that can merge silently must be made to conflict.
- **Lesson.** "Do not bump a shared timestamp on edits to child data." Beads' conflict rate
  was mostly `updated_at` noise.

### Daemon orchestrator

- **Factory.** Gas Town: a Go daemon restarts LLM roles in tmux on each heartbeat, and LLM
  roles do the health judgment ([gastown.md](gastown.md)). Gas City: zero roles in code, a
  Go health patrol, crash-loop quarantine on a sliding window, a config-fingerprint drift
  restart, zombie capture (peek the pane before a restart) and a 202 + `request_id` pattern
  for long mutations ([gascity.md](gascity.md)).
- **Aiur now.** An Elixir daemon owns the poll tick and the in-memory state, and reconciles
  from GitHub on restart.
- **Take (spec).** The Gas City split: liveness and restart in deterministic code; judgment in
  agents. Add crash-loop quarantine and zombie capture as plain daemon features. For a Rust
  rewrite, the "Primitive Test" in Gas City is a useful rule to stop judgment leaking into
  core code.
- **Lesson.** Gas City's quarantine state is in memory and resets on restart. Persist it, or
  a crash loop hides across restarts.

### Executor

- **Factory.** The Mayor coordinates and talks to the human. In Wheelhouse only the top
  model tier may contact humans. Yegge: "the more agents I deploy, the more humans I need"
  ([essays-and-talks.md](essays-and-talks.md)).
- **Aiur now.** The Executor (one Claude session per machine) launches, audits, reviews and
  merges. It is the main human-attention funnel.
- **Take (lesson).**
  - Human attention is the scarce resource. Measure it: decisions waiting, time to answer,
    PRs waiting on review.
  - Continuity docs (predecessor notes, doctrine, role) for every new agent and Executor.
    Aiur already has `aiur-handoff`; extend the same idea to ticket workers.
  - Prune standing instructions on a schedule. Memory files and skills are append-only piles
    that agents will not delete. Make pruning an owned recurring task.
  - Two-agent confirmation for risky actions: one recommends, another acts.

### Merge queue and CI

- **Factory.** Gas Town's Refinery is a Bors-style batch-then-bisect queue: 5 MRs per batch,
  one flaky retry before bisect, a pre-verified fast path that skips gates when the base SHA
  still equals target HEAD, conflicts filed as blocking tasks, and a starvation-aware score.
  Pre-existing failures on main are filed and merged anyway. Wheelhouse uses megabatches of
  120 to 150 commits with swarm diagnosis. Gas City keeps a PR bead blocked until the merge
  commit is verified on the target branch.
- **Aiur now.** GitHub merge queue with auto-merge; the Executor approves at review time.
  Known pains: mass rebases flood CI, group failures blame the wrong PR, stale merge bases.
- **Take (spec).**
  - Verify the merge commit on main before dependents unblock. "Merged" must mean "on main".
  - A conflict becomes a ticket with a `blocked_by` edge; the queue does not stall.
  - Flaky retry before blame, and quarantine flaky tests at once (aiur already does this).
  - If aiur ever owns its queue, the batch-then-bisect design with a pre-verified fast path
    is the reference.
- **Lesson.** Keep this layer "mechanical kind of boring" and owned in-house.

### Gating, review and Commands

- **Factory.** Gas Town has no human or AI approval by default; only build, lint and test
  block. Gas City makes review lanes optional per run: parallel reviewers, a synthesizer, a
  fixer, a quorum across providers, with an `iterate` verdict and an attempt budget. The
  orchestrator runs the completion check script. Yegge's fence count is now 14 mechanical
  fences.
- **Aiur now.** Review by the Executor, `human-review` and `rework` labels, the Commands
  decision inbox for human decisions, CI checks.
- **Take.**
  - **Frozen-fleet alarm (lesson):** alert when ready tickets exist, agents are idle and budget
    remains. Report which gate holds the most tickets.
  - **Gate inventory (lesson):** list every rule that can stop a dispatch or a merge. Keep a
    count. Remove gates that never catch a real fault.
  - **Orchestrator-run checks (spec):** a ticket is done when a check script says so, not when
    the agent says so.
  - **Review quorum (spec):** two read-only reviewers on different providers, with a tally
    rule, before the Executor sees the PR. This saves Executor attention.
  - Commands stay for product, spend, UI and deletion decisions. Routine engineering choices
    go to defaults.

### Skills

- **Factory.** Gas City packs bundle agents, formulas, skills, hooks and template fragments,
  pinned by a lockfile. Methodology packs (compound-engineering, superpowers and others)
  share one launch surface, so a change of method is a change of one word. Beads generates
  agent context from the binary (`bd prime`), so the docs cannot drift from the tool.
- **Aiur now.** Skills live in a skills repo and sync to each agent home. Workflow prompts
  live in `.aiur/config`.
- **Take (spec).** Pin skill versions per repo with a lockfile. Generate the tool-usage part
  of skills from the CLI itself. Give methodology skills one shared set of switches.
- **Lesson.** Gas City's refinery formula holds about 1,500 lines of shell inside prompt
  text. Put logic in tested code, not in prompts.

### Multi-gateway design

- **Factory.** Wasteland: each rig owns a fork. The board reads upstream main and overlays
  each open branch with `dolt_diff(base, branch)`. The rule is "furthest lifecycle state
  wins", and double claims show as "Multiple (pending)" ([wasteland.md](wasteland.md)).
  Transitions are guarded compare-and-set updates. IDs are content hashes. Weak points:
  DoltHub is the real center, authority checks run in the client, and there is no claim
  lease.
- **Aiur now** (`docs/research/multi-gateway/`). No leader, no shared database. Ownership
  through an atomic git-ref claim on GitHub. A reconciled view across gateways is planned
  (#8529). An offline peer shows last-known data with its age.
- **Take (spec).**
  - Build the reconciled view as a deterministic fold: each gateway publishes only its own
    partition; the reader folds them with a monotonic state rank and flags ties.
  - Diff each writer against its own base, not against the current head (Wasteland's
    recorded bug).
  - Keep aiur's git-ref claim with leases; Wasteland shows what happens without expiry.
  - Put authority in the receiving gateway or in signed records, never in client checks.

### Observability

- **Factory.** VictoriaMetrics, VictoriaLogs and Grafana with metrics and logs only
  ([otel.md](otel.md)). The best idea: set the Claude Code OTLP environment and ticket labels
  in every worker session, so provider tokens and tool calls tie to a ticket.
- **Take.** Inject OTLP env with `ticket`, `agent`, `repo` and `turn` resource attributes into
  each worker. Add slow-subprocess events for `gh` and `git`. Generate dashboards from the
  metric registry, because `gascity-otel` drifted within months. `gascity-otel` is
  Apache-2.0 and may be imported.

## What not to copy

- **Dolt as the bus.** Every write is a commit. All three projects spend large effort on
  bloat, compaction and CPU load.
- **LLMs as supervisors.** Gas Town needed many special-case patches for zombies, spawn
  storms and stale supervisors. Gas City removed them.
- **Term overload.** Gas Town has about 20 coined terms and needed an outside glossary.
- **A factory that builds itself.** Gas Town died when its agents kept improving Gas Town.
  Measure the share of fleet work that goes to aiur itself versus product repos.
- **Feature sprawl in the core.** The Beads `Issue` struct has about 60 fields. The core idea
  (graph, ready, claim) is small.

## Ideas for a Rust and TypeScript rewrite

Ranked by expected value. "Spec" items need no code import.

1. Frozen-fleet alarm and a gate inventory with a count (lesson).
2. Orchestrator-run completion checks; dependents unblock only on a merge commit verified on
   main (spec, Gas City).
3. Conflict-as-ticket, flaky retry before blame, and a pre-verified fast path in the merge
   path (spec, Gas Town).
4. Deterministic supervision: crash-loop quarantine (persisted), zombie capture,
   config-drift restart, one mandatory terminal action per session (spec, Gas City and Gas
   Town).
5. Reconciled multi-gateway view as a fold over per-gateway partitions with a monotonic
   state rank (spec, Wasteland).
6. One explainable ready-work query, gates as graph nodes, typed `discovered-from` links
   (spec, Beads).
7. Per-worker OTLP env tagged with the ticket (spec; `gascity-otel` import is allowed).
8. A differential conformance harness, old binary versus new binary on hundreds of CLI
   scenarios, as the safety gate for the rewrite itself (pattern from the Beads Rust harness,
   MIT OR Apache-2.0).
9. Scheduled pruning of skills, memory and standing instructions (lesson).
10. Plan for the rewrite to become a garbage mountain too: keep the core small and replaceable
    (lesson).
