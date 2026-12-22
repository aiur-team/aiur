# Plan the first playable space battle

**Proposed V1 walkthrough.** Two workers share one controls interface. Both can begin while only one writes the input reader. The [skills](../integration/SKILL-STATUS.md) and [CLI bindings](../integration/INTERFACES.md#capability-decisions) below are proposals. Read the lead brief today with `node docs/v1.mts role lead`.

## Set up the project

> Set up Aiur with the default settings.

The [Aiur factory profile](../../../../spec/aiur.md#factory-profile) connects selected operations using their own defaults. It leaves unused providers and device tools out of the install. A component also works on its own when its required inputs are available.

An agent checks project guidance and uses [`/aiur-init`](../components/BO-54.md#interfaces) to preview missing defaults. The creator chooses the project and permitted accounts. Preserve existing choices. Verify approved changes against the preview digest. If the inputs change, refresh the preview.

## Clarify the game

> Use Aiur to build a space combat game.

The creator stays with one executor. [`/aiur-executor`](../components/BO-78.md#v1-78-a) checks standing decisions and uses [Intake’s scope interview](../integration/INTAKE.md#scope-interview) to size the work. A new game warrants discovery. A precise fix can go straight to the existing ticket.

| Executor asks, one turn at a time | Creator’s answer |
| --- | --- |
| What should playing it feel like? | Fast arcade battles in short sessions. |
| Where should people be able to play? | In a browser, with a keyboard or touch. |
| What would make the first build worth trying? | I want to steer and shoot comfortably on either device. |

Listen to the whole idea before suggesting alternatives. A creator can dictate and edit a reply, paste references or send text. The executor carries the agreed scope into research and leaves unasked product choices open. No durable approval is required to keep talking. Use a [Request](../integration/REQUEST.md#the-smallest-decision) when someone must return to a decision or a protected step needs sign-off. An informal reply cannot release a protected action.

## Research in parallel

Use [`/aiur-research-spike`](../components/BO-55.md#v1-55-a) to ask whether both inputs can share one steering contract. The agent [decides locally](DELEGATION.md#local-delegation) how to split the research. If a current test already proves keyboard release, skip that investigation. Give a read-only subagent the pinned input code and a deadline to check whether touch cancellation leaves the ship moving. Meanwhile the executor checks how Flight uses velocity. [Reconcile the findings](../../studies/skills.md#reconcile-parallel-research) against source. Each ticket cites the shared answer and investigates its remaining risk, such as touch cancellation or drift on release. Reopen only affected conclusions when a source changes.

Start with local references. An [existing authorized index](../integration/CODE-NAVIGATION.md#source-protocol) such as Google’s SpannerCG can narrow a difficult lookup to a definition, caller and test. Verify coverage and share the exact source ranges at the pinned revisions. Fall back to local evidence on a stale index. Token savings for Aiur remain unmeasured.

## One owner per change

Before filing and at pickup, [compare outcomes](../integration/HANDOFFS.md#what-the-worker-sees-first) with plans, claims, branches, open PRs and delivered work. Tags and limits below are examples for this game. Complexity can inform a model preference. It grants no spending authority.

| Ticket and tags | Role and ceiling | Permitted edits and first check |
| --- | --- | --- |
| Controls · `area:input` `complexity:3` | Code · 20 minutes, 8 credits | `src/controls.ts` and its test. Export `readControls()` with normalized horizontal and vertical input. Release or cancel returns both axes to zero. |
| Flight · `area:physics` `complexity:2` | Code · 15 minutes, 5 credits | `src/flight.ts` and its test. Use sample axes. Right input moves the ship right. Neutral stops it. |

Reject a duplicate reader even under another path or tag. Assign shared manifest edits once or sequence them. [Split work](../../studies/skills.md#prepare-parallel-work) only where each result has its own test. There is no requirement to create 200 tickets.

**Order the checks.** Test Controls and Flight’s sample input in parallel. Once both pass, Flight wires in the [verified Controls export](PROGRESS.md#wait-for-a-commit). Test right and release in the same build with both input methods. [Build Order](../components/BO-40.md#v1-40-b) derives parallel waves and the critical path from hard dependencies. `aiur order show --stdin --json` reads the saved graph. Report cycles with their paths. Keep sequencing suggestions and file conflicts separate.

## From mock to playable HUD

The design follows the [project’s review policy](PILOT.md#first-product-test) while the input code progresses independently. [Workflows](../components/BO-19.md) connects three outcomes. The project can give each to a different worker or ticket. This example requires `review_gates: ["mockup", "prototype"]`.

| Work | Request to the creator | What approval releases |
| --- | --- | --- |
| Artist mocks the cockpit and touch controls | Review this image and choose the layout. | Prototype from the approved mock. |
| Designer prototypes steering and firing | Try both actions together in this prototype. | Implement from the [verified export](../components/BO-63.md#v1-63-b). |
| Developer implements the approved controls | [Compare the running build](../../studies/skills.md#compare-a-design-with-the-build) with that prototype. | Continue the product review. Code review, merge and release keep their own gates. |

Use `aiur request open` for each review, `aiur request respond` or the editor to answer, and `aiur request show` to recover a reply. Match the responder, decision, artifact revision and next step. A retry returns the same receipt. A correction reopens only the affected path. An old answer, chat message, timeout or notification cannot authorize a later revision.

When the role changes from image to design to code, [automatically select the guides for that step](DELEGATION.md#changing-roles). An old image tag cannot override an explicit design role. Verify the pinned content and effective tools in the receiving session before its first turn. A missing design guide holds that step while an eligible Flight test proceeds. Coding from the approved export needs no canvas access.

## Ready to start

[Placement](../integration/GATEWAYS.md#project-affinity) proposes Controls on gateway A with one eligible model and Flight on gateway B with a different eligible model. Each uses its own [approved login and billing route](MODEL-REGISTRY.md#choose-without-spending). The caller shares no credentials. [Khala](../integration/KHALA.md#one-event-three-decisions) carries scoped handoffs where both sessions have access. A message grants no claim.

1. `aiur provider choose`, `aiur gateway inspect` and `aiur scheduler plan` explain eligible choices. Even with 5 gateways × 10 advertised slots, only ready steps with funded routes and fresh capacity can start.
2. Pin the game’s authorized `main` commit. On each host, `aiur workspace prepare` creates a [private checkout](../components/BO-26.md#v1-26-b). Prewarm from a [verified local seed](../components/BO-27.md#interfaces) only for matching revision, lockfiles, recipe, tools, platform and environment. If only A has that seed, B prepares cold. Verify the [sandbox](../components/BO-13.md#v1-13-b) covers the worker and its children.
3. **READY** describes one step. Recheck inputs, holds, claim generation, approved route, spend reservation and same-boot capacity at [admission](../integration/COORDINATION.md#minimal-shared-evidence). An unknown requirement holds that step. Recover an uncertain start by its original key. A ready fixture never authorizes wiring to an unverified export.
