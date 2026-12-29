# Can V1 replace the factory we used?

**Keep using the V0 dashboard as the reference.** At the audit snapshot V1 had working libraries, including real Git recovery and durable local reads. A person could not use those libraries together to run the same build from a browser. The largest risk is treating a check of one package as proof that a whole task works.

[December 29 readiness](2026-12-29.md) · [Before the first turn](maintainers.md) · [December 28 follow-up](follow-up.md) · [Feature introductions](origins.md) · [67 component mappings](components.md) · [Daily tasks and tickets](daily-use.md) · [Acceptance criteria](../2026-12-15-aiur-v1-component-review/implementation/integration/OPERATOR-OUTCOMES.md)

## What the checks prove

We compared [V0 at be8676b3](https://github.com/aiur-team/aiur/tree/be8676b3be01919d599e82492bc8e64ec71921fc) with [V1 at b1e52c2b](https://github.com/aiur-team/aiur/tree/b1e52c2b046be163d680cc8597ec7fa4c436ef31). Keep these results fixed for later comparisons. The detailed inspections below also identify earlier snapshots. Follow linked fixes separately.

| Historical scenario | Count | Meaning at that revision |
| --- | ---: | --- |
| Replayed | 28 | Local behavior and a control that would fail under a known mistake |
| Partial | 160 | Some operations exist. Another owner, a real host or a recovery step still needs evidence |
| Different | 3 | A reproducible disagreement, including two manifestations of one prerequisite error |
| Open | 7 | No adequate check or product path found |
| Deferred | 2 | Phone and Watch remain on hold |

**200 scenarios across four reviews** · [Ticket lifecycle and fleet](cases/lifecycle.md) · [Access and operations](cases/operations.md) · [Integration and landing](cases/landing.md) · [Cross-component handoffs](cases/integration.md)

A scenario may touch several components. These counts cannot measure percent complete. The [305 checks](daily-use.md) are a separate sample of tests. The five comparisons below overlap both sets.

## Which differences matter?

| What the operator could do | What the comparison exposed | How to verify the replacement |
| --- | --- | --- |
| [Work from Build](comparisons/experience.md) | An empty slot counted as a working extension. In one seven-ticket example all five open tickets appeared in To do. | V0 placed three in To do and two in Backlog. [#9916](https://github.com/aiur-team/aiur/pull/9916) restores the split in the installed planner. [#9906](https://github.com/aiur-team/aiur/issues/9906) tracks the browser, live panels and details. |
| [Pick up the right step](comparisons/lifecycle.md) | Omitting the list of prerequisites looked like confirming an empty list. A repair suggestion could name work that still had to wait. | [#9910](https://github.com/aiur-team/aiur/issues/9910) requires evidence for the proposed step at pickup and wake. Independent work continues. [#9911](https://github.com/aiur-team/aiur/issues/9911) keeps a requested revision visible after a sibling is approved. |
| [Start and resume an agent](comparisons/execution.md) | A worker could resume with lower effort. Turning off reminders revealed a missing path for voluntary updates. | [#9912](https://github.com/aiur-team/aiur/issues/9912) checks effort, the pre-prompt and both ways to report progress. A real supervised launch remains separately held by [#9064](https://github.com/aiur-team/aiur/issues/9064). |
| [Connect another machine](comparisons/access.md) | An authorized localhost read says nothing about tunnel setup, remote identity or loss of the ingress path. | [#9907](https://github.com/aiur-team/aiur/issues/9907) separates private access, public exposure and webhook delivery. Exercise removal and loss of a route. Keep the local read usable. |
| [Recover without repeating work](comparisons/operations.md) | A replayable read in a fixture may rely on evidence a second machine cannot obtain. | Check the same result after the first host disappears. [#9903](https://github.com/aiur-team/aiur/issues/9903) covers interrupted Git moves. [#9920](https://github.com/aiur-team/aiur/issues/9920) covers a lost tracker reply. |

## Where the next check belongs

- **Review and landing.** [#9917](https://github.com/aiur-team/aiur/pull/9917) checks the current owner decision. [#9921](https://github.com/aiur-team/aiur/issues/9921) tracks evidence of the reviewer model. Keep the same PR, head, base and policy through the protected write. Check a lost queue response before attempting another enqueue.
- **Messages.** [#9902](https://github.com/aiur-team/aiur/pull/9902) distinguishes queueing, delivery and a worker reading the message. [#9915](https://github.com/aiur-team/aiur/pull/9915) exercises a replaying consumer. Reopening a view must leave one visible event per fact under the current grant.
- **Usage.** [#9919](https://github.com/aiur-team/aiur/issues/9919) requires the installed reader to bind a model to actual attempts. Simulating that join in a test cannot prove the feature is available.
- **Still open at the baseline.** Follow the linked rows for repair history, uncertain queue membership, manual dequeue, sparse batch arrivals, repeated PR body checks, orphaned call reservations and local port collisions. A later fix earns a new observation against its own pin.

## How to interpret the history

We used the first request, its delivery and the original interaction to infer intent. Subsequent changes supply failure examples. Agent comments do not establish a new product requirement. The [history sample](origins.md) found that 440 of 708 orchestrator merges revisited a path within 24 hours. A shared file can change for good reasons. This count cannot establish how much work was wasted or what fraction of changes the owner requested.

Prefer a working V0 renderer or workflow when it already solves the task. Replace the coupling that produced repeated recovery work. The [factory walkthrough](../2026-12-15-aiur-v1-component-review/implementation/launch/FACTORY-REFERENCE.md) remains a communication aid. Run the same scenario against installed callers and record where actual choices diverge.
