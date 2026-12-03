# Yegge software factory: research spike

Date: 2026-12-03. Status: research only. No tickets come from this folder yet.

## Purpose

This spike reads the open-source parts of Steve Yegge's software factory. It informs a
possible rewrite of aiur and OGM. The long-term target stack is Rust and TypeScript, with
Elixir as glue only. The research read the code, not only the READMEs. Each component file
lists the source paths that it read.

## Files

| File | Content |
|---|---|
| [gastown.md](gastown.md) | Gas Town (`gt`): the first factory. Roles, daemon, Refinery merge queue. |
| [gascity.md](gascity.md) | Gas City (`gc`): the successor SDK. Packs, formulas v2, orchestrator-run checks. |
| [beads.md](beads.md) | Beads (`bd`): the graph issue tracker that all of the above use as the data plane. |
| [wasteland.md](wasteland.md) | Wasteland (`wl`): federation of separate towns through forks of one Dolt database. |
| [otel.md](otel.md) | `gastown-otel` and `gascity-otel`: the local metrics and logs stacks. |
| [essays-and-talks.md](essays-and-talks.md) | His essays and the AIE CODE talk, with a check of the lessons we were told. |
| [aiur-mapping.md](aiur-mapping.md) | Each component mapped to aiur concepts, with the ideas for a rewrite. |

## Summary

- **The lineage.** Gas Town (Jan 2026, Go) came first. Gas City (Apr 2026, Go) rewrote it as
  an SDK with zero built-in roles. Yegge now uses **Wheelhouse** (Jun 2026), which is closed
  source and builds only his game. Gas Town is not archived and its README does not say it is
  retired. Only security and dependency commits landed in November. Gas City is public, MIT
  and very active.
- **Why Gas Town died** (his words, see [essays-and-talks.md](essays-and-talks.md)): the
  model kept changing Gas Town itself instead of the product, and workers needed too much
  manual help overnight. Gas Town had only ever built itself.
- **The shared data plane is Beads on Dolt.** Every ticket, mail, merge request and agent
  identity is a bead. Every write is a Dolt commit. This gives history and federation, but
  the top open issues in Gas City are Dolt CPU cost, store bloat and version skew. The
  lesson: keep high-churn bookkeeping out of a versioned store.
- **Supervision moved from LLMs to code.** Gas Town used LLM roles (Deacon, Witness) to watch
  health. Gas City moved health patrol into deterministic Go and moved the completion check
  into a script that the orchestrator runs, not the agent.
- **Gating is light by design.** Gas Town has no human or AI approval by default. Only
  build, lint and test block a merge. Gas City makes review lanes and human gates optional
  per run. Yegge's own claim: over-fencing froze his factory with about 2,000 open tickets
  beside 20 idle agents. His later factory runs "fourteen mechanical fences".
- **Claim check.** Most of the lessons we were told hold up. Two numbers do not: "100+
  gates" is the size of his fence system in an August essay, not the cause of the freeze;
  and "46 features a week" is in no source (he gives 50 to 100 features a day). No post
  dated 2026-12-01 was found.

## Component table

Licenses come from `gh repo view` and from the `LICENSE` file in each tree.
"Import" means we may copy code. "Spec" means we copy the design and write our own code.
"Lesson" means we take only the idea.

| Component | Repo | License | Language | Maturity | Verdict |
|---|---|---|---|---|---|
| Gas Town | `gastownhall/gastown` | MIT | Go (663 non-test files) | v1.2.1 (Jun 2026). Maintenance only. Superseded. | **Lesson.** License allows import, but the code is Go, large and retired. Take the merge-queue and recovery patterns. |
| Gas City | `gastownhall/gascity` | MIT | Go, TypeScript dashboard | v1.5.1 (Oct 2026). Very active. About 1,960 open issues. | **Spec.** Use its formula, pack and orchestrator-run check model as a design spec. Do not import: Go, and it requires Dolt and `bd`. |
| Gas City packs | `gastownhall/gascity-packs` | None found | TOML, Markdown, Python | Active | **Lesson only.** No license means all rights reserved. |
| Beads | `gastownhall/beads` | MIT (Rust harness: MIT OR Apache-2.0) | Go, Python MCP, Rust test harness | v1.3.4 (Nov 2026). Very active. Storage changed 3 times. | **Spec.** Use the ready-query, typed edges, gates-as-nodes and CAS claim as a spec. The Rust differential harness may be **imported** as a pattern for refactor safety. |
| Wasteland | `gastownhall/wasteland` | MIT | Go, TypeScript/React | v0.4.0 (Mar 2026). Early. One main author. | **Spec** for the reconciled multi-machine view (computed fold over each writer's diff). Do not import: it depends on DoltHub. |
| gastown-otel | `steveyegge/gastown-otel` | None found | Shell, Compose | Frozen since Mar 2026 | **Lesson only.** No license file. |
| gascity-otel | `gastownhall/gascity-otel` | Apache-2.0 | Shell, Compose, Grafana JSON | Frozen since Mar 2026. Docs drift from code. | **Import OK.** The Compose stack and dashboards may be copied as a starting point, with the Apache-2.0 notice. |
| Wheelhouse | not public | Closed | Unknown | His current factory | **Lesson only**, from the talk. |

## Top ideas for an aiur rewrite

The full list and the aiur mapping are in [aiur-mapping.md](aiur-mapping.md).

1. **A "frozen fleet" alarm.** Alert when ready work exists and agents are idle while budget
   remains. Treat it as a gate problem, not a capacity problem. Count gates and keep the
   number small.
2. **The orchestrator decides "done", not the agent.** A script checks the evidence (merge
   commit on main, CI green). Dependents stay blocked until the merge commit is on the target
   branch.
3. **Batch-then-bisect merge queue with a flaky retry, and a pre-verified fast path.** Conflicts
   become blocking tickets, so the queue keeps moving.
4. **Deterministic supervision, judgment in agents.** Liveness, restart, crash-loop quarantine
   and config-drift restart live in plain code. Every agent session ends with one mandatory
   terminal action.
5. **Reconciled view as a fold, not a leader.** Each gateway writes only its own partition.
   The dashboard folds them with a monotonic "furthest state wins" rule and flags ties.

## Limits of this research

- Subagents read the code through `gh api`. They skimmed some large files. Each file lists
  what it did not read.
- Talk quotes come from page summaries, not from the video. They are not checked against a
  full transcript.
- `yegge.ai/essays/` (index) returned 404 and Medium returned 403.
