# Plan the first playable space battle

**Proposed V1 walkthrough.** Trace a game idea from the creator’s first answer to a playable build. The [skills](../integration/SKILL-STATUS.md) and [CLI bindings](../integration/INTERFACES.md#capability-decisions) below are proposals. Read the lead brief today with `node docs/v1.mts role lead`.

## Set up the project

> Set up Aiur with the default settings.

The [Aiur factory profile](../../../../spec/aiur.md#factory-profile) connects selected operations using their own defaults. It leaves unused providers and device tools out of the install. A component also works on its own when its required inputs are available.

An agent checks project guidance and uses [`/aiur-init`](../components/BO-54.md#interfaces) to preview missing defaults. The creator chooses the project and permitted accounts. Preserve existing choices. Verify approved changes against the preview digest. If the inputs change, refresh the preview. Show a short sample of owner-supplied settings. [Automatic pickup](DISPATCH.md#set-up-once) needs a separate standing project grant.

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

**Breadth first.** The executor maps the agreed experience to open questions before drafting tickets. Check prior decisions and existing code. Use [`/aiur-research-spike`](../components/BO-55.md#v1-55-a) where the answer could change the plan.

| Area | Prior art to investigate in parallel |
| --- | --- |
| Visuals | Which layouts keep the cockpit readable while steering? |
| Audio | Which cleared cues can play on a confirmed hit? |
| Controls | How do browser input handlers release keys and cancel touches? |
| Gameplay | How do comparable games turn steering into movement without drift? |
| Performance | Which effects already meet the frame budget on the target devices? |

The executor [delegates distinct questions](DELEGATION.md#local-delegation) within the shared allowance. Give each researcher scoped sources, a deadline and a stopping condition. Return the best reusable option, evidence at a known revision and what would disprove it. Skip questions with current answers.

Start with local references. For gaps, compare relevant libraries, upstream examples and documentation. An [existing authorized index](../integration/CODE-NAVIGATION.md#source-protocol) such as Google’s SpannerCG can narrow a lookup to a definition, caller and test. Verify coverage and cite pinned source ranges. Fall back to local evidence on a stale index. Token savings for Aiur remain unmeasured.

**Reconcile before filing.** [Compare the findings](../../studies/skills.md#reconcile-parallel-research) against source. Settle shared contracts once. Here, keyboard and touch both produce normalized axes. Controls owns the reader and Flight consumes it. Link both tickets to that decision. A changed source reopens only the conclusions that relied on it.

## One owner per change

Give each result one proposed owner. Use the agreed goal, research and known project decisions. If a proposal would change existing work, [Intake](../components/BO-08.md#interfaces) compares the specific outcomes and checks the target revision. Only the [tracker](../components/BO-07.md) applies authorized edits.

Record each ticket’s outcome, [project role](DELEGATION.md#project-roles), complexity, permitted edits, dependencies, evidence and acceptance check. Give each its own time and spend ceilings within the project allowance. Complexity may guide model choice. It grants no spending authority.

| Ticket | Project role and scope | Permitted edits and first check |
| --- | --- | --- |
| Controls | `role:controls` `area:input` | `src/controls.ts` and its test. Export `readControls()`. Release or cancel returns both axes to zero. |
| Flight | `role:gameplay` `area:physics` | `src/flight.ts` and its test. With sample axes, right moves the ship right and neutral stops it. |

Reject a duplicate reader even under another path or tag. Assign shared manifest edits once or sequence them. [Split work](../../studies/skills.md#prepare-parallel-work) only where each result has its own test.

**Go deeper only where needed.** After drafting tickets, investigate unresolved risks independently and in parallel. Controls might need a touch cancellation case while Flight checks drift on release. If existing evidence settles either question, cite it and skip that investigation. Update affected consumers before computing the [graph and queue](#graph-and-queue).

## Graph and queue

**What depends on what?** [Build Order](../components/BO-40.md#v1-40-b) validates hard dependencies and computes parallel waves and the critical path. `aiur order show --stdin --json` reads the saved graph. Report cycles with their paths. Keep sequencing suggestions and file conflicts separate.

Controls and Flight’s sample test can start together. Only wiring requires both checks and the [verified Controls export](PROGRESS.md#wait-for-a-commit). Test steering and release in the same build with both input methods. A whole-ticket blocker here would delay independent work.

**What should run next?** [Build Queue](../components/BO-29.md#v1-29-a) supplies the project order, holds and resource shares. `aiur queue preview` shows proposed policy changes without saving them. [Scheduler](../components/BO-30.md#v1-30-b) ranks eligible work by urgency and service received against those shares. Recompute the prioritized queue when readiness, capacity or policy changes. Giving Flight priority cannot release wiring early or edit the graph.

## Pickup

[Recheck stale work](../integration/LANDING.md#check-relevance) against the current target branch and owner feedback. For design work, [pin the approved revision](../integration/LANDING.md#preserve-decisions) before the worker starts. Verify it again before publication.

[Ticket Handling](../components/BO-09.md#v1-09-d) calls Intake’s reusable [related-work search](../components/BO-08.md#v1-08-a) only at coordinated pickup. Compare current claims, branches, open PRs, completed work and intended edits across authorized gateways. Refresh the [worker’s brief](../integration/HANDOFFS.md#what-the-worker-sees-first) without repeating the interview or editing tickets. Routine status reads require no search. If a matching PR appeared since planning, check its owner and remaining work before starting. Incomplete coverage leaves the contested step unresolved.

[Work Claims](../components/BO-03.md#interfaces) alone grants exclusive ownership. Acquire the overlapping write scopes together or none. If two machines race after identical searches, only the current holder can publish. Check scope, generation and expiry at the destination. A search result, queue position or ticket label cannot reserve work.

## From mock to playable HUD

The design follows the [project’s review policy](PILOT.md#first-product-test) while the input code progresses independently. [Workflows](../components/BO-19.md) connects three outcomes. Assign the relevant role to each ticket or workflow stage during planning. Separate workers can handle each approved stage. This example requires `review_gates: ["mockup", "prototype"]`.

| Work | Request to the creator | What approval releases |
| --- | --- | --- |
| Mock | Compare two visual directions. Choose B for prototyping. | Only the chosen mock B goes forward. |
| Prototype | Try two interactive variations of B. Approve A for implementation. | Build from the [selected prototype](../components/BO-63.md#v1-63-b). |
| Implementation | [Compare the running build](../../studies/skills.md#compare-a-design-with-the-build) with approved prototype A. | Continue the product review. Code review, merge and release keep their own gates. |

Each option has its own stable identifier, preview and revision. Reordering the pair cannot redirect the choice. Thumbs and notes record feedback per option. The response explicitly selects a revision and the next permitted stage. The recipient uses the selected file directly when available. Artifact Bridge can fetch it through an approved adapter when a handoff crosses tools. Verify the content against the approved version. Never substitute the newest draft.

[Progress](PROGRESS.md#local-progress) in this walkthrough is for one design ticket. Report mock options ready at 25%, playable variants at 65% and implementation complete at 100%. These are sample worker estimates. The bus delivers the recorded updates to ticket and dashboard views. A duplicate cannot advance the bar twice. A progress event, a positive reaction or a note alone cannot release a gate or merge code.

If the selected content is unavailable, first try the approved export or an authorized helper. Resume when the same verified content is available. If neither can recover it, request a replacement and confirm that new version. Keep independent work running. Feedback on a later preview reopens just the affected path. Return the revised build for scoped approval. A prior acceptance cannot cover a changed build.

Use `aiur request open` for each review, `aiur request respond` or the editor to answer, and `aiur request show` to recover a reply. Match the responder, decision, artifact revision and next step. A retry returns the same receipt. A correction reopens only the affected path. An old answer, chat message, timeout or notification cannot authorize a later revision.

At startup, apply the role already recorded on the ticket. At a planned handoff from mock to prototype to code, [automatically select the guides for that step](DELEGATION.md#changing-roles). An old image tag cannot override an explicit design role. Verify the pinned content and effective tools in the receiving session before its first turn. A missing design guide holds that step while an eligible Flight test proceeds. Coding from the approved export needs no canvas access.

## Ready to start

[Placement](../integration/GATEWAYS.md#project-affinity) proposes Controls on gateway A with one eligible model and Flight on gateway B with a different eligible model. Each uses its own [approved login and billing route](MODEL-REGISTRY.md#choose-without-spending). The caller shares no credentials. [Khala](../integration/KHALA.md#one-event-three-decisions) carries scoped handoffs where both sessions have access. A message grants no claim.

1. `aiur provider choose`, `aiur gateway inspect` and `aiur scheduler plan` explain eligible choices. Only ready steps with funded routes and fresh capacity can start.
2. Pin the game’s authorized `main` commit. On each host, `aiur workspace prepare` creates a [private checkout](../components/BO-26.md#v1-26-b). Prewarm from a [verified local seed](../components/BO-27.md#interfaces) only for matching revision, lockfiles, recipe, tools, platform and environment. If only A has that seed, B prepares cold. Verify the [sandbox](../components/BO-13.md#v1-13-b) covers the worker and its children.
3. **READY** describes one step. Recheck inputs, holds, claim generation, approved route, spend reservation and same-boot capacity at [admission](../integration/COORDINATION.md#minimal-shared-evidence). An unknown requirement holds that step. Recover an uncertain start by its original key. A ready fixture never authorizes wiring to an unverified export.
