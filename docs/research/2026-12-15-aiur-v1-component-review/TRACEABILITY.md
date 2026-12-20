# V1 research coverage

**16 December 2026** · Reconciliation of product requirements with public artifacts. This is a record of decisions and remaining proofs. Private transcripts and review notes do not belong in this directory.

## Shared work and V0 regressions

- [All 285 ticket reviews](implementation/integration/README.md) connect the primary owner and affected consumers to evidence. Test the scoped guarantee in the existing issue. Preserve the initial filing packets.
- [Coordination](implementation/integration/COORDINATION.md) and the [offline Git experiment](implementation/integration/REPLAY.md) address two machines, many instances and independent children. Active can remain both Paused and Blocked. A fresh machine needs shared evidence of the start.
- [Dashboard and quota](implementation/integration/BUDGET.md) separates zero incremental viewer traffic from independently bounded refresh. [Interface coverage](implementation/integration/INTERFACES.md) examines every capability for CLI and other clients. [Use cases](implementation/integration/USES.md) cross-reference the archived tasks.

## Research before implementation

The [research map](studies/README.md#how-to-test-a-proposal) assigns every BO identifier one lead method, several optional checks and one of ten shared studies. [Source assignments](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/2026-12-15-aiur-v1-component-review/library/src/study-map.js) and the [library checks](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/2026-12-15-aiur-v1-component-review/library/scripts/study.mjs) distinguish a shared research question from a runtime dependency. A new owner should start with the four first-round investigations before dividing implementation.

| Lead method | Primary / any role | Concrete use |
| --- | --- | --- |
| Trace existing behavior | 27 / 41 | [BO-02](studies/round-1-claim.md#bo-02) verifies what the existing reader can do before writing another. |
| Compare Gas City and Beads | 6 / 13 | [BO-03](studies/round-1-claim.md#bo-03) tests the difference between claiming work and fencing publication. |
| Settle interfaces | 18 / 50 | [BO-04](studies/round-1-surface.md#bo-04) tests the smallest shared contract with a real consumer. |
| Define fresh scope | 9 / 17 | [BO-01](studies/round-1-run.md#bo-01) tests the need for ticket-free recovery independently of the dispatcher. |
| Compare native delegation | 6 / 30 | [BO-05](studies/round-1-learn.md#bo-05) accounts for verification and failed runs in both arms. |
| Try a skill first | 12 / 13 | [BO-08](studies/round-1-claim.md#bo-08) asks whether existing search plus instructions can prevent duplicate work. |

The current [audit](audit/README.md) tests those leads against the checkout. A research assignment does not prove a feature works. Re-rank further study by the potential to eliminate implementation or invalidate a shared contract. Resolve stale publication and lost responses first. Verify the platform package path before extracting a second native operation. Defer device questions until the browser path fails a real user need.

## Alternatives and differentiation

- [Alternatives](studies/alternatives.md) compares infrastructure, factories, skill systems and evaluation evidence. [Skills](studies/skills.md) maps 21 existing entries, 15 draft actions and five synthetic pairs. Compare discovery against native work as well as explicit invocation. [Six skill libraries](studies/skill-ecosystem.md) checks maintenance, licensing and specific handoff tests. Popularity alone cannot justify another dependency.
- [Architecture experiments](DECISIONS.md) translate the design references into small tests. The differentiator worth testing is one recoverable operation, installable independently, whose evidence remains usable across providers, repositories and machines. Drop the bridge wherever equivalent native operation wins.
- [PR 9057](https://github.com/aiur-team/aiur/pull/9057) grouped responsibilities at a coarser level and challenged a ticket-core-first rewrite. [PR 9058](https://github.com/aiur-team/aiur/pull/9058) recovered incidents and the preceding architecture. Neither the twelve responsibility groups nor the 78 product proposals establish a package count. Preserve the shipped lease work, test the runner first and retire a replaced writer only after parity.

## Naming and authority

[BO-15](area-02.md#bo-15) owns `request`, `request-service`, `request-widget` and `/aiur-request`. An agent opens a Request. A user or authorized Executor responds with a Command for that revision. The proposed operations are `request.open` and `request.respond` in the [agent guide](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/2026-12-15-aiur-v1-component-review/library/src/llms.txt). The [catalog check](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/2026-12-15-aiur-v1-component-review/library/scripts/catalog.mjs) exercises old aliases. V0 CLI, package and historical registry names still identify actual sources. Request Intake handles work discovery separately.

## Factory comparison and dogfooding

[Comparison data](https://github.com/aiur-team/aiur/blob/main/website/src/home/compare.js) supplies 13 feature rows across Aiur, gstack, Symphony and Gas Town. The [pinned projects](https://github.com/aiur-team/aiur/blob/main/website/src/home/factories.js) have 52 linked cells. Gas City and Beads are design references. The [current popularity review](BENCHMARK.md#selection-and-popularity) describes selection bias. The table compares documented behavior and establishes no winner.

The [trial](BENCHMARK.md) includes two small builds from identical specifications, the three peers, direct delegation and Aiur. Each assignment starts from a clean kit. Thirty assignments cover three repetitions. The [original worksheet](trial.json) stays blank. [BO-14](benchmark/BO-14/SPEC.md) and [BO-20](benchmark/BO-20/SPEC.md) have public and held-out checks. Count all arms, cache usage, failures, interventions and total costs. The offline checks exercise the harness. Running the factories and measuring any advantage require a qualifying build and explicit spend approval.

## Implementation guidance and filing

The [component directory](implementation/README.md) maps 78 reviews to 285 separate outcomes. Each decision records the code boundary, language, migration risk, prior art and evidence that could remove the proposed implementation. Twenty-three V1 planning labels identify product groups and technical workstreams. They add no dispatch states.

- [Prior work](implementation/OVERLAP.md) identifies 16 overlap groups. [Licenses](implementation/LICENSES.md) covers 95 references. No upstream code import is proposed.
- [Lifecycle](implementation/STATE.md) proposes Open, Active and Done. [Storage](implementation/STORAGE.md) starts with recoverable local records, a single shared authority for contested operations and no unconditional database dependency.
- [Performance and scope](implementation/LEAN.md) requires one caller, the simplest correct baseline and measured gains. [The checkout comparison](implementation/CHECKOUT-TRIAL.md) records the advance threshold and all local measurements. It leaves whole-task delivery unmeasured.
- [The filing snapshot](implementation/tracker.json) separates GitHub issue numbers and prerequisites from live queue membership. [Build order](implementation/decisions.md) identifies the first supervised self-hosting point. The original component review and its example tickets remain historical.
