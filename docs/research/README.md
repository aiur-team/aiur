# Aiur research

For a build, start with the [current V1 plan](https://github.com/aiur-team/aiur/blob/v1/V1.md) and the assigned issue. For the reasoning behind a decision, start here. The [product decisions](product-decisions.md) record subsequent changes.

## Pick a question

| Question | Where to look |
| --- | --- |
| Why did the original factory become hard to run? | [Incident synthesis](2026-12-03-aiur-retrospective/synthesis.md), [cleanup plan](2026-12-03-aiur-retrospective/cleanup-plan.md) and [simplification handoff](2026-12-15-core-simplification-handoff/README.md) |
| Which parts can run alone? | [Component library review](2026-12-15-core-simplification-handoff/component-library.md), [clean consumer probe](2026-11-29-module-boundaries.md#clean-consumer-probe) and [first useful job per component][independent] |
| Where did the old components go? | [Twelve original responsibilities mapped to V1](2026-12-15-core-simplification-handoff/component-library.md#where-the-twelve-responsibilities-went), [current catalog][groups] and [assembly][assembly] |
| What should we reuse? | [Working code in V0][reuse], [alternatives and switching costs](2026-12-17-reuse-options/README.md), [external factory patterns](2026-12-03-yegge-factory/README.md) and [Gas City verification](2026-12-03-yegge-factory-verification/gascity-capabilities.md) |
| When does an agent need a decision? | [Request choices][request], [project guidance][steering], [delivery evidence][evidence] and [embedded products][embedded] |
| What counts as a gateway? | [Local and hosted destinations](2026-12-15-aiur-v1-component-review/implementation/integration/DESTINATIONS.md), [100 tickets with and without an executor](2026-12-15-aiur-v1-component-review/implementation/integration/GATEWAY-STUDY.md) and [provider evidence](2026-12-15-aiur-v1-component-review/implementation/integration/GATEWAY-STUDY.md#provider-evidence) |
| What reaches a new or resumed worker? | [Role and skill delivery][roles], [parallel startup][startup] and [workspace recovery][retention] |
| How does a request reach a verified result? | [Three example routes][example], [component handoffs][handoff], [review policy][review] and [verification][checks] |
| How do personal and organization repos land changes? | [Queue or protected PR](2026-12-15-aiur-v1-component-review/implementation/integration/QUEUE-PROVIDERS.md), [Zuul, SubmitQueue and measured tradeoffs](2026-12-15-aiur-v1-component-review/implementation/integration/QUEUE-RESEARCH.md) |
| When should a free worker help an open PR? | [Overlapping work][overlap], [landing capacity and ownership][landing] and [failed batches][bisect] |
| How can contributors help safely? | [Volunteer research](2026-12-17-volunteer-agents/README.md) and [project and contributor controls](../spec/volunteer-agents.md) |

## What changed across the proposals

| Earlier work | Current interpretation on 23 December 2026 |
| --- | --- |
| [Component boundaries, #9050](https://github.com/aiur-team/aiur/pull/9050) and [library review, #9057](https://github.com/aiur-team/aiur/pull/9057) | Prove a useful result in a clean consumer. Keep required companion tools visible. The [architecture note](../refactor/target-architecture.md#component-boundaries) explains the test. |
| [Project decisions, #9348](https://github.com/aiur-team/aiur/pull/9348) | [#9352](https://github.com/aiur-team/aiur/pull/9352) brought in the research. Test the same request under two products, then resume with the correct guidance. Workspace retention has [separate V0 and V1 rules][retention]. |
| [Reuse and volunteers, #9350](https://github.com/aiur-team/aiur/pull/9350) | The [comparison records](2026-12-17-reuse-options/records/) and contribution studies arrived through #9352. Later revisions separated the project’s contribution rules from the donor’s local limits. |
| [Separate V1 code, #9353](https://github.com/aiur-team/aiur/pull/9353) | The independent `v1` branch owns implementation at its root. [Publishing](../../website/DOCUMENTATION.md#publish-a-v1-change) carries a reviewed snapshot into `main`. The old proposal for a nested `v1/` directory is obsolete. |
| [Factory examples, #9355](https://github.com/aiur-team/aiur/pull/9355) | The [homepage](../../website/HOMEPAGE.md#first-screen) demonstrates one ticket. The [walkthrough][example] varies how much of the factory participates. Delegation, listener pickup, recovery and multiple gateways can each be examined within a route. |

The early [Yegge study](https://github.com/aiur-team/aiur/pull/8603) and [rewrite review](https://github.com/aiur-team/aiur/pull/9059) continued through [#9058](https://github.com/aiur-team/aiur/pull/9058) and [#9347](https://github.com/aiur-team/aiur/pull/9347). The linked studies preserve the evidence behind those revisions.

[independent]: 2026-12-15-aiur-v1-component-review/implementation/integration/INDEPENDENT.md
[groups]: 2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md
[assembly]: 2026-12-15-aiur-v1-component-review/implementation/integration/ASSEMBLY.md
[reuse]: 2026-12-15-aiur-v1-component-review/implementation/launch/V0-REUSE.md
[request]: 2026-12-15-aiur-v1-component-review/implementation/integration/REQUEST.md
[steering]: 2026-12-15-aiur-v1-component-review/implementation/integration/STEERING.md
[evidence]: 2026-12-15-aiur-v1-component-review/implementation/integration/STEERING-EVIDENCE.md
[embedded]: 2026-12-15-aiur-v1-component-review/implementation/integration/EMBEDDED.md
[roles]: 2026-12-15-aiur-v1-component-review/implementation/launch/DELEGATION.md#skill-delivery
[startup]: 2026-12-15-aiur-v1-component-review/implementation/launch/DISPATCH.md#parallel-starts
[retention]: 2026-12-15-aiur-v1-component-review/implementation/integration/RETENTION.md
[example]: 2026-12-15-aiur-v1-component-review/implementation/launch/OVERVIEW.md
[handoff]: 2026-12-15-aiur-v1-component-review/implementation/launch/FACTORY-REFERENCE.md
[review]: 2026-12-15-aiur-v1-component-review/implementation/launch/REVIEW-CYCLE.md
[checks]: 2026-12-15-aiur-v1-component-review/implementation/integration/ASSURANCE.md
[overlap]: 2026-12-15-aiur-v1-component-review/implementation/integration/OGM-FLOW.md
[landing]: 2026-12-15-aiur-v1-component-review/implementation/integration/LANDING.md
[bisect]: 2026-12-15-aiur-v1-component-review/implementation/integration/BISECT.md
