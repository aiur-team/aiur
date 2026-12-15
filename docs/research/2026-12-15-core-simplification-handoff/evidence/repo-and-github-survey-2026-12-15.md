# Aiur core-simplification research survey

Report: [findings.md](~/.aiur/tmp/codex-ir-repo-survey/findings.md).

Snapshot: 2026-12-15 12:41 UTC. Repository evidence is fetched `origin/main` at `f27f959aa6d18894c2b08488230acee507684794` (2026-12-13); GitHub issue and label reads are current to this survey. The December 7 proposal is taken from the supplied brief; I did not find the “Aiur Replaceable Core” document itself in `origin/main` or the searched issue/PR text.

- The P1 lifecycle epic remains open. Eleven of its 12 numbered mechanism children are closed; the remaining child, [aiur-team/aiur#8626](https://github.com/aiur-team/aiur/issues/8626), is open and paused. Closed tickets do not establish that their migrations ran.
- [aiur-team/aiur#8625](https://github.com/aiur-team/aiur/issues/8625) shipped a GitHub-ref machine lease, but its workpad leaves the live migration and label deletion for after deployment. GitHub currently has **20 `nuc:*` label definitions and 86 open issues with at least one**. [aiur-team/aiur#8622](https://github.com/aiur-team/aiur/issues/8622) similarly closed with repository-label removal unchecked.
- The eight-state proposal was replaced by Beads-style statuses. Reading, optional dual-writing, mapping and a **PR-phase shadow** have shipped; status-label write authority and the removal of old lifecycle repair machinery have not. This shadow is not evidence of the proposed Rust Ticket Core.
- The orchestrator directory grew from **62,444 lines / 314 files** at `f817582962` to **64,949 / 331** on current main. The earlier file-splitting program reduced oversized files but did not shrink the tree.

## Roadmap and current status

Dates below are GitHub `updatedAt`, UTC; CLOSED means GitHub's state, not independent acceptance of every checkbox. The numbered mechanism children are 1–6, 7 ([aiur-team/aiur#8606](https://github.com/aiur-team/aiur/issues/8606)), and 8–12.

| Issue | Work | State | Last activity |
|---|---|---|---|
| [aiur-team/aiur#8614](https://github.com/aiur-team/aiur/issues/8614) | P1 lifecycle epic | OPEN | Dec 8 |
| [aiur-team/aiur#8615](https://github.com/aiur-team/aiur/issues/8615) | Delivery-speed metrics | CLOSED | Dec 3 |
| [aiur-team/aiur#8556](https://github.com/aiur-team/aiur/issues/8556) | Downtime and fleet-pause metrics | CLOSED | Dec 3 |
| [aiur-team/aiur#8616](https://github.com/aiur-team/aiur/issues/8616) | Finish on final merge | CLOSED | Dec 3 |
| [aiur-team/aiur#8617](https://github.com/aiur-team/aiur/issues/8617) | Clean lifecycle labels on closed issues | CLOSED | Dec 4 |
| [aiur-team/aiur#8618](https://github.com/aiur-team/aiur/issues/8618) | Retire body-fix label and lint handoff refusal | CLOSED | Dec 3 |
| [aiur-team/aiur#8619](https://github.com/aiur-team/aiur/issues/8619) | Ready intake and parked-backlog triage | CLOSED | Dec 3 |
| [aiur-team/aiur#8620](https://github.com/aiur-team/aiur/issues/8620) | Named wait reason, owner and release | CLOSED | Dec 3 |
| [aiur-team/aiur#8621](https://github.com/aiur-team/aiur/issues/8621) | Paused-slot release and hold expiry | CLOSED | Dec 3 |
| [aiur-team/aiur#8606](https://github.com/aiur-team/aiur/issues/8606) | Dependency check on all dispatch paths | CLOSED | Dec 3 |
| [aiur-team/aiur#8622](https://github.com/aiur-team/aiur/issues/8622) | Delete unused/duplicate lifecycle labels | CLOSED | Dec 3 |
| [aiur-team/aiur#8623](https://github.com/aiur-team/aiur/issues/8623) | Legal-transition table | CLOSED | Dec 4 |
| [aiur-team/aiur#8624](https://github.com/aiur-team/aiur/issues/8624) | Move wait reasons to ticket ledger | CLOSED | Dec 4 |
| [aiur-team/aiur#8625](https://github.com/aiur-team/aiur/issues/8625) | Machine lease and `nuc:*` replacement | CLOSED | Dec 9 |
| [aiur-team/aiur#8626](https://github.com/aiur-team/aiur/issues/8626) | Beads statuses and removal of obsolete machinery | OPEN, paused | Dec 12 |
| [aiur-team/aiur#8760](https://github.com/aiur-team/aiur/issues/8760) | Invalidate stale approvals; added later | CLOSED | Dec 8 |

The epic also names existing defects [aiur-team/aiur#8570](https://github.com/aiur-team/aiur/issues/8570), [aiur-team/aiur#6116](https://github.com/aiur-team/aiur/issues/6116), [aiur-team/aiur#6090](https://github.com/aiur-team/aiur/issues/6090), and [aiur-team/aiur#6336](https://github.com/aiur-team/aiur/issues/6336): all closed; last activity Dec 4 for #8570 and Dec 3 for the others.

The #8619 workpad says intake and the backlog list shipped, but the **live bulk disposition pass** required Executor tracker authority; no completion is recorded there. The #8625 lease has a 30-minute TTL, CAS reclaim, and a one-release `nuc:*` compatibility read; its post-deploy migration was unchecked. Definition counts alone do not prove usage, hence the separate 86-issue census.

The #8615 baseline covers Nov 26–Dec 3: creation to final merge p50 **4.43 h**, p90 **16.85 h**, max **63.01 h** for 121 completed tickets; 64 open tickets were censored. **11 of 28** eligible open tickets were hung at 48 h. Coverage was partial, with 83 contradictory or truncated histories excluded. No later retain/revise/revert comparison was established in this survey.

### What reached main since December 7

- Lease: [aiur-team/aiur#8774](https://github.com/aiur-team/aiur/pull/8774) on Dec 8; own-lease readability [aiur-team/aiur#8803](https://github.com/aiur-team/aiur/pull/8803) on Dec 8.
- Lifecycle: per-state capacity caps removed in [aiur-team/aiur#8793](https://github.com/aiur-team/aiur/pull/8793), debug recipe updated in [aiur-team/aiur#8795](https://github.com/aiur-team/aiur/pull/8795), optional Beads-status writes in [aiur-team/aiur#8797](https://github.com/aiur-team/aiur/pull/8797), and PR-fact phase shadow in [aiur-team/aiur#8815](https://github.com/aiur-team/aiur/pull/8815), all Dec 8. Mapping coverage [aiur-team/aiur#8860](https://github.com/aiur-team/aiur/pull/8860) and the revised rollout plan [aiur-team/aiur#8823](https://github.com/aiur-team/aiur/pull/8823) landed Dec 9; persistent-mismatch tagging [aiur-team/aiur#8912](https://github.com/aiur-team/aiur/pull/8912) landed Dec 10; empty/interrupted-poll resets [aiur-team/aiur#9014](https://github.com/aiur-team/aiur/pull/9014) and [aiur-team/aiur#9016](https://github.com/aiur-team/aiur/pull/9016) landed Dec 13.
- #8626's Dec 12 workpad says C3 must combine status-based poll selection and derived-phase reads, C4 must write only status labels, and D must remove repair passes. Its revised plan derives the phase from GitHub facts because the per-machine reasons ledger cannot be fleet-wide authority. It calls for enabling `tracker.github.status_labels` on the PC and about a week of mismatch data first. Main's schema defaults the flag to `false` and limits it to single-project mode; the GitHub label list currently has **no `status:*` definitions**. I did not inspect a running daemon's configuration.
- Stale approvals: [aiur-team/aiur#8782](https://github.com/aiur-team/aiur/pull/8782) merged Dec 8 for #8760.

[aiur-team/aiur#8294](https://github.com/aiur-team/aiur/issues/8294), native Workflows, is OPEN, last updated Dec 8. Engine-core [aiur-team/aiur#8298](https://github.com/aiur-team/aiur/issues/8298) closed Dec 1; first request-ladder workflow [aiur-team/aiur#8761](https://github.com/aiur-team/aiur/issues/8761) and review-choice research [aiur-team/aiur#8762](https://github.com/aiur-team/aiur/issues/8762) closed Dec 8. Since Dec 7, main gained the ladder [aiur-team/aiur#8783](https://github.com/aiur-team/aiur/pull/8783), worker/stage dispatch [aiur-team/aiur#8867](https://github.com/aiur-team/aiur/pull/8867), open-parent stage readiness [aiur-team/aiur#8874](https://github.com/aiur-team/aiur/pull/8874), backend/model routing [aiur-team/aiur#8877](https://github.com/aiur-team/aiur/pull/8877), review choice [aiur-team/aiur#8878](https://github.com/aiur-team/aiur/pull/8878), gate context [aiur-team/aiur#8879](https://github.com/aiur-team/aiur/pull/8879), and stage markers [aiur-team/aiur#8925](https://github.com/aiur-team/aiur/pull/8925). The engine is TypeScript under `src/priv/workflow_engine` with Elixir host integration.

GitHub issue/PR searches covered “Ticket Core”, `TicketCore`, `ticket_core`, “shadow”, “ready set”, “transition table”, “native policy”, “landing policy”, “Rust lifecycle” and “policy engine”. No explicitly named Ticket Core or Replaceable Core item surfaced. #8623/#8655 are the existing transition table, and #8815 is the narrower phase shadow. `src/native/local_merge_policy.rs` is a real Rust local-merge decision engine, but it predates the proposal: [aiur-team/aiur#8438](https://github.com/aiur-team/aiur/pull/8438), Dec 1. Search and naming limits prevent proving that no differently named work exists.

## Complexity census

| Measure | `f817582962` | `f27f959aa6` | Method and scope |
|---|---:|---:|---|
| Orchestrator files / physical lines | 314 / 62,444 | 331 / 64,949 | Tracked files under `src/lib/aiur/orchestrator/`, Git blobs, newline count. Excludes sibling `orchestrator.ex`. |
| `Aiur.Orchestrator.State` fields | 119 | 121 | Count top-level entries in `defstruct`, not keys nested in defaults. |
| Matching control/recovery module names | 197 | 206 | `defmodule` names anywhere under `src/lib/aiur/` matching `Gate|Guard|Hold|Sweep|Recover|Reconcil|Fence|Watchdog`, case-insensitive; 38 → 42 are in the orchestrator directory. This explicit scope may differ from the earlier ~203 count. |
| Rust source files | — | 12 | Tracked `*.rs` in the repository: 7 under `src/native`, 4 under `src/lib/aiur`, 1 under `packages/elixir/voice_converse`; 6 have `policy` in the filename. No Ticket Core Rust file surfaced. |
| Config paths | — | 423 | `scripts/check-config-docs.py`'s schema traversal: 395 workflow plus 28 machine paths, including its known map subkeys; not directly comparable with the earlier ~406 without the same counting method. |
| Declared environment names | 108 | 109 | Count declaration entries in `src/lib/aiur/env/schema.ex`; includes ambient and launcher-managed names and does not census every shell script. |
| Repository label definitions | — | 202 | `gh label list --limit 1000`: 29 `agent:*`, 20 `nuc:*`, zero `status:*`. Definitions are not issue attachments. |

An OR search over all 20 `nuc:*` labels returned **86 distinct open issues**, `incomplete_results: false`, during this survey. It did not inspect other repositories. The old **168 unresponsive alerts / four days** and **20–26-minute restart** figures were not remeasured. The Dec 10 [MPG-701 evidence](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/docs/research/MPG-701-evidence.md) records one uncontrolled Dec 9 handoff with `cold_poll=67,558 ms`; this is a different build and observation, not a fleet-wide replacement estimate.

## Earlier refactor research

- `research/refactor-findings` points to `395f8390107a499d7027e3d21fc5b643e2734ede`; `research/refactor-p2p3-triage-part-1` points to `6adeba3ae2e182553412351d91a045905975b8ee`. Neither tip is an ancestor of current main. The existing `research` worktree and its untracked `refactor-census-ed742/` were read only.
- The findings branch has 390 paths under `docs/research/refactor-2026-09-26/`; main has 43, only 6 with the same path names. The full corpus was not merged wholesale. [aiur-team/aiur#2921](https://github.com/aiur-team/aiur/pull/2921) explicitly kept research on its branch; selected implementation and acceptance records subsequently landed on main.
- The branch's [final research audit](https://github.com/aiur-team/aiur/blob/research/refactor-findings/docs/research/refactor-2026-09-26/synthesis/final-research-audit.md) covers 216 frozen feature decisions: 24 cut, 10 merge, 110 simplify, 5 externalize, 67 keep. Its 51 candidate files / 17,944 gross lines are **conditional footprint, not net savings**. A 36-boundary dependency knot made package splits conditional on real behavior-preserving seams and measured benefit.
- The audit reconciled 1,033 source IDs to 986 findings. The 889 P2/P3 findings received static triage, but 192 mechanisms remained unknown and runtime incidence was not proven. The separate part-1 branch completed 297/297 of its assigned static findings and explicitly required reconciliation and current-main checks. Historical idle-gap data did not support assigning a cause to every gap.
- On main, the Dec 10 U-units acceptance report recorded 29 of 31 members merged and awaited integrated acceptance; [aiur-team/aiur#3498](https://github.com/aiur-team/aiur/issues/3498) and [aiur-team/aiur#3499](https://github.com/aiur-team/aiur/issues/3499) remain open. The later U8 closeout reports zero **ordinary** files above 500 lines at its pinned tree, with 26 skill/vendor and 7 lockfile exemptions. Its own source census grew from 259,538 to 476,372 lines over the stated release interval; splitting files is not a net reduction claim.

The separate `docs/aiur-retrospective` branch contains `docs/research/2026-12-03-aiur-retrospective/`, including the synthesis, cleanup plan and lifecycle inventory linked from #8614; that folder is not on main. Its Dec 3 synthesis records Kevin's direction: prioritize OGM delivery, keep current components working, avoid a full rewrite or big cutover, and carve small replaceable components. Later #8614 comments make Gas City/Beads the reference unless GitHub authority or a verified defect requires deviation.

## Changed `docs/research/` files since November 15

`git log origin/main --since='2026-11-15 00:00:00 -0800' --name-status -- docs/research/` yields **51 distinct paths**. Paths below are relative to `docs/research/`; `A` means added in the window, `M` modified, `A/M` both. Braces enumerate filenames, not omitted files. The complete raw log and path list are in the scratch directory.

- `2026-11-29-module-boundaries.md` (A): audits module replacement seams; extract scheduling policy over a snapshot before moving the orchestrator's process ownership and effects.
- `2026-11-29-native-workflow-interoperability.md` (A): proposes a provider-neutral versioned YAML/JSON workflow graph, with Aiur-owned state and bounded Claude/Codex adapters.
- `first-general-workflows.md` (A): recommends delivery, outcome review, feature intake and experiments as the first reusable workflows.
- `2026-12-03-yegge-factory/README.md` (A): source-based Gas Town/City, Beads and Wasteland survey; use designs as a spec, not Dolt as a bus.
- `2026-12-03-yegge-factory/aiur-mapping.md` (A): maps ready queries, typed dependencies, deterministic supervision, merge checks and gateway reconciliation onto Aiur.
- `2026-12-03-yegge-factory/beads.md` (A): tracker statuses, ready graph, claims and storage tradeoffs.
- `2026-12-03-yegge-factory/gascity.md` (A): packs, formulas, orchestrator-owned checks and deterministic supervision.
- `2026-12-03-yegge-factory/gastown.md` (A): predecessor roles, daemon and Refinery queue.
- `2026-12-03-yegge-factory/wasteland.md` (A): federation and reconciled views, with trust and Dolt caveats.
- `2026-12-03-yegge-factory/otel.md` (A): metrics/logging stacks and attribution ideas.
- `2026-12-03-yegge-factory/essays-and-talks.md` (A): checks Yegge claims and flags unsupported figures and inaccessible sources.
- `product-decisions.md` (A/M): durable operator direction; entries are summarized below.
- `MPG-101.md` (M): GitHub-ref compare-and-set ownership experiment and results.
- `MPG-107.md` (M): dry-run/apply migration of old machine-label prefixes to GitHub ownership records.
- `MPG-109-evidence.md` (M) and `MPG-701-evidence.md` (A): two-daemon and multi-project/gateway acceptance evidence; the live two-machine scenarios were not run in the Dec 10 report.
- `MPG-301.md` (M) and `MPG-301-inventory.md` (M): one BEAM per machine with project-scoped processes, and the expanded singleton inventory.
- `multi-gateway/intent.md` (A): independent machines, GitHub ownership and one reconciled view; no leader or shared database required by the decision.
- `multi-gateway/proof-captures.md` (A) and `multi-gateway/evidence/MPG-210-live-run.md` (M): capture contracts and the two-gateway proof; the Dec 10 live gateway checks remain not run.
- `multi-gateway/evidence/proof-gateways-2026-12-10T17-41-21.951Z-bef284a3-dcc8-4407-85ae-a65b61524fae.md` (A) and `multi-gateway/evidence/proof-ownership-2026-12-10T17-41-19.919Z-17857cb9-0c23-45b8-9fdd-6a122e1e7f5e.md` (A): captured proof reports, scoped to what was actually available on the PC.
- `experiments/x7/{arm-dry-run-2026-10-14.json,arm-dry-run-2026-10-14.md,arm-dry-run-2026-11-26.md,arm-setup.md,baseline-2026-10-09/baseline.json.gz,feature-line.json,registration.md}` (all A): optimistic-start experiment registration, assignment dry runs, frozen baseline and merge timestamp. The specs are drafts with no enrolled queues; the 27-observation baseline is summary-only, and the full analyst registration is not claimed complete.
- `2026-12-02-u8-acceptance.md` (A/M): size and independent-consumer acceptance, with live CLI/TUI/dashboard/device smoke still pending in the recorded recheck.
- `refactor-2026-09-26/synthesis/{STATUS.md,u-units-acceptance.md,u8-close-6fc90d6b7.md}` (M, A, A): partial U-unit acceptance and the pinned U8 size-ledger closeout; integrated acceptance remains open.
- `aiur-mobile-and-platform/acceptance/MP-R1/{README.md,census-output.md,checker-output.md,core-output.md,fixtures-output.md,members.md,web-output.md}` (all A): MP-R1 component-boundary acceptance evidence and outputs; a separate GitHub-access package was a no-go at that check.
- `aiur-mobile-and-platform/bucket-1-refactor/MP-R1/github-access/promotion-record.md` (A): Nov 26 no-go for physical GitHub-access package promotion.
- `aiur-mobile-and-platform/bucket-1-refactor/MP-R5/{acceptance.md,package-promotion-record.md}` (A, A/M): voice acceptance and optional ElevenLabs source-package promotion; the two-post-merge-release criterion still needed rechecking in the record.
- `aiur-mobile-and-platform/bucket-1-refactor/MP-R6/acceptance.md` (A): automated member recheck; live Executor surface checks remained pending.
- `aiur-mobile-and-platform/bucket-1-refactor/MP-R7/{acceptance.md,chunks.md,plan.md}` (A, M, M): harness boundary and adapter acceptance; physical adapter move deferred, foreground smoke pending.
- `aiur-mobile-and-platform/bucket-2-platform/MP-E3/MP-E3-C3-T01-findings.md` (A): Codex TUI read spike recommends tailing the hook-provided rollout transcript.
- `aiur-mobile-and-platform/bucket-2-platform/MP-E3/tickets/MP-E3-C7-T02.md` (M): Executor-conversation docs/skills ticket, including privacy and opt-in scope.
- `aiur-mobile-and-platform/contracts/voice-session.md` (M): implemented dictation join and target contract for voice surfaces.

## Product decisions recorded in the last month

The complete [product decision record](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/docs/research/product-decisions.md) has an undated initiative-effort-shares entry added in the Dec 13 change: ready projects share slots by relative weight, with spare capacity flowing elsewhere. Dec 12: Aiur supplies OGM's shared Activity list, Kanban, timeline, Build Order and ticket detail; OGM supplies its theme and authorized actions.

Dec 3: DecisionStore-down handoffs remain fail-closed and retry after recovery; lifecycle follows Gas City/Beads with GitHub authority and separate CI/review/merge phases; final merge finishes the ticket and moves outcome checks to follow-up; eligible new tickets are ready by default, with one parked-backlog triage; operator holds default to a renewable 24-hour expiry.

Dec 2: gateways are independent with a reconciled view and GitHub ownership, while stale peers show age; the gateway card shows remote agents and queues. Public packages publish at most daily, separately from CLI releases. Agent review/auto-merge and exact-head pre-PR lint are the recorded policies, with low-risk review exemptions and human review for sensitive changes. The NUC may host signed webhook ingress, webhook failure must alert, and polling is a backstop.

The same Dec 2 entries defer a shared Postgres store, allow completion of existing Elixir gateway modules, require an operator token for `aiur set`, restrict worker egress to configured model origins, put Workflows and Gateways inside Build, remove duplicate Alerts/Report pages, moot empty Commands, and update the old #2975 docs example rather than retire it.

## Open simplification issues created since November 15

Title searches for remove, retire, simplify, simplification, delete, cleanup, consolidate and related forms, plus the `cleanup`, `refactor`, and `build-lane:refactor-units` labels, found these substantive matches. The label queries returned no open issues in the date window. Search matches concerning a **deleted ownership ref**, **usage-ledger retirement**, and the unrelated ticket-consolidation feature are not simplification proposals.

| Issue | Title | Last activity |
|---|---|---|
| [aiur-team/aiur#8614](https://github.com/aiur-team/aiur/issues/8614) | Simplify and stabilize the ticket lifecycle | Dec 8 |
| [aiur-team/aiur#8626](https://github.com/aiur-team/aiur/issues/8626) | Collapse lifecycle to Beads-style statuses and retire obsolete state machinery | Dec 12 |
| [aiur-team/aiur#8654](https://github.com/aiur-team/aiur/issues/8654) | Remove contradictory-label repair after a clean rollout | Dec 4 |

#8654 asks for at least 14 days after actual deployment with zero refused transitions and contradictory writes; its Dec 17 date was conditional on a Dec 3 deployment. Related [aiur-team/aiur#8753](https://github.com/aiur-team/aiur/issues/8753), a proposed additional repair pass, is CLOSED as not planned.

No daemon was started, no test suite or live TUI was run, and no deployment, current fleet configuration, cross-repository label census, or post-change experiment result was verified. No PR was created and no GitHub write was made. The detached survey worktree was removed.
