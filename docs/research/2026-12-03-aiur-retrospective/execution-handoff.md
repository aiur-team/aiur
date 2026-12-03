# Aiur and Open Game Maker execution handoff

**To:** the Aiur Executor and the Open Game Maker (OGM) Executor
**From:** the operator
**Discussion:** 2026-12-02 (Pacific time)

This is the operator's current direction after the discussion of the Aiur, OGM, Open Games and Gas City/Beads retrospectives. Where it differs from the recommendations in [voice-handoff.md](voice-handoff.md), this document wins. It is recorded verbatim in substance; the decision log entry is in [product-decisions.md](../product-decisions.md).

The goal: deliver working games and features faster, with fewer stuck tickets and less intervention. The operator likes much of Aiur and will keep improving it. First, radically simplify and stabilize what exists. In parallel, find out whether Gas City and Beads could speed up OGM and Open Games, including through a temporary wholesale switch.

## 1. Ownership and coordination

- **Aiur Executor** owns Aiur's simplification: ticket lifecycle, dispatch and recovery, review automation, dashboard and Commands usability, Experiments, and the ongoing optimization process.
- **OGM Executor** owns OGM and Open Games changes: the urgent shared-core work, the game build and publish pipeline, and mapping the real integration between OGM and Aiur.
- **Both** coordinate the Gas City/Beads research spike, measurements, integration requirements and rollout decisions. Each shared task has one lead, and related work is linked across repositories. Coordination continues through Khala: findings, blockers, experiment results and changes that affect the other project.
- The Aiur Executor passes all relevant OGM and Open Games context to the OGM Executor. The OGM Executor turns it into work in the right repository and reports orchestration problems back. No competing versions of the same plan; no duplicate filing of the same problem.

## 2. Capacity and priority

Plan for about one third of agent capacity on Aiur improvements and two thirds on OGM and Open Games, including research, review, retries and optimization overhead. A count of merged tickets alone is not a useful capacity measure.

- **P0:** restore progress when a repository is actively blocked, with the smallest effective repair. A small bug is not P0 just because it is easy.
- **P1:** this simplification and stabilization initiative. It gets protected attention so new work does not push it aside.
- **Below P1:** work that cuts implementation and merge time comes before more features, ordered by likely delivery benefit. Rust migration has no priority of its own.

The Executors may propose a P2/P3 arrangement for the rest. Productivity improvements generally come before feature expansion, and repeated P0 incidents feed a durable P1 fix instead of a stream of patches. The initiative has an owner, linked tickets, measurable outcomes and visible progress; it reuses the existing feature grouping and Build Order where suitable. If it stops moving, it shows as stalled or deliberately deferred.

## 3. A concise assessment tied to the evidence

Start with a short assessment of the core failure mechanisms and a sequence of small cleanup tickets, using the existing research (no new broad retrospective first).

| Problem | Evidence | Initial direction |
| --- | --- | --- |
| Finished work stays active | About 5,700 ticket-hours after final merges; more than 1,000 wasted agent turns across games and core ([OGM ops](https://github.com/its-everdred/open-game-maker/blob/research/docs/research/2026-12-03-ogm-retrospective/ops.md)) | Reconcile completion against evidence; release unneeded worker capacity |
| Ready work cannot dispatch | Core had 69.6 fleet-hours with zero workers while work was ready; much time behind gates and holds ([OGM ops](https://github.com/its-everdred/open-game-maker/blob/research/docs/research/2026-12-03-ogm-retrospective/ops.md)) | Remove unneeded blockers; make the remaining waits explainable and recoverable |
| Lifecycle complexity makes invalid combinations | 27 agent lifecycle labels plus a parallel 20-label machine family, with transitions spread across several mechanisms ([05-gates-labels-and-state.md](05-gates-labels-and-state.md)) | Define a much smaller lifecycle, separate from waiting reasons and machine ownership |
| Supervision dies with conversations | About 190 hours without hourly audits when session-bound duties died ([OGM ops](https://github.com/its-everdred/open-game-maker/blob/research/docs/research/2026-12-03-ogm-retrospective/ops.md)) | Put persistent duties under independent supervision; give agents bounded judgment tasks |
| CI, deployment and runtime disagree | Core: 21% failed CI runs, 34-minute median green main run, repeated production failures the checks missed ([OGM core](https://github.com/its-everdred/open-game-maker/blob/research/docs/research/2026-12-03-ogm-retrospective/core.md)) | Fix recurring failures; verify the real delivery path |
| Core updates obstruct game work | More than a quarter of Open Games merges were core bumps; shared lock holds near 90 minutes ([voice-handoff.md](voice-handoff.md)) | Urgently remove unneeded core copying, rebuild and publish churn |

These numbers cover different windows. Establish a current baseline; do not add ticket-hours, fleet-hours and outage hours together. The 276 modules with gate or recovery names are not 276 independent gates.

For each proposed ticket: the observed problem, the evidence, the smallest useful change, the mechanism removed or consolidated, and the outcome to measure. Check existing issues and plans first.

## 4. Radical simplification with a clear product boundary

Broad discretion to remove unneeded agent-facing machinery: redundant states, gates, holds, recovery loops, duplicated policies and accumulated instructions. Preserve the experience the operator actually uses; changes should mostly show as faster work, fewer interruptions, fewer stuck tickets and more reliable delivery. Material changes to user-facing capabilities go through the existing review flow before removal. Prefer deletion and consolidation; check whether a new mechanism is needed before adding one. Spreading the same tightly coupled behaviour over more files is not enough.

"Aiur could be half the code" is a hypothesis, not a finding or a target. Do not optimize for line count or treat it as authority for a full rewrite.

**Ticket states and gates.** Reduce the lifecycle to the smallest useful set (the retrospective suggested about eight; no exact count is agreed). Represent waiting reasons, retry details, machine ownership and other attributes separately. Produce a before-and-after mapping. Consolidate the definition of legal transitions and who applies them. Completion follows the ticket's acceptance and merge evidence: an intermediate review-round PR does not finish a ticket, and finished work must not keep using turns or slots because of an old label. Audit gates; remove or downgrade low-value ones. Each remaining blocking condition says what is blocked, why, who owns resolution and how it is rechecked. Temporary holds need a release condition or expiry. Keep explicit user requirements.

**Language and sequencing.** Improve existing Elixir in place where that is the sensible repair. Use Rust for new standalone backend components and for components that need substantial rewriting; TypeScript for front ends. Do not choose a large Rust extraction before understanding what remains after cleanup; the ticket lifecycle and GitHub sync are candidates, not decisions. Ship small improvements, with no disruptive cutover.

## 5. Measure success; make Experiments operational

Primary success criteria:

1. Less time from ticket creation to the final PR merge.
2. Fewer hung tickets.
3. Less time with tickets making no meaningful progress.

Supporting measures: crashes, blocked capacity, review rounds, manual interventions, API use, regressions and delivery quality.

The Aiur Executor finds the existing Experiments request, tickets, implementation and deployment status, and extends that (no parallel system). Automated before-and-after evaluation is a standing requirement for significant orchestration changes. Agree metric definitions first; show the window and workload; include long-tail cycle time; separate real inactivity from deliberate deferral or legitimate waits; measure multi-PR tickets consistently. Relabeling stalled work or closing it early is not an improvement. Each significant change has a hypothesis, baseline, deployed version, comparison period, result and a retain/revise/revert decision; inconclusive results are reported as such. No numeric targets, stall thresholds or fixed windows are chosen yet; propose practical ones from the baseline. The OGM Executor contributes matching game-development measurements.

## 6. Close the continuous optimization loop

Find the operator's earlier request for ongoing optimization (in an Aiur conversation or the OGM Khala conversation) and determine what was proposed, ticketed, implemented and running. Hourly meta reports often described serious problems without turning them into improvements; more reports alone do not satisfy this.

Loop: collect cycle-time and stalled-work evidence → identify the largest recurring, addressable delays → consolidate incidents into existing root-cause work or a focused ticket → prioritize and implement a small improvement → measure → retain, revise or revert, and retire obsolete workarounds. It runs without the operator asking and without one Executor conversation staying alive; routine collection is mechanical, and agents do bounded analysis and judgment, at a low-noise cadence, within the Aiur allocation. Track whether each problem got a fix and improved.

## 7. The Executor is optional; participation is preserved

Routine work advances without an Executor conversation running. The Executor stays useful for collaboration, prioritization, investigation and escalation. Find and carry forward the existing work on: provider-independent workflows; separating agent review from human review; configurable severity thresholds for review findings that must be fixed before autonomous merge. Automated review and fixing run on durable workflow state, with explicit failure handling and escalation. PRs do not wait for the Executor or the operator by default. Reviewer count, severity defaults, iteration limits and provider quorum stay configuration choices; conversation examples are not mandatory process. The operator keeps the ability to inspect and enter individual agent conversations. Leave the TUI and its current integration alone for now.

## 8. A small set of controls against returning bloat

- Mechanically enforce component boundaries and permitted dependency directions.
- One canonical inventory of states and gates; additions need a reason and a check of existing mechanisms.
- Fix recurring failures in the responsible mechanism, with meaningful regression coverage.
- Observe dependency cycles, coupling, configuration growth, and state/gate growth.
- Deletion, consolidation and retirement of stale instructions are part of ongoing optimization.

Keep enforced invariants few and understandable; most trends prompt visibility and investigation, not another blocking approval. Arbitrary file-size limits do not replace architectural quality. Study Gas City and Beads when redesigning an equivalent mechanism and adopt a better design where it is better; evaluate specific boundaries and lessons, not the whole architecture.

## 9. External modularity inside the Aiur monorepo

Aiur becomes a set of independently useful components that also work together: someone can adopt event listeners, ticket lifecycle, Commands, conversations, the dashboard or Experiments alone. Keep the Aiur monorepo (Khala can stay separate); independent use does not need separate repos or services. Inventory which components are externally usable and which are only separated internally. Justified extractions or rewrites get a public interface, minimal dependencies, independent install and test, and a realistic standalone use. Separate generic engine operations from workflow definitions and project policy; find which workflows still depend on a conversation following instructions. This is a direction for useful changes, not a prerequisite for finishing stabilization.

**Distribution.** Rust components must be usable without Cargo or a Rust toolchain: start with npm-compatible distribution (npm, pnpm, Yarn, Bun) and keep existing channels. Inventory existing packaging and releases first, reuse shared release machinery, verify real platform and package-manager support, and do not start a broad new distribution program now.

## 10. Keep GitHub; stage Aiur releases by workload

GitHub stays Aiur's authoritative tracker and coordination basis. Cleanup does not depend on a new central database or cross-machine database sync. Reduce unneeded API traffic and repeated reads; local caches may help, without silently changing ownership or creating competing ticket authorities. Test new Aiur builds on Aiur's own development fleet first; keep OGM and Open Games on a known working release until results support promotion (a workload decision, not a specific machine). Track what each fleet runs and keep a practical rollback path. Show improved behaviour under real work before promoting to the game fleets.

## 11. OGM Executor: urgently remove core update churn

Urgent, and not waiting on Aiur stabilization or a Gas City decision. Verify how games consume core (runtime code, bundled packages, build-time dependencies, host services, and the triggers that create bump PRs or republish games). Then implement a shared, versioned core where technically right: games use a compatible, explicitly selected core runtime without copying every change; game logic, content and assets stay independent; known working versions and compatibility are kept through the transition; unneeded bump PRs, blanket rebuilds and blanket republishing go; build-time dependencies stay where needed. No uncontrolled global update that can break every game at once; design versioning and upgrades from the real interfaces. Measure core-bump frequency, merge-lock wait, rebuild/publish time and publish success before and after, and verify delivered games run through the user path. Coordinate factory-side changes with the Aiur Executor; ownership stays with OGM.

## 12. Both Executors: research Gas City and Beads as a practical alternative

A bounded spike establishes the real integration surface, effort and likely benefit of running OGM and Open Games on Gas City and Beads substantially as designed. A temporary wholesale switch is acceptable if it speeds things up. No requirement to rebuild Aiur inside Gas City, reproduce every Aiur feature, or keep Aiur underneath. Possible outcomes (none selected): run OGM/Open Games on the external factory while Aiur improves independently; return to Aiur when it is competitive; replace external components with Aiur components where interfaces allow.

The spike must:

- **Map the real coupling:** separate tools any coding agent can call from integration in the running OGM application. Cover bootstrap, context and skills; tickets and dependencies; agent sessions; Commands and feedback; progress events; direct APIs; previews; review; merge; publish.
- **Estimate the lift:** what works by configuration, what needs a small adapter, what needs substantial engineering, and which user-facing capabilities would be lost. Bounded estimates with assumptions; do not assume OGM is a thin wrapper.
- **Verify external capabilities:** GitHub integration, ownership and sync semantics, dependency and label mapping, crash recovery, human approval options, multi-machine behaviour. Do not assume native two-way Beads–GitHub sync exists.
- **Assess independent reuse:** standalone products, public APIs and provider interfaces, reusable configuration packs, internal packages; what can be used or replaced independently, with supported interfaces and suitable licences.
- **Define a small practical trial:** if integration is straightforward, run representative work through existing OGM tools on an isolated ticket set so both factories cannot claim the same work. Production cutover is not the first experiment; no weeks of compatibility framework before learning anything.
- **Compare fairly:** primary outcomes are creation-to-merge time, hung-ticket count and no-progress time; also human intervention, review quality, runtime delivery, token and compute use, and setup and maintenance effort; account for workload, model capacity and hardware.

Return an integration map, capability gaps, an effort estimate, the trial proposal or results, and a recommendation on further investment. Running existing Go software is fine for the evaluation; permanent Go components in Aiur stay open, and the Rust policy for new or substantially rewritten Aiur backend components still applies.

## 13. Dashboard usability; reuse the Khala review flow

Dashboard and Commands usability are part of making the product usable. Measure actual GitHub API use by caller and interaction, and cut avoidable requests (for example a shared cached view). The research did not isolate the dashboard's share; measure it before attributing a percentage.

Both Executors reuse the existing OGM Khala architecture artifact and Commands review flow (find the real artifact and format; no new review system). Preference: one artifact with separate Aiur and Open Game Maker sections showing component extraction candidates, dependencies and interfaces; before-and-after states, gates and workflows; meaningful internal removals and their expected effect; relevant Gas City/Beads comparisons; experiment results and initiative progress. Review is informational and non-blocking by default; explicit approval requests only for decisions that need the operator.

**Notifications:** Aiur reviews notify the Aiur Executor, OGM reviews the OGM Executor, shared decisions both; avoid waking both for unrelated edits or rereading the whole artifact. If Khala cannot route at that granularity cleanly, use two artifacts. Low noise and easy review matter more than routing glue.

## 14. First execution steps and outputs

1. **Reconcile existing work:** Experiments, workflows, agent review, optimization loop, modularization, shared core; record what is planned, implemented, merged, deployed or superseded.
2. **Establish the current baseline:** metric definitions, running versions, windows, and the first biggest causes of delay.
3. **Create or update the P1 initiative:** a concise problem-to-ticket plan with evidence, owners, dependencies and measurement, linking existing work instead of a duplicate backlog.
4. **Start the highest-value cleanup and the urgent core work:** the Aiur Executor leads lifecycle, gate and runtime simplification and dashboard usability; the OGM Executor leads the shared-core change and related delivery fixes.
5. **Complete the Gas City/Beads integration spike** before committing to any migration.
6. **Set up the review surface and the durable optimization loop,** reusing what exists, with project-specific notifications and follow-through from observation to measured improvement.
7. **Validate on Aiur, then promote:** report results, remaining uncertainty and the reason to retain, revise or revert each significant change before moving it to the game fleets.

The first report is compact: what exists, the few problems tackled first, the linked work and owners, the measurements, and decisions that need the operator.

## Reference documents

- [voice-handoff.md](voice-handoff.md) (the original handoff and its 11 questions)
- [Aiur research index](README.md)
- [Aiur configuration and instruction findings](06-config-skill-and-instruction-bloat.md)
- [OGM research index](https://github.com/its-everdred/open-game-maker/blob/research/docs/research/2026-12-03-ogm-retrospective/README.md), [ops](https://github.com/its-everdred/open-game-maker/blob/research/docs/research/2026-12-03-ogm-retrospective/ops.md), [core](https://github.com/its-everdred/open-game-maker/blob/research/docs/research/2026-12-03-ogm-retrospective/core.md), [Open Games](https://github.com/its-everdred/open-game-maker/blob/research/docs/research/2026-12-03-ogm-retrospective/games.md)
- [Gas City and Beads mapped to Aiur](../2026-12-03-yegge-factory/aiur-mapping.md), [Gas City](../2026-12-03-yegge-factory/gascity.md), [Beads](../2026-12-03-yegge-factory/beads.md)
