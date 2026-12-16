# Planning & tickets

[Review instructions](README.md) · [Common checks](DESIGN.md#common-checks) · [Registry map](REGISTRY.md)

These are draft boundaries. Evidence describes the cited revision. The checks are proposals for future verification.

- [BO-03 · Work Claims](area-03.md#bo-03)
- [BO-08 · Request Intake](area-03.md#bo-08)
- [BO-09 · Ticket Handling](area-03.md#bo-09)
- [BO-29 · Build Queue](area-03.md#bo-29)
- [BO-40 · Build Order](area-03.md#bo-40)

## BO-03

**Work Claims** · `work-claims` · `/aiur-work-start claim` · Wave 1 · Impact rank 2

Give one worker ownership of a ticket, even when two machines start together.

**Integration prerequisites**  —
**Direct dependents**  [BO-08](area-03.md#bo-08), [BO-09](area-03.md#bo-09), [BO-78](area-09.md#bo-78), [BO-30](area-05.md#bo-30)

Keep two machines from starting the same job. Race independent clients and verify a single owner before wiring up automatic launches.

Use one atomic claim for a repository and ticket across all participating lanes. Keep an explicit assignment separate from permission to run. Renew the active lease, then check the generation again before publishing. Reconcile any uncertain earlier result before taking over.

**Earlier evidence**  Ownership defaults to off. With GitHub ownership enabled, the ref records the gateway, daemon and generation. Its renewable 30-minute lease can expire. Another machine may reclaim it. An older record without an expiry lasts until upgraded. Postgres can add a second exclusion check.

**Example**  Route a late requirement to the agent already working on that ticket on the first machine.

**Skill guidance**  Acquire the ticket once, renew the current generation and recheck it before consequential writes.

C4 Scheduler & Lease · Lease / claim MPG-101 #7583 MPG-102 #7632 #7605 MPG-103 #7639 #7606 MPG-104 #7649 #7607 MPG-105 #7650 #7608 MPG-107 #7656 #7610 MPG-108 #7651 #7611 MPG-501 #7664 #7599 Postgres lease expiry gateway database coordination Beads · Registry [orchestration](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/orchestration.json)

[aiur-agent + ownership CLI](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/cli-operations.md#L439-L449) · [Durable ownership #7639](https://github.com/aiur-team/aiur/issues/7639) · [Delegation #7664](https://github.com/aiur-team/aiur/issues/7664) · [Ownership default](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/src/lib/aiur/config/schema/instance.ex#L54-L72) · [Atomic claim](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/src/lib/aiur/ownership/github_ref.ex#L1-L19) · [Lease expiry](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/src/lib/aiur/ownership/lease.ex#L1-L16) · [External lanes](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/website/docs-app/reference/cli-gateways.md#L39-L68)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to inspect the current owner and coordinate a handoff before requesting a claim.
- **Code**  Grant one lease per repository and ticket, advance its generation on transfer and reject stale publications.
- **Proposed change**  Keep assignment and permission to publish distinct so neither a chat message nor an agent’s confidence grants ownership.
- **Native alternative**  Accept a tracker’s atomic claim if two competing machines produce one owner and a stale owner cannot commit work.
- **MCP**  Look up the current owner through the work view. Acquiring or transferring a claim changes who can act.
- **Risk**  Two clients may act on different revisions of the same request.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/ownership/github_ref.ex#L229-L243)**  The GitHub reference implementation checks expiry before advancing ownership and rejects reclamation of a live lease.

**Review checks**

- Race two machines and a manual lane. Expire one owner, transfer control, then reconnect the original machine. Verify one accepted result and no stale writes.
- Race two machines for an expired claim and verify a returning worker with an old generation cannot publish.
- One authoritative lease per repository and work key across all participating hosts. Include manual lanes. Renew and fence by generation. On lost contact, hold contested starts and revalidate before publishing. Never use a chat acknowledgement as the lease.

[Back to build order](README.md#build-order)

---

## BO-08

**Request Intake** · `group-intake` · `/aiur-work-intake` · Wave 3 · Impact rank 11

Find existing work and active owners before creating, expanding or combining tickets.

**Integration prerequisites**  [BO-07](area-13.md#bo-07), [BO-03](area-03.md#bo-03)
**Direct dependents**  [BO-77](area-14.md#bo-77)

**Suggested sequence**  Follow [BO-15](area-02.md#bo-15) when practical.

Find existing tickets, earlier answers and active owners before filing anything. Read earlier Commands from Request Service or a read-only fixture. Extend a matching request once.

**Why group these capabilities**  All four decisions use the same request, related issues, active runs and open changes. Retrieve that evidence once and return the match reasons. Repeat the overlap check just before pickup.

Expose a read-only search and overlap check. Combining tickets requires an explicit write. Work Claims still arbitrates concurrent starts, even when both callers saw no match.

**Example**  “Autosave after a crash” matches an active recovery ticket. Propose adding the new requirement to that ticket and notify its current worker.

**Judgment and code** · 3/5 · Shared

- **Agent**  Compare requested outcomes with earlier answers, active work and existing criteria to identify genuinely new scope.
- **Code**  Search read-only, refresh the proposed target before writing and preserve decisions and dependencies during authorized consolidation.
- **Proposed change**  Let the skill judge semantic overlap while existing operations handle searches, current-owner checks and confirmed writes.
- **Native alternative**  Let the model find prior work and propose a merge of scope. Retire custom ranking when it catches duplicates without suppressing distinct requests.
- **MCP**  Find matching requests and active owners in scope. Keep filing and merging work separate.
- **Risk**  Two clients may act on different revisions of the same request.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/ticket_consolidation.ex#L36-L52)**  The consolidation routine copies context and moves dependency links before closing the duplicate.

**Review checks**

- Use a reviewed mix of duplicate, overlapping and distinct requests. Measure time to the correct owner, missed scope and false merges. A read-only check must leave every ticket unchanged.
- Ask again for a feature with one extra requirement and suggest extending the active ticket without changing it during discovery.
- Before creating or picking up work, check prior requests, overlapping scopes, active owners and decision receipts. Add scope to an existing request once. Test a repeated request from a different machine.
- Match a repeated finding to ongoing work. Separate symptom from confirmed cause. Never duplicate a proposed fix across gateways.
- Use an existing Command receipt. Never create another decision store.

### Request Intake · `request-intake`

Match incoming work to existing tickets and capture only what changed.

Check earlier requests, tickets and active work before creating anything. Return the status of a match, add new requirements to the existing record or explain why a separate task makes sense. Preserve the original request and notify the current owner of any changed scope. Intake covers work proposed to the team. Request covers questions an agent sends back for a decision.

**Earlier evidence**  Aiur has find, update and create with a short-lived receipt. Applying this across scripts and routing changes to the active owner are gaps.

**Example**  Add keyboard navigation to the open menu ticket when the creator asks for the menu again.

**Check**  Require the same correct scope, dependencies and ownership. Count missed and duplicate work.

**Skill guidance**  Attach new scope to a confirmed match. Explain any request to create separate work.

C1 Intake & Planner · Intake & planner · Registry [github](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/github.json), [executor-attention](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/executor-attention.json), [build-orders](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/build-orders.json), [skills](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/skills.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/cli-decisions.md#L6-L45)

### Related Work Search · `related-work-search`

Find existing work for a request, even when earlier tickets use different wording.

Search the existing work, approved answers and research text before asking, creating or resuming. Include source, revision, current owner and why each hit matters. A similar phrase can suggest a match. It cannot establish approval or grant a claim.

**Earlier evidence**  Aiur finds cached ticket matches. OGM adds project context with gm work search. A common read-only tool could serve both.

**Example**  Find an open autosave ticket when someone asks for recovery after a crash.

**Check**  Ask for a change in scope twice. Time until one correct owner has all the requirements. Check missed duplicates and false matches against reviewed examples.

**Skill guidance**  Search work, decisions and research passages. Cite matches and identify missing sources without writing.

C1 Intake & Planner · Intake & planner Obsidian knowledge Markdown prior decisions synonyms · Registry [github](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/github.json), [executor-attention](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/executor-attention.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/apis/github-agent-cache.md#L159-L191) · [Aiur ticket commands](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/cli-decisions.md#L6-L45)

### Work Overlap Check · `work-overlap-check`

Check whether another agent is already working on the same ticket or nearby changes.

Before starting or resuming, compare the intended outcome and planned edits with active work. Identify who owns the ticket and which changes might interfere. The result helps the caller claim available work, coordinate a shared edit or pass new scope to the current owner.

**Earlier evidence**  Aiur can hold configured hot paths. A strong overlap can raise a nonblocking question. Scratch scripts need the same check before edits.

**Example**  Warn two agents about overlapping edits to the same database migration.

**Check**  Require the same correct scope, dependencies and ownership. Count missed and duplicate work.

**Skill guidance**  Report active owners and paths likely to conflict. Leave acquisition to Work Claims.

C4 Scheduler & Lease · Scheduler · Registry [orchestration](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/orchestration.json), [executor-attention](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/executor-attention.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/orchestrator/dispatch_policy/overlap.ex#L8-L31) · [aiur-agent + ownership CLI](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/cli-operations.md#L439-L449)

### Ticket Consolidation · `ticket-consolidation`

Combine confirmed duplicate tickets without losing requirements or work history.

Select a primary ticket and review the requirements, dependencies and linked work on each confirmed duplicate. The tool brings unique details into the primary ticket and leaves references on the others. It flags active pull requests that still need a decision from their owners.

**Earlier evidence**  Aiur has an explicit consolidate command. It needs the daemon and leaves the related PRs open.

**Example**  Carry a keyboard shortcut requirement from a duplicate into the original feature request.

**Check**  Require the same correct scope, dependencies and ownership. Count missed and duplicate work.

**Skill guidance**  Preview the surviving ticket and retained requirements before requesting any changes.

C3 Ticket Core · Ticket Core · Registry [build-orders](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/build-orders.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/cli-decisions.md#L25-L30) · [Aiur ticket commands](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/cli-decisions.md#L6-L45)

[Back to build order](README.md#build-order)

---

## BO-09

**Ticket Handling** · `group-tickets` · `/aiur-work-start ticket` · Wave 3 · Impact rank 12

Explain a ticket’s next action, carry it out once and resume from recorded evidence.

**Integration prerequisites**  [BO-01](area-04.md#bo-01), [BO-03](area-03.md#bo-03), [BO-07](area-13.md#bo-07)
**Direct dependents**  [BO-78](area-09.md#bo-78)

**Suggested sequence**  Follow [BO-08](area-03.md#bo-08) when practical.

Replace repeated nudges with one replayable next action. Resume a run or reattach a pull request after interruption without creating another worker.

**Why group these capabilities**  The worker and the recovery pass should ask the same question about the same ticket. One rule evaluates prerequisites, owner, run, PR and review evidence. A thin ticket handler can then request the permitted action.

Offer a read-only decision with no worker attached. For execution, call Work Claims and Agent Runner only as needed. Store run status with the runner and workflow progress with the engine. Never mirror them as another set of ticket labels.

**Example**  A worker exits after opening a PR. The next check finds the existing PR and requests review without starting another run.

**Judgment and code** · 4/5 · Code-led

- **Agent**  Investigate contradictory evidence or exhausted recovery attempts and propose a bounded next action for the unresolved case.
- **Code**  Compute the next permitted action from current facts, reconcile prior effects before retrying and deduplicate repeated events.
- **Proposed change**  Replace individual rescue loops with one replayable decision function that works without a supervising agent.
- **Native alternative**  Let a native task runtime resume its own work. Keep cross-tool reconciliation until an interrupted launch or merge can be recovered once.
- **MCP**  Explain a ticket’s current blocker and next permitted action. Advancing the ticket has a different effect.
- **Risk**  Two clients may act on different revisions of the same request.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/pr_lifecycle/rework_requeue.ex#L278-L308)**  The rework worker separately handles changed contributions and base-only merges, including a dedicated alert for unchanged work.

**Review checks**

- Compare direct background agents through accepted merge. Simulate an interrupted response and a duplicate event. Require one worker and the same checks. Count stalled time and retries.
- Replay a merge event against a stale review label and reconcile once without relaunching a worker or requesting rework.
- Dry-run the next action against a pinned transition policy. Replay a duplicate review, late CI for the previous commit, a closed worker with an open PR and a lost merge response. Reattach before retry. Never use labels as a second journal.

### Ticket Rules · `ticket-rules`

Explain what can happen next on a ticket and who can take that action.

Supply a ticket, its current evidence and the rules for the project. Return the allowed actions, who can take them and any unmet requirements. A script or dashboard can preview the outcome of a proposed change before updating the ticket.

**Earlier evidence**  Rules are spread across the application. The registry has no dedicated ticket core.

**Example**  Explain which review is still required before a particular fix can enter the merge queue.

**Check**  Require the same correct scope, dependencies and ownership. Count missed and duplicate work.

**Skill guidance**  Return the next permitted action, its reason and prerequisite evidence without changing the ticket.

C3 Ticket Core · Ticket Core · Registry [orchestration](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/orchestration.json), [tracker](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/tracker.json)

[Source](https://github.com/aiur-team/aiur/blob/9ebb7c9c08d872c27281db10d98caa0212d76210/docs/research/2026-12-15-component-library-review.md) · [aiur-run](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/.claude/skills/aiur-run/SKILL.md)

### Ticket Reconciler · `ticket-reconciler`

Find work that stopped progressing and choose one safe next action.

Re-read the claim, run result, PR and checks. Ask the same ticket rule used at dispatch for the next permitted action. A workflow step owns its retry limit. Surface one unresolved exception when the evidence runs out.

**Earlier evidence**  The automatic exits initiative covers stalled states. A small standalone reconciler that can run from a listener or timer is proposed.

**Example**  A worker exits after opening a PR. Attach the existing PR to the ticket and continue review without running the worker twice.

**Check**  Verify the intended next action, deadline and terminal outcome. Count missed wakes, repeated work and unnecessary waits.

**Skill guidance**  Explain the evidence, proposed repair, retry limit and escalation owner.

C3 Ticket Core · stuck tickets stall recovery loop state machine self healing · Registry [orchestration](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/orchestration.json)

[Automatic exits #8426](https://github.com/aiur-team/aiur/issues/8426) · [Observed incidents](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/nuc-findings/incidents.md)

### Ticket Worker · `ticket-worker`

Check scope and ownership before starting an agent on a ticket.

Read the latest request and look for other workers handling the same ticket or overlapping changes. Reserve the work before launching a run and link that run to its owner. Route later changes to the same worker and record whether they arrived.

**Earlier evidence**  Worker launch and ticket logic are coupled. A reusable start check for scripts and the factory is proposed.

**Example**  When two machines pick the same bug, let one start and show the other who claimed it.

**Check**  Start at the original request, including any ticket creation. Require the same accepted changes and review policy. Stop at the last verified merge. Count every abandoned job, duplicate and retry.

**Skill guidance**  Ask for the next action. Launch only after eligibility, overlap and ownership checks.

C5 Run Supervisor · Registry [agent-runner](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/agent-runner.json), [orchestration](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/orchestration.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/apis/github-agent-cache.md#L159-L191) · [aiur-agent + ownership CLI](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/cli-operations.md#L439-L449)

[Back to build order](README.md#build-order)

---

## BO-29

**Build Queue** · `group-queue` · `/aiur-build-queue` · Wave 2 · Impact rank 22

Set work order, machine-time shares and weekly provider allowances by initiative.

**Integration prerequisites**  [BO-04](area-14.md#bo-04)
**Direct dependents**  [BO-30](area-05.md#bo-30)

Set machine time and weekly allowance independently for OGM and Aiur. Give every gateway the same revision of the targets, holds and queue order.

**Why group these capabilities**  Priority changes are edits to the same ordered work. Give the queue one revision history and one conflict rule for operator changes, holds and weights.

Build Queue owns the versioned targets and holds. The Scheduler assigns machine time. Spend Limits reserves allowance against the Usage Ledger and fresh Quota Monitor windows. Configuration composes defaults. Build Order owns dependencies.

**Example**  Give OGM more machine time while protecting Aiur’s weekly allowance. Check both hosts applied the same revision.

**Judgment and code** · 4/5 · Code-led

- **Agent**  Translate a shifting priority into a proposed reorder and explain which work would move back.
- **Code**  Apply an authorized edit once, record its revision and distinguish a local receipt from confirmation by a peer.
- **Proposed change**  Keep priority suggestions optional and local edits independent of synchronization, scheduling and dependency construction.
- **Native alternative**  Use the tracker’s queue when shared ordering, holds and effort shares survive edits from two clients. Remove the separate ordering layer.
- **MCP**  Read the order and holds in one queue. Reordering or unblocking changes shared work.
- **Risk**  Two clients may act on different revisions of the same request.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/intent/writer.ex#L10-L22)**  Intent Writer validates and timestamps a change, appends it locally and then prompts the synchronization process.

**Review checks**

- Edit the two shares independently. Verify the effective revision on both hosts, stale edits, offline behavior and no duplicate reservations.
- Move a ticket while offline, reconnect and replay the same edit. Both clients must converge without a second move.
- Edit weekly shares per provider pool independently from the machine-time target. Preview both projects before committing one revision. Show applied, pending and stale peers. Existing reservations count after an edit.

### Build Queue · `build-queue`

Prioritize upcoming work and see which tasks are ready, waiting or on hold.

Inspect a list of work and its prerequisites, then move an item, place a hold or release one. Return the updated order and the reason each blocked task is waiting. The caller can verify the exact change before a scheduler picks up the work.

**Earlier evidence**  The queue exists in Aiur. Reliable receipts for edits are a proposed addition.

**Example**  Move a release fix ahead of new features while keeping its required tests in place.

**Check**  Require the same correct scope, dependencies and ownership. Count missed and duplicate work.

**Skill guidance**  Read or edit the requested order and verify the resulting revision.

C1 Intake & Planner · Intake & planner · Registry [build-queue](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/build-queue.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/cli-operations.md) · [aiur-run](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/.claude/skills/aiur-run/SKILL.md)

### Shared Priorities · `shared-priorities`

Keep the work order you choose in sync across participating machines.

Record an operator’s changes to project priorities and desired work, then share them with connected machines. Track which revision each machine has received so an offline worker can catch up and a supervisor can spot disagreements. Give human edits priority. Reconcile offline changes deterministically, then verify both sides converge. Keep relative effort shares separate from hard limits and urgent ordering. Support a fleet-wide compute target and separate provider-window shares per initiative. Preview lower limits against in-flight reservations. A disconnected gateway must refresh before spending against a shared allowance.

**Earlier evidence**  The prototype models relative effort. Current main documents project effort weight as stored only. A weekly provider split by initiative is proposed.

**Example**  Move a release blocker ahead of experiments and verify both machines received the change.

**Check**  Check the same projects, machine identities, observations and owners. Include a peer outage and replay.

**Skill guidance**  Report the desired revision and which peers have acknowledged it.

C10 Gateways view · — MPG-403 #7596 MPG-404 #7636 #7626 MPG-405 #7646 #7627 · Registry [intent](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/intent.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/intent.json) · [Effort shares #8050](https://github.com/aiur-team/aiur/issues/8050)

[Back to build order](README.md#build-order)

---

## BO-40

**Build Order** · `group-build-order` · `/aiur-build-order` · Wave 2 · Impact rank 35

Turn a plan into tickets and parallel work. Open a saved dependency tree with just the renderer.

**Integration prerequisites**  [BO-04](area-14.md#bo-04)
**Direct dependents**  [BO-58](area-10.md#bo-58)

**Suggested sequence**  Follow [BO-08](area-03.md#bo-08) when practical.

Turn an approved plan into parallel work with genuine blockers. Share one graph between a headless planner and a separately released renderer.

**Why group these capabilities**  The planner produces the same versioned graph that the renderer reads. Keep one definition for prerequisites, waves and gates.

Ship the headless planner and the Build Order Renderer as separate packages with independent releases. The renderer accepts saved graphs without the planner, tracker or Dashboard. The planner can run without a browser. The headless operation selects a graph slice. Membership and prerequisites stay separate. A consumer can display one epic or feature without loading the Dashboard. Automatically tag tracks and steps with role IDs using project rules. Show inherited and suggested roles separately. A role never creates a graph edge on its own.

**Example**  Select a feature inside an epic, inspect a blocker from another feature and return to the same place.

**Release independently**  `build-order`, `build-order-renderer`

**Judgment and code** · 3/5 · Shared

- **Agent**  /aiur-build-order reviews existing work and decides which outcomes deserve tickets, which require predecessors and which can proceed together.
- **Code**  Validate dependency types and references, reject cycles and derive waves and critical paths from the approved graph.
- **Proposed change**  Let the agent plan and let code check the graph, with the renderer independently usable against a saved file.
- **Native alternative**  Let a model decompose work and use its own graph view. Reuse a small graph validator for real blockers, cycles and ownership.
- **MCP**  Return a saved graph revision and the dependencies blocking one item. Keep ticket creation separate.
- **Risk**  Two clients may act on different revisions of the same request.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/aiur-build-order/src/parse.js#L232-L256)**  Aiur’s graph parser checks edge types and endpoints and distinguishes ticket dependencies from external gates.

**Review checks**

- Validate an acyclic plan headlessly, reject a cycle and render the saved graph in a fresh client without the planner. Compare blocked reasons, gates and critical path against the same plan reviewed by a direct agent. Test an external blocker, shared ticket, stale graph, keyboard navigation and mobile return. Verify the same slice in a CLI result and embedded panel.
- An agent suggests doing two independent tasks in sequence, but both stay in the first wave until a prerequisite is recorded.
- Reference existing experiment:feature membership. Test a shared prerequisite, two isolated variants and a blocked arm. Never turn study membership into a new build dependency.
- Assign roles to parallel tracks from a project mapping. Show source, active step, a corrected suggestion and an unavailable tool. Keep the same dependency graph. Resolve any required skills at launch through Agent Roles.
- Project one permitted graph by epic, feature and ticket. Reuse scoped graph data. Preserve external blockers and distinguish filters from dependency edges.
- Release each half independently. Test the service or tool without a browser, the view without the local backend, and a supported combination. Verify that either package can update alone.

### Build Order · `build-order`

Break an approved plan into tasks and show which can run together.

Start with a plan and any tickets already covering it. Map the remaining work to small tasks, each with a clear way to check completion. Record both prerequisites and tasks that must take turns so a team can review the sequence before picking up work. Offer Build Order Renderer as the optional view. Plan creation and validation work headlessly. Project a permitted graph by epic, feature or ticket. Preserve external blockers and distinguish membership from dependency. Let CLI, API, renderer and embedded hosts use the same selection. Automatically tag tracks and steps with role IDs using project rules. Show inherited and suggested roles separately. A role never creates a graph edge on its own.

**Earlier evidence**  The web endpoint calls BuildOrdersCLI.build. Both paths share a published format. The component should own the projection and its refresh policy.

**Example**  Build a save format first, then develop autosave and manual saves in parallel.

**Check**  Require the same correct scope, dependencies and ownership. Count missed and duplicate work. Preview automatic role tags on a feature, override an inherited suggestion and confirm the prerequisites stay the same.

**Skill guidance**  Start from the approved plan. Check existing work before proposing any tickets.

C1 Intake & Planner · Intake & planner · Registry [build-orders](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/build-orders.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/.claude/skills/aiur-build/SKILL.md#L108-L114) · [Build Order web endpoint](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur_web/controllers/build_order_api_controller.ex#L20-L28) · [build-order + aiur-build](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/build-order/SKILL.md) · [Role assignment example](https://github.com/aiur-team/aiur/blob/research/aiur-v1-component-review/docs/research/2026-12-15-aiur-v1-component-review/AGENT-ROLES.md)

### Build Order Renderer · `build-order-renderer`

Draw a dependency graph from an existing plan and share it as a page or image.

Open a saved Build Order as a page, panel or SVG. Show which tasks can start together, which must wait and the exact dependency edges. Publish this view separately from the Build Order planner. A host can embed it without installing the planner or starting a dashboard. Reuse the selected graph. Support Focus, Compact, fit, keyboard navigation and a mobile switch between tree and details. Preserve outside blockers and unknown coverage.

**Earlier evidence**  A renderer package exists. It consumes a plan created elsewhere.

**Example**  Attach a diagram to a pull request showing why the database change goes first.

**Check**  Give each path the same user task and data. Include integration time, keyboard access, correctness and time to task completion.

**Skill guidance**  Render a saved plan and verify its dependency edges. Keep planning outside the renderer.

C11 Surfaces · UI packages · Registry [aiur-build-order](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/aiur-build-order.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/concepts/build-orders.md) · [Shipped fifth view](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/website/docs-app/guide/gui.md#L129-L135) · [Canvas view list](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/docs/design/aiur-dashboard-prototype/vendored/project/Main.dc.html#L1904-L1905) · [Focus controls](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/docs/design/aiur-dashboard-prototype/vendored/project/Main.dc.html#L136-L149) · [Outside blockers](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/docs/design/aiur-dashboard-prototype/vendored/project/Main.dc.html#L898-L913)

[Back to build order](README.md#build-order)
