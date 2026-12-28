# From a ready ticket to a worker

**V1 design.** A repository can run unattended inside an owner grant. Agents can help set preferences in advance. Dispatch needs no agent to interpret a label, choose a login or count workers.

## What we learned

[Symphony’s polling and candidate rules](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/SPEC.md#L735-L780) reconcile existing runs before checking active states, required labels, claims and capacity. Symphony polls. Aiur can run the same eligibility check after a repository event, at startup and on catch-up. A GitHub label is one adapter’s signal. A Linear workflow state can serve the same purpose. Issue prose and comments cannot trigger dispatch.

[Host Capacity](../integration/HOST-CAPACITY.md#which-limit-changed) found that session, project and heavy command limits bind independently. [Model Registry](MODEL-REGISTRY.md#resolve-a-model) already resolves each preference separately. [Tickets](../components/BO-09.md) owns the next permitted action. Connect these owners through existing events and checks. Keep one scheduler, one account order and one authoritative claim.

## Set up once

| Owner | Suggested setting | Effect |
| --- | --- | --- |
| Tickets | `tickets.dispatch` | `automatic` reconciles ready work within a standing grant. `manual` waits for an authorized start through the same checks. |
| Tickets | `tickets.ready_label` | `to-do` is the exact GitHub label in this example. Map another tracker’s readiness in its adapter. |
| Models | `providers.allocation`, `providers.route_priority` | Ordered or Smart selects among authorized routes. Models owns the saved order. |
| Models | `providers.complexity.level_N` | Model selector and effort per complexity. Pins and ceilings still apply. |

Setup reads component defaults and overlays gateway and project choices. Preserve existing choices and show their source. Installing packages never grants spending, publishing or launch rights. Authorize the project, permitted work, accounts, limits and automatic pickup separately. Preview the already-labeled backlog too. With no grant, preview only. Revocation prevents new attempts.

## Before marking work ready

1. Draft tickets after research. Build the graph, inspect dependencies and rank the queue. Drafting or assigning priority starts nothing.
2. Optionally check Usage for available allowance and resets. Budget quotes work without reserving funds. Skip this interaction when defaults fit.
3. An authorized executor may adjust project token priority or propose a scoped ticket override. Apply an approved change against the current revision. Routing code always ranks accounts. No explanation or edit is required for unattended dispatch.
4. An executor can nominate low-risk, lower-priority work for public PRs. Check scope, disclosure and acceptance criteria. Only an authorized publisher may add `donate:open` under the [project policy](../../../../spec/volunteer-agents.md). Low priority alone grants nothing. Exclude public offers from automatic internal pickup. Hold competing labels and reconcile current comments, branches and PRs before returning work to the internal queue. No sole GitHub assignment is required.

**Advisory budget.** For a spending target, [the Budget skill](../integration/SKILLS.md#aiur-usage-budget) can compare dated usage with the target, estimate the next step and pause for reassessment. Report unknown or incomplete readings. Keep the estimate distinct from a strict limit. Parallel workers can see the same remaining balance. When a shared cap is required, [reserve once](../components/BO-25.md#v1-25-b) or verify an equivalent provider limit before admission. An advisory check cannot relax an existing cap. See the [skill preview](SKILL-PREVIEW.md).

## Automatic pickup

With zero active workers, an authorized project timer or event handler [starts the first worker](../integration/DESTINATIONS.md#who-starts-the-first-worker). The [same allocation rules](../integration/DESTINATIONS.md#allocate-ready-work) apply to direct claims, grouped offers and executor suggestions. None of these hints reserves work. Draining a gateway withdraws its unclaimed offers.

For coordinated work [measure landing capacity](../integration/LANDING.md#measure-capacity) before offering a new ticket. [Finish existing work](../integration/LANDING.md#dispatch-and-publish) first. Recheck the same decision at PR creation, even for a previously admitted worker. A shared intake pause covers cloud and manual paths too. A protected recovery operation still requires its own grant.

| Signal | Deterministic response |
| --- | --- |
| Authorized actor applies `to-do` | Repository Events observes a revision. The bus informs the workflow listener. A timer, duplicate delivery and outage replay request the same reconciliation. |
| Listener catches up | Reconcile existing runs first. Read trusted label provenance, project grant, mode, status, holds and prerequisites again. Reconsider blocked tickets on dependency, quota or capacity changes without relabeling. |
| Candidate reaches the front | Derive the ready queue from the graph and approved preferences. Respect resource shares and admission limits. [Check overlap at pickup](PLANNING.md#pickup). Attach to existing work or hold that scope for a decision. Other work can proceed. |
| Gateway is eligible | Inspect the [resource snapshot](#gateway-snapshot). Resolve model, release, effort and account against each possible gateway. Schedule only placements that fit the role, capabilities, communication, location, usage and cost constraints. |
| Placement wins | Acquire the exclusive claim and [bind its listeners](PROGRESS.md#follow-the-work). Recheck ticket and configuration revisions, grants, live capacity and funds. Bind any required reservations to one logical attempt. Prepare the isolated checkout. Deliver the role and permitted skills and tools. Start once. A losing gateway releases its own reservations only. |
| Reply is missing | Use [`recoverAttempt`](../components/BO-01.md#v1-01-c) with the original task key and last saved cursor. Reconcile the matched attempt, claim, reservations and session. Hold an uncertain start without launching again. Confirmed non-start releases its claim and funds under existing expiry rules. |

A wake cannot override a hold. Untrusted label provenance requires a trusted readiness decision for that revision. A removed label, revoked grant, pause or closed issue invalidates a pending start. For a running worker use existing pause, cancellation and recovery rules. A label edit alone never deletes work. Manual and automatic starts share admission and replay protection.

## Resolve by policy

Resolve each field from gateway defaults, repository choice, authorized ticket tags and any permitted unexpired run override in that order. Apply the [complexity rule and locks](MODEL-REGISTRY.md#resolve-a-model) at each scope. A model-only tag inherits effort. Resolve `latest` from a fresh trusted catalog and pin the exact release. Account preference cannot change the required model, permissions or billing source. Record the requested, resolved and observed choices separately.

Smart allocation uses deterministic evidence about expiring allowances. If the preferred route cannot be funded, use only a compatible preauthorized alternative. Otherwise queue the work until reset or an authorized change. Later edits affect new admissions. Retries keep the admitted pin. A fresh independent review resolves its own route and separation requirements.

## Parallel starts

One scheduling pass can yield several independent placements. Bind each attempt to its repository, ticket, step, claim generation and [specific option](../integration/DESTINATIONS.md#minimal-interface) before starting it. Bind the local boot or hosted connection revision. Record the request key before submission and keep provider acceptance separate from a confirmed start. Run each placement’s checks independently. A failed launch releases only its own confirmed unused reservations. Other starts and the remaining queue continue.

Runner [assembles the brief](DELEGATION.md#worker-brief) from the assigned role and confirms [skill delivery](DELEGATION.md#skill-delivery) before work. Tie the returned session and chat to that ticket and attempt. Preserve previous attempts on resume. A late reply from a superseded generation cannot take over the active ticket. Authorized helpers stay under the same grant and cannot create another writer.

Before admitting a child, [check the live grant](../integration/COORDINATION.md#child-ownership-at-admission). Resuming a ticket or replaying a receipt cannot extend the child's deadline.

**GitHub state across workers.** [GitHub Access](../components/BO-02.md#v1-02-a) shares identical reads only within the same effective visibility, account, repository, resource and query. Parallel workers reuse a recent permitted response or join one in-flight refresh. Keep the source revision and age visible. [Repo Events](../components/BO-17.md#v1-17-a) schedules refreshes from changes or a recovery sweep. An edit invalidates an older response, including a late fill after restart. Drop access on permission loss. A passive view reads locally. For a claim, review or merge, [obtain a live read for that decision](../integration/FRESHNESS.md). It cannot join a background refresh. Hold only the affected decision if evidence is missing. This cache is independent of the checkout cache.

## Before the first turn

**Full factory contract** · The host prepares a writer without a model call. Direct Runner users may still supply a verified checkout. A read-only review needs no writer branch. Before a coordinated start, observe the following in order.

| Stage | Owner | Required result |
| --- | --- | --- |
| Select and claim | [Scheduler](../components/BO-30.md) → [Work Claims](../components/BO-03.md) | One eligible option. One live writer for this ticket and all overlapping paths. Bind subscriptions, grant, budget, attempt and generation. |
| Pin the starting point | [Tickets](../components/BO-09.md) | Recover any existing attempt or PR first. Otherwise pin the approved target commit and ticket branch. Use the project's integration branch, such as `v1` for Aiur. |
| Prepare the checkout | [Workspace Manager](../components/BO-26.md) | One private worktree on that branch. Preserve the original registration, branch and edits on retry. A pre-existing name without ownership evidence is a hold. |
| Make the tools ready | [Prewarming](../components/BO-27.md) | Use the host's matching toolchain first. Otherwise restore a verified private copy or run approved cold setup. Finish path-specific steps and check the actual tools. A cache hit alone is insufficient. |
| Show the branch | Tickets → [Tracker](../components/BO-07.md) | Under project publishing authority, create the remote ref at the pinned commit. Read it back and link it once on the original issue. Never create an empty commit. Neither the branch nor the comment grants ownership. |
| Prepare the worker | [Runner](../components/BO-01.md) → [Skills](../components/BO-41.md) | Resolve the [current brief and skill grants](DELEGATION.md#worker-brief). Check the actual option, step, required tools and inputs against the live grant. Supply required text before work. Keep unrelated guides on demand. |
| Admit one start | Runner | Recheck the ticket, applicable base, writer, grant, workspace, delivery and limits. Use one original attempt key. Confirm delivery to that session before its first task action. |

**Warm the target.** On an approved base or setup-input change, invalidate incompatible material. Admit one build per eligible host and input key under [Host Capacity](../components/BO-28.md). A moving base requires a fresh decision for a new start. Never reset an active writer to refresh its cache.

**Keep effects recoverable.** Use a stable ticket name and a scoped creation receipt. For a remote worker, publication may precede local checkout. Compare the advertised ref, local commit and current claim before work. After a lost reply, reconcile the same effect by ticket, branch and generation. Require proof of authorship and identity for an existing notice. If the destination cannot enforce the current grant, use supervised publication. When publication is required, unresolved effects hold that start. Private projects may explicitly keep work local.

**Verify the sequence.** Race two workers, interrupt setup and lose the branch or notice reply. Expect one claim and one notice. Change the grant, checkout, role or required tool after preparation. Expect zero starts until refreshed. Recover any uncertain admission by the original key. Continue other independent tickets. Follow [checkpoint policy](CLOUD.md#published-work) after admission.

## Gateway snapshot

Inspect an [enrolled destination](../integration/DESTINATIONS.md#identity) and match a single worker option. A cloud adapter may offer reach only, or provider-managed admission with no numeric headroom. Keep unknown slot counts unknown. Queue only with a bounded grant and a durable recovery path. Include admitted and uncertain work in the outstanding limit.

A local inspection reports identity, boot, sample time, available session headroom and available heavy-command slots separately. Show how project reserves and existing leases affect the estimate. Never persist a suggested worker count from the report. Unknown or stale is not spare capacity. [Host Capacity](../integration/HOST-CAPACITY.md#the-smallest-change) checks the relevant resources again at each admission. [Scheduler](../components/BO-30.md) compares feasible placements and [optional work preferences](../integration/GATEWAYS.md#match-work-to-gateways). A worker’s next command independently obtains a lease for a scarce resource.

For example, a gateway with room for a session but no compiler slot can host a review. A compile waits or moves to an eligible host. Later observations may reverse that preference. An old observation cannot reserve a slot, release a lease or override the owner’s limits.

## Proof before implementation

Replay label added, duplicate, grant revoked, label removed, blockers cleared, capacity restored, changed account order and reconnect in different orders. Inject two gateways racing on the same ticket, an expired model catalog and an uncertain launch reply. Check at most one live claim and funded start per attempt, no billing change, no overcommit and eventual reconsideration of eligible work. Reuse existing ticket, claim, reservation, placement, role delivery and listener tests. Compare replay with manual startup under the same inputs. Use the [verification plan](../integration/VERIFICATION.md#design-for-verification) for races across durable owners.
