# Ticket and incident review

**16 December 2026** · [Implementation index](../README.md) · [Small change rule](../LEAN.md) · [Architecture](../decisions.md)

[V0 comparison and operator checks](OPERATOR-OUTCOMES.md) · [What does one component need?](INDEPENDENT.md) Distinguish the inputs for a single useful task from the dependencies of its full integration test.

[Local and hosted gateways](DESTINATIONS.md) · [100 tickets with and without an executor](GATEWAY-STUDY.md) · [Provider evidence](GATEWAY-STUDY.md#provider-evidence)

Start with the assigned issue. Use one test in its own scope and fake the missing peers. This review changes the acceptance criteria for coordinated work. It adds no services, tickets, dispatch gates, build prerequisites or runtime code. Native behavior that passes still wins.

[Khala and Aiur](KHALA.md) · [Recorded listener and mapper comparison](khala-results.json) · [Reproduce](KHALA.md#reproduce-the-review)

[Finish open changes](LANDING.md) covers capacity, PR ownership, queue pressure and safe landing with or without a native queue. The [overlap cases](OGM-FLOW.md) still apply.

## Decisions that change the first build

1. [Direct delegation](../decisions.md#the-smallest-useful-run) remains independent of the tracker. Follow the [current pilot order](../launch/PILOT.md). Before coordinated use, check [V1-01-A](reviews/01-13.md#v1-01-a), [V1-03-A](reviews/01-13.md#v1-03-a), [V1-07-A](reviews/01-13.md#v1-07-a), [V1-09-A](reviews/01-13.md#v1-09-a) with one shared test story. Distinguish ticket incarnation, current holder generation, separately authorized child attempts, durable starts and actual liveness. A reservation alone proves no start.
2. [Coordination](COORDINATION.md) keeps Open, Active and Done. Give Paused and Blocked separate visible filters and independent, simultaneous causes. [V1-09-B](reviews/01-13.md#v1-09-b) reconciles explicit controls. [V1-07-B](reviews/01-13.md#v1-07-b) refuses unsafe tracker edits. Unknown authority prevents new affected work. Reproduce the [offline counterexamples](REPLAY.md) before attempting the first coordinated run.
3. [Viewer cost](BUDGET.md) has two independent tests. Navigation causes no upstream work, even indirectly. Background work stays within a shared quota through restart and failover. [V1-02-C](reviews/01-13.md#v1-02-c) covers budgets, [V1-17-B](reviews/14-26.md#v1-17-b) covers freshness and takeover, [V1-77-C](reviews/66-78.md#v1-77-c) compares live-poller simulations. [Synthetic controls](METER.md) test the measurement method only.
4. [Interface map](INTERFACES.md) covers all 113 capabilities. [V1-04-A](reviews/01-13.md#v1-04-a) declares opt-in bindings. [V1-45-A](reviews/40-52.md#v1-45-a) checks composition. Cross-check the [96 archived uses and ten stories](USES.md). An entry in this map is never a requirement to ship an unused wrapper.
5. Try a supervised, unticketed handoff once [V1-01-D](reviews/01-13.md#v1-01-d) passes. Before coordinated self-build repeat [V1-09-D](reviews/01-13.md#v1-09-d) with a lost host. [V1-77-D](reviews/66-78.md#v1-77-d) records wider fleet evidence. No live two-host proof, cost reduction or provider guarantee is claimed.

6. [Select one queue or protected PR](QUEUE-PROVIDERS.md) per target. Keep [GitHub support](QUEUE.md). [Compare services and speculative windows](QUEUE-RESEARCH.md) before adding a dependency. [V1-11-D](reviews/01-13.md#v1-11-d) keeps the comparison in the observer fixture. Run `node queue-comparison.mts` and `node queue-window.mts` for the offline timing and cost models.

7. [Bisect a failing batch](BISECT.md) only with exact membership, a healthy base and a reproducible failure. Leave writes to the selected protected path. Recheck the remaining changes together. Run `node batch-check.mts` for the synthetic controls.

8. [Review a factory change](OPTIMIZE.md#start-with-a-factory-request) once with `aiur-improve`. For measured delays Analytics supplies a frozen digest. The checkpoint and Optimize consult the same component skill. Compare a setting or a missing capability before asking the user. Run `node optimize-study.mts` to reproduce a case where no Request is warranted.

9. [Choose one skill branch](SKILLS.md) for the current request. Follow a link only when its question remains open. Run `node skills.mts` to check the hierarchy.

10. [Revisit a decision](learning/README.md) when its evidence changes. The [second pass](learning/AUDIT.md) identifies which future regressions need a new example. Keep checks at the owning component.

11. [Ask without waiting](REQUEST.md) when a safe provisional result can ship. Only the affected decision can hold work. Reuse one correction after merge and tune preferences within a single project area.

12. [Let the project guide judgment](STEERING.md). The [component review](steering/README.md) shows which operations can use advice and which remain fixed. Compare [two embedding hosts](EMBEDDED.md) before adding shared abstractions.

13. [Retire old workspaces](RETENTION.md). Compare the [V0 report and sweep](RETENTION.md#report-versus-actual-selection) before building the [V1 settings](RETENTION.md#proposed-settings) and recovery tests.

14. [Keep agents working while builds queue](HOST-CAPACITY.md). Check the [original requests and V0 broker](GATEWAYS.md). [Choose which build to slow](IMPACT.md) and test whether a light operation still fits. Check the real execution environment before advertising limits.

15. [Choose a check](ASSURANCE.md) against an independent requirement and use a [bounded repair](LOOPS.md) only where feedback helps. [Replay the tool dependencies](../../../2026-12-17-reuse-options/probes/GRAPHS.md) before adopting a second loop or a new recovery store.

## Follow-up on decisions that can change

The [follow-up](learning/AUDIT.md) adds one example each to 20 parked issues. Of these, 16 already had a supplement and 4 received their first. Across both passes **226** of 285 issues have additional acceptance criteria. No prerequisites changed.

The [future feature examples](learning/FEATURES.md#four-acceptance-examples) cover 4 existing issues. They test legitimate alternatives alongside real violations. Across all passes **240** issues have supplements. The original launch scope stays fixed.

## Original peer review

All 285 packets across 78 components received a peer review. **125** need an additional assertion. **201** have a direct or indirect historical case. The groups overlap. Their union is **222** issues across 77 components. The other 63 had no change in that pass and have a documented boundary check. No empty case list is proof that a component is risk-free.

| Review | Tickets | Added checks | With historical cases | Either |
| --- | ---: | ---: | ---: | ---: |
| [BO-01-13](reviews/01-13.md) | 51 | 25 | 42 | 43 |
| [BO-14-26](reviews/14-26.md) | 47 | 21 | 29 | 34 |
| [BO-27-39](reviews/27-39.md) | 51 | 22 | 46 | 47 |
| [BO-40-52](reviews/40-52.md) | 51 | 23 | 35 | 38 |
| [BO-53-65](reviews/53-65.md) | 43 | 18 | 26 | 32 |
| [BO-66-78](reviews/66-78.md) | 42 | 16 | 23 | 28 |

## Historical evidence

The [December 16 Open Game Maker audit](OGM-THROUGHPUT.md) checks the branch backlog and all 49 red periods. The [earlier report](OGM.md) recounts 427 failed workflows in a different window. Their [16 regression cases](history/ogm.md) cover 32 tickets. Bound starts, preserve repair capacity and verify the exact candidate before diagnosing a failed batch.

The 200 cases below link one accountable owner each and 525 indirect consumer relationships. They include observed defects, earlier repairs, interrupted plans, measurements and unverified design risks. Related observations can share an incident. Each test has one local responsibility per affected issue. Related tests can share one fixture. Preserve the original incident context when interpreting counts.

| Evidence and proposed tests | Cases | Owners | Other affected tickets |
| --- | ---: | ---: | ---: |
| [GitHub budget and dashboard availability](history/budget.md) | 20 | 14 | 21 |
| [Cross-product integration and delivery](history/integration.md) | 33 | 32 | 52 |
| [Review, queue and landing](history/landing.md) | 26 | 18 | 22 |
| [Ticket lifecycle, approvals and holds](history/lifecycle.md) | 26 | 21 | 32 |
| [Open Game Maker integration and delivery](history/ogm.md) | 16 | 15 | 17 |
| [Manual work, automation and evidence](history/operator.md) | 31 | 31 | 51 |
| [Reliability, restart and fleet operation](history/stability.md) | 25 | 24 | 43 |
| [Size, shared surfaces and configuration](history/structure.md) | 23 | 23 | 46 |

## Evidence and maintenance

Six parallel reviews each covered thirteen components. The historical pass covered the eleven retrospective themes, follow-up investigations, committed integration studies and selected primary issues. The OGM cases point to the [pinned follow-up](OGM.md). Earlier spans point to the [audited revision](https://github.com/aiur-team/aiur/tree/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research) or an explicit issue or PR. An indirect link names a contract under test. It grants no permission to implement the peer, add a dependency or expand a write set.

On 16 December 2026 a guarded description update linked the affected issues to their exact review sections. The [supplement receipt](publication.json) records the normalized SHA-256 over all 285 entries after a complete GitHub readback. Titles, six labels per issue, open state, zero assignments and 383 native dependencies matched the original snapshot. No work was activated.

Keep the original [filing receipt](../tracker.json) intact. The review and history JSON files own this dated assessment. Later operator changes in GitHub take precedence. Do not replay a checklist over newer work.

Use the [current V1 handoff](issue-links.json) for the active spec links. The [branch guide](../../../../../V1.md) distinguishes the clean planning checkout from the publication checkout. Use `node check.mts --plan` for the standalone checks. The full audit on `main` also opens the archived evidence behind the citations.

From this directory on Node 24 run `node check.mts --plan`, `node surfaces.mts` and `node uses.mts`. Append `--write` to regenerate the Markdown from its source. Only the separate publication checkout runs `node check.mts` without `--plan`. Run `node meter.mts` and `node replay.mts` for the synthetic cost controls and isolated Git experiment. The latter needs Git and child processes. `node ../tools/receipt.mts --live` reads the authorized GitHub tracker to detect drift.

Still unresolved are the cost and permissions of real conditional storage, provider lookup after an ambiguous acceptance, the atomic boundary of external effects, full egress coverage, and acceptable observation age under measured load. Fail the affected guarantee closed until independently verified.
