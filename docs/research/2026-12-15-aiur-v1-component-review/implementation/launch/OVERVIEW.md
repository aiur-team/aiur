# From a prompt to a verified change

These are proposed V1 behaviors. A walkthrough is a design check. It cannot activate an issue, spend a budget, publish a review, run an experiment or authorize a merge. The [scenarios](journeys.json) supply the responsive overview. The [component rules](../integration/GROUPS.md) and linked tickets remain authoritative.

## Full factory

> Use Aiur to build a space combat game.

| Decision | Evidence that lets the next step start |
| --- | --- |
| [0. Set up the factory](PLANNING.md#set-up-the-project) | The creator asks an agent to set up Aiur with default settings. `/aiur-init` previews changes and preserves existing choices. |
| [1. Clarify](PLANNING.md#clarify-the-game) | The executor listens, then asks about the experience, devices and first playable goal. Intake carries the answers into research. |
| [Plan](PLANNING.md#one-owner-per-change) | Parallel research identifies a single Controls owner. Flight can test sample input before the real interface exists. Check active work and reserve shared files once. An [optional index](../integration/CODE-NAVIGATION.md) can narrow source lookup. |
| [Choose a route](MODEL-REGISTRY.md#resolve-a-model) | Record the model family, exact revision, effort, account and authority. Resolve gateway defaults, repository preferences, trusted ticket labels and allowed temporary overrides. Check capacity and [cost](../components/BO-25.md) before each admission. |
| [Start](DELEGATION.md#local-delegation) | Two workers illustrate a wider build. Reuse a verified checkout seed. Bind a private workspace, assigned role and selected skills to the actual session. A worker can delegate within the same limits. Use native tools only when required history, review and messaging survive. |
| [5. Design](PLANNING.md#from-mock-to-playable-hud) | Workflows passes the approved mock to the prototype ticket. A second Request approves the interaction before implementation. |
| [Coordinate](PROGRESS.md#wait-for-a-commit) | Flight watches its own issue, the Controls branch and later both PRs. Khala carries the cross-account question. Flight tests sample inputs while it waits. A matching commit event prompts a check. Only Workflow can resume the parked step after verifying the revision, permission and remaining budget. |
| [Follow](PROGRESS.md#local-progress) | A configurable reminder collects a percentage and a step at a natural turn boundary. No new turn on a timer. Authorized viewers see progress, blockers and a Request to compare the playable build with the approved prototype. |
| [Review](REVIEW-CYCLE.md#start-on-readiness) | A ready event starts a different model. The writer can respond while review finishes. Two findings, a partial fix and a final handback exercise the pause, restart and exact-head rules. Only the approved candidate can reach release. |
| [Improve](../integration/OPTIMIZE.md#record-and-diagnose) | Analytics records, Optimize investigates and Experiments specifies an approved comparison. [Updates](../../../../spec/updates.md) checks whether a client release could simplify the Controls handoff. Check the [product boundary](../integration/SCOPE.md) before using external data. |

A stage is an illustration of one run. Optional tools can be absent. A skipped integration, a negative result and an unknown result must remain distinguishable. The high-level factory animation is a shorter explanation of the same design.

## Partial

> Fix the ship drifting when I let go of the controls.

Reuse the game’s existing ticket, base, model policy and controls interface. First reproduce the missing release event. If another worker is already fixing it, supply the case and watch its PR. Otherwise use one isolated worker and the existing review and CI gates. Never treat a small patch as authority to merge.

## Simple

> Why is Flight waiting?

Read the ticket and saved run with the viewer’s grant. Confirm whether the upstream commit exists. Explain what has passed and which input is outstanding. Use an age or an unknown result for absent evidence. There is no new task, worker, watch or write.

## Check the handoff

Use `node docs/v1.mts` with `planning`, `routing`, `progress`, `cycle`, `scope` or `study`. Each affected implementation brief and its owner’s component rule contain the same example. Existing holds, allowed paths, release labels and prerequisite edges stay unchanged. The [four-way study](../../benchmark/ABCD.md) remains opt-in.
