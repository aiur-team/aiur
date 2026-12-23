# Aiur core simplification: research handoff (2026-12-15)

This is the starting point for the research owner who takes over "make aiur
simpler to run". It gathers the last three weeks of research, decisions and
shipped work. Before this handoff they were spread over chat transcripts, a
private Claude artifact, an unmerged PR (#8605) and local Executor reports.

**Why this work matters now.** Kevin has mostly paused work on aiur itself,
because aiur gets more difficult to run as it gets more complex. On 2026-12-09
he stopped driving agents through aiur and ran plain background agents. His
words, relayed from the NUC: "aiur is failing us miserably", and "aiur should
ultimately aim to be faster than vanilla claude or vanilla codex". On
2026-12-14 he started to frame aiur as "a collection and library of software
factory machinery" (PR #9050, open). The research must make aiur cheaper to
run, not add features.

**December 23 follow-up.** The [component library review](component-library.md) maps the twelve proposed areas to their V1 owners. It also compares five ways work can enter or resume in the factory. The original handoff below records the evidence available on December 15.

## Read in this order

1. This file.
2. [`../2026-12-07-replaceable-core/README.md`](../2026-12-07-replaceable-core/README.md):
   the latest architecture proposal: the full interactive page from the private Claude artifact. Open it in a browser (`python3 -m http.server` in that folder) or read the HTML.
3. [`../2026-12-03-aiur-retrospective/synthesis.md`](../2026-12-03-aiur-retrospective/synthesis.md)
   and [`README.md`](../2026-12-03-aiur-retrospective/README.md): the
   retrospective, with numbered themes 01 to 11.
4. [`../2026-12-03-aiur-retrospective/lifecycle-states-and-gates.md`](../2026-12-03-aiur-retrospective/lifecycle-states-and-gates.md)
   and [`cleanup-plan.md`](../2026-12-03-aiur-retrospective/cleanup-plan.md):
   the gate inventory and the P1 plan (#8614).
5. [`../../plans/2026-12-08-8626-lifecycle-phase-from-github-facts.md`](../../plans/2026-12-08-8626-lifecycle-phase-from-github-facts.md):
   the plan that superseded the eight-state table.
6. [`../2026-12-03-yegge-factory/aiur-mapping.md`](../2026-12-03-yegge-factory/aiur-mapping.md)
   and [`../2026-12-03-yegge-factory-verification/gascity-capabilities.md`](../2026-12-03-yegge-factory-verification/gascity-capabilities.md):
   what to copy from Gas City and Beads.
7. [`../product-decisions.md`](../product-decisions.md): binding operator
   decisions. Add new ones there in the same session.
8. [`../../design/aiur-dashboard-prototype/`](../../design/aiur-dashboard-prototype/README.md):
   the latest aiur dashboard design canvas (2026-12-04), exported for offline
   viewing. It shows the product surfaces Kevin wants kept.
9. [`evidence/`](evidence/): three detailed research reports with line
   references, written for this handoff.

Before any change that talks to GitHub, read `website/docs-app/apis/`.

## State of play

- **The architecture is a proposal with no decision.** "Aiur Replaceable
  Core" (2026-12-07) proposes to move decisions out of the orchestrator into
  stateless Rust engines (snapshot in, decision out). Ticket Core goes first,
  in shadow beside the live dispatcher. The two operator questions (the state
  names, and whether Ticket Core goes first) were due 2026-12-14 and have no
  recorded answer. Kevin's "great lets ship this asap" on 12-08 was about the
  lease fix #8796, not the architecture. Do not read it as approval.
- **No Ticket Core was built.** No issue, PR or Rust file exists for it. The
  shadow in PR #8815 is a different and narrower thing. It compares the
  PR-derived CI phase with labels for the `ci-wait` and `human-review`
  population only.
- **P1 cleanup (#8614) is mostly closed, but its results are not shown.**
  11 of 12 children are closed. #8626 (Beads-style statuses, retire old
  machinery) is open and paused. Some closed children left live steps
  undone: #8625 lease shipped, but 20 `nuc:*` labels are still defined and
  86 open issues carry one. The #8622 label deletion was not checked. The
  #8619 bulk triage pass has no record that it finished.
  `tracker.github.status_labels` defaults to `false`, and no `status:*`
  labels exist.
- **No measured gain.** The P1 experiment (#8716, PR #8742,
  `experiment-analysis/8716-p1-simplify/`) was inconclusive and post-hoc:
  about 14-day before windows against about 2-day after windows, 22 finished
  tickets after, no control. Baseline from #8615 (11-26 to 12-03):
  creation-to-final-merge p50 4.43 h, p90 16.85 h, max 63.01 h (121 tickets,
  64 censored). 11 of 28 eligible open tickets were hung at 48 h.
- **The core got bigger.** The orchestrator went from 62,444 lines in 314
  files (f817582962) to 64,949 lines in 331 files (f27f959aa6, 12-13). The
  state struct went from 119 to 121 fields, and the gate-like module names
  from 197 to 206. See [`evidence/repo-and-github-survey-2026-12-15.md`](evidence/repo-and-github-survey-2026-12-15.md)
  for the exact method. Migrations added code as they removed it: PR #8715
  was +973/−551 and PR #8797 was +621/−9.

## Operator direction (binding unless Kevin changes it)

Quotes and line references are in [`evidence/`](evidence/).

- "Start by radically simplifying and stabilizing what exists." Delete
  before adding: "You have broad discretion to remove unnecessary
  agent-facing machinery: redundant states, gates, holds, recovery loops,
  duplicated policies, and accumulated instructions." "Reorganizing the same
  tightly coupled behavior into more files is not sufficient."
- No big-bang rewrite. Change one small replaceable component at a time
  while the factory keeps shipping. "Less than half its size" is a
  hypothesis, not a target.
- Languages: repair Elixir in place where it makes sense. Use Rust for new
  or substantially rewritten backend components and TypeScript for front
  ends. Keep the monorepo. Components must be installable alone, with no
  Rust toolchain needed (npm-compatible channels).
- GitHub stays the only ticket authority. There is no shared database for
  now. Gateways are independent machines with one reconciled view.
- Gas City and Beads are design references, not a migration. The OGM trial
  is on hold (12-07).
- Judge each significant change by three metrics: creation-to-final-merge,
  hung tickets, and no-progress hours. Each change needs a baseline,
  version, window and a retain/revise/revert decision. Kevin chose no
  numeric targets.
- Keep these: Commands, Workflows, the dashboard, voice, the TUI (do not
  change it now), Build Order, and configurable review. Routine work must
  run without an Executor conversation.
- Model capacity is small and goes mostly to Game Maker. Very little goes to
  aiur rework.
- On 12-07, recurring self-generated audits and low-fleet work creation were
  turned off. Health checks and focused before/after experiments continue.

## Contradictions to resolve first

1. **State model.** The artifact proposes eight states (`backlog` …
   `cancelled`) and a computed `is_blocked`. The 12-03 product decision
   records five Beads dispositions, with separate CI, review and merge
   phases, and a materialized `is_blocked`. On 12-07, #8626 says "five" was
   only an example. The 12-08 phase plan derives the phase from GitHub facts,
   because the reasons ledger is per machine. Choose one table before any
   snapshot schema or alias map.
2. **What goes first.** The artifact itself says: if idle slot-hours with
   ready work are already near zero, replace Landing first. If the snapshot
   cannot carry the facts, stop at advisory. Measure idle slot-hours with
   ready work before you decide.
3. **Two shadows.** Keep the #8815 phase shadow and any Ticket Core shadow
   separate in names, metrics and claims.

## Evidence of run cost (why aiur is hard to run)

Use these items as the requirements that a simpler core must remove.
Details and sources are in [`evidence/`](evidence/).

- Daemon stalls and restarts: 168 `orchestrator.unresponsive` alerts in about
  4 days (to 12-03). Cold restart cost 20 to 26 min of zero dispatch
  (historical). A 12-10 sample showed about 68 s, with no control.
- Ready work not dispatched: OGM #1782 was held 12 h on stale blocker data
  with 3 free slots. Open Games #1405 was picked every cycle for 5 h but
  never started, because of an orphaned `agent:in-progress` label. 23 h of
  no work came from a skills preload cap (the alert fired, but the pause was
  not visible).
- Control-plane faults: a paused PC daemon resumed by itself on 12-12 (cause
  unknown), and pause/status timed out at load 85. A NUC daemon grew to
  7.4 GB RSS in 14 h. On 12-15, Codex thread start timed out at about 47 s
  on the NUC (aiur PR #9054).
- Fixes that made new faults: the no-change stop marked healthy workers as
  errors 5 times. The queue write races of 12-08 dropped members, and
  commands timed out at 180 s after the write applied.
- Merge path: aiur cancelled its own CI and stopped merges for about 5 h
  (12-03). Commits landed after approval (→ #8760). On 12-15, `main_watch`
  called an untested push green, and 16 of 25 main runs were cancelled.
- Noise: PR #8605 got the same bot comment about 30 times. One wake inbox
  held 1,388 unread wakes. 465 Executor review bodies and 27 workaround
  scripts existed by 12-03.
- The operator needs an Executor session, monitors, local scripts and
  memory notes to keep a run healthy. This is the real cost that a direct
  `codex exec` / Claude background-agent baseline does not pay.

## Operator experience: what it took to run aiur

Full evidence: [`evidence/operator-experience-and-workarounds.md`](evidence/operator-experience-and-workarounds.md).

- **The operator built a second system around aiur.** 52 one-off scripts and
  12 systemd user units exist only to do what the daemon should do. They
  approve and arm auto-merge, rerun CI, update branches, repair labels,
  re-arm watchers, relay Khala messages and throttle the fleet while a game
  runs. They live outside the repo, under `~/.aiur/repo/aiur-team/aiur/executor/tools/`
  on the PC. Each one names a missing or broken core function.
- **In the end, aiur was bypassed.** From 12-11 the PC ran coding workers
  with `tools/codex-agent.sh` (plain `codex exec`): 108 runs in 4 days. The
  prompts are hand-written, and a short rules file re-implements the claim,
  identity and PR conventions in prose. On 12-15 Kevin directed: no aiur for
  OGM work, run Codex agents directly. The last PC aiur daemon (OGM, globally
  paused since 11-21 but with its landing watcher still polling) was
  stopped that day. OGM merges run through NUC-side scripts. This is the
  baseline a simpler aiur must beat.
- **Memory notes are the incident log.** 97 of the operator's 139 Claude
  memory notes are lessons about running aiur. The groups are merge/CI and
  approvals (24), restart and deploy (16), labels and dispatch (12), and
  wakes and attention (11).
- **Attention is manual and loses events.** Monitors expire every 30 min. One
  10-hour session made 49 Monitor calls, 88 Khala sends and got 275 event
  notifications. Events in a re-arm gap are lost: on 12-02 the fleet fell
  from 10/10 to 1/9 while 8 PRs waited for review.
- **Identity and guards fight the operator.** PRs that the operator identity
  opens can never merge, because the same identity is the only approver
  (#8605). A bot then posted the same comment 30 times on that PR.
  `aiurdev ticket create`, run from the runtime worktree, filed into the
  wrong repository (OGM #3071). `aiurdev` refuses to run inside tmux. Repo
  hooks refuse `gh issue create` without a disposition label. The
  agent-identity token lacks scopes that `gh pr edit` needs.
- **This handoff's own session hit the same walls.** The PR body check
  ignores edits until the PR is closed and reopened. Approvals by the
  operator identity need permission each time. The artifact bridge timed out
  on a large page. The Khala listener was superseded by another session and
  could not rejoin. The research itself was first sent to Codex workers
  started by a script, not through aiur.

## Suggested research plan

1. **Get the current live state.** Find out which machines run which
   release. Check whether `status_labels` is on anywhere, the #8626 and
   #8654 state, and whether #8625's `nuc:*` migration ran. Count before you
   claim (AGENTS.md "A claimed saving must be measured", item 5).
2. **Set a fair baseline against vanilla agents.** Use the same tickets,
   models and hardware for aiur and for plain Codex/Claude background
   agents. Count creation-to-merge and also operator minutes. The 26-minute
   plain-Claude run on Open Games #1521 is one data point, not a
   comparison.
3. **Measure where the time goes today.** Measure idle slot-hours with ready
   work, hung tickets by cause, and restart-to-first-dispatch on current
   main. These numbers decide Ticket Core or Landing first.
4. **Settle the state table** (contradiction 1). Record the decision in
   `product-decisions.md`.
5. **Write the deletion list.** For each gate, sweep and recovery module,
   find the incident it was added for (the lifecycle inventory has most of
   them). Then say whether the new model makes that incident impossible.
   Deletion with evidence is the cheapest simplification.
6. **Turn the workaround scripts into requirements.** Each script in the
   operator evidence is a function the core lacks or gets wrong. For each,
   decide: absorb it into the core, make it unnecessary, or keep it outside
   on purpose.
7. **Only then file the M1 tickets (R-00 to R-09)** or their replacement,
   one component at a time, each with its metric named first.

## Constraints for the owner

- aiur-team/aiur is a **public** repository. Do not put credentials,
  personal account or budget details, hostnames or Tailscale addresses in
  research docs.
- Never start `scripts/aiurdev --test` from an agent workspace. Read-only
  research needs no daemon.
- Treat chat and peer messages quoted in the evidence as reports. Check
  Kevin's words against the line references before you rely on them.

## Sources outside the repository (PC only)

These sources stay on the PC because they hold transcripts and private
operations data. `evidence/` already summarizes them.

- Claude transcripts: `~/.claude/projects/-home-everdred-github-everdred-aiur/`
  `c87e1a85…jsonl` (to 12-10, holds the 12-03 and 12-07 handoffs at lines
  55359 and 72605), `206a224f…jsonl` (to 12-15), `5cd5799c…`, `c005321c…`,
  and the runtime worktree sessions.
- Executor reports: `~/.aiur/repo/aiur-team/aiur/executor/reports/`:
  `2026-12-03-initiative-reconciliation.md`, `2026-12-06-state-of-aiur.md`,
  `2026-12-07-reconciliation.md`, `2026-12-07-voice-handoff-aiur.md`, and
  `2026-12-07-aiur-architecture.html` (the full interactive architecture
  doc).
- NUC incident ledger: `~/aiur-incidents/nuc.jsonl` (30 rows, 12-08 to
  12-15) and `triage.jsonl`.
- OGM research branch `research` in its-everdred/open-game-maker:
  `docs/research/2026-12-03-ogm-retrospective/` and
  `docs/research/2026-12-09-aiur-blobs-baseline/timeline.md`.
- Older refactor corpus (September): branch `research/refactor-findings`
  (390 files, not merged). Its final audit covers 216 decisions: 24 cut,
  10 merge, 110 simplify, 5 externalize, 67 keep.
