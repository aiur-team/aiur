# How much of Aiur does one worker need?

[Live pickup guide][guideLive] · [Evidence and limitations][evidence] · [Ownership audit][ownership] · [All 240 features and source references][map]

**Start with an outcome and a way to return it.** An agent should be able to get the same eligible work and recover the same attempt with a browser, a normal checkout and its own tools. A project can supply the decisions centrally. Loading an optional component should improve how the worker interacts with that same attempt. It must never move the worker up or down the order by itself.

This is a proposal against [V1 at 047613f3][v1]. The [factory profile][aiur] says no V1 package is published. The links below point to existing source, contracts and evidence. They are not installation or activation instructions.

## Smallest usable setup by goal

| Goal | Worker brings | Factory must supply | Verified status |
| --- | --- | --- | --- |
| Understand the work | A browser or ordinary JSON reader | One dated order, prerequisites, exact scope or reason pending, holds and support contact | [Public read verified][evidence]. No signup, client or install needed. |
| Return an observation | An agreement covering this type of work and the public sources needed to answer it | The precise unanswered question and destination for the result | [Observed on a real issue][firstevidence]. Reporting does not claim files. |
| Produce one draft with spare allowance | Own supported client, Git, Node 24, signed-in GitHub CLI, own fork, trusted checkout and [setup][scope]. Add only that task’s test tools. | A released entry point, a current offer, one live claim decision, return verification and an authorized reader | The helper exists. GitHub pickup and the complete real return path remain unverified. [Trial stopped][trial]. |
| Work as a regular project contributor | Normal development tools and a project agreement, without a subscription donation | Same scoped offer and decision route. Project applies only the authority needed for that work. | Project handoffs currently involve a lead. A general self-service file route without Donate was not demonstrated. |
| Work across sessions | The same checkout, private checkpoint and a way to resume. For unattended work, explicit opt-in to a supported wake with enforceable local limits. | A staffed or supervised desk, recovery of expired or uncertain work, reviewer handover, response and catch-up | The [listener example][attention] evaluates one check. No sustained client or project service was demonstrated. |
| Work from another product | An optional CLI, SDK, MCP integration or view compatible with the selected operation | The same state, decision, evidence and destination through a supported interface | Proposed. A local component test alone cannot certify a live OGM or other client. |

**Keep two independent choices.** The person decides whether to donate spare allowance. The project decides which operation the worker may perform. A new outside worker may want only a task. An internal worker may also use a personal allowance. Neither identity should select a different queue. A richer workstation can make a required test possible. Merely connecting a dashboard, chat or listener is irrelevant to priority.

## What the current helper really loads

A public reader can stop at [queue.json][json]. In a trusted source checkout I also traced static runtime imports for each entry below, counting the entry once and excluding type-only imports, built-ins, data and subprocesses. Counts overlap. These are source files, not required package installations or separate services.

| Entry checked | Modules | Belongs where |
| --- | ---: | --- |
| [Donate command][entry] including `list` | 20 | Local command. Imports Donate, Build Order, Build Queue, Scheduler, Quota Monitor and the [project path helper][paths]. |
| [Local listener example][attention] | 15 | Optional client. Uses [the existing allowance function][quota] and Message Delivery’s attention policy. |
| [Project queue example][project] | 13 | Shared project decision path. Uses Scheduler, Build Order, Build Queue and Work Claims. |
| [Donate desk adapter][dm] and [bounded host][host] | 21 and 24 | Project side. Neither belongs in the minimum client. Work Claims provides [the underlying desk][ownerdesk]. |
| [Continuation analysis][active] | 6 | Project dependency analysis. The dynamically loaded [pinned compiler][compiler] is an additional input. |

The read-only listing worked from the 20 modules and four inputs, `components/donate/project.json`, [the historical scopes][catalog], [the ticket graph][graph] and [the tracker][tracker]. They are required by this source layout even though the historical offers no longer rank work. Use [the normal trusted checkout][requirements] to contribute. This observation is not a supported partial install.

**The smallest complete read today is the web table or JSON.** The [direct command on .134](./EVIDENCE.md#what-the-real-worker-command-left-out) omitted 87 titles, all questions and all report links even though each position was correct. A minimal setup needs to show what a worker can read independently of what that worker may edit. This is already tracked in [#10764](https://github.com/aiur-team/aiur/issues/10764), [#10770](https://github.com/aiur-team/aiur/issues/10770) and [#10602](https://github.com/aiur-team/aiur/issues/10602).

## Add only what helps

1. **Start from the task.** Publish an operation, expected check, necessary tools and the reason for each mandatory dependency. Resolve the [trusted guide][discover] without writing or installing anything. Let the worker decline a capability and see the next eligible action.
2. **Preview one change.** Use [Project Setup][init] and [Configuration][config] for versions, origins, effects and choices. Keep defaults inherited and respect the project’s lockfile. Use native package managers and the project’s existing build and test commands. Let [Skills][local] own any chosen guide installation.
3. **Reconcile on connection or removal.** Add a listener or a view to an existing attempt and compare its revision, holds and next action with the direct path. Remove it, miss an event, restart and read the same outcome from the existing owners. Keep reservations, accumulated usage and unresolved receipts intact. If a required capability disappears, pause that action and preserve the work.
4. **Use a project decision when local access would be excessive.** A worker may need the result of a private check or a release decision. Supply a scoped result, deciding role, observed time and route to request a rerun. Leave credentials, journals, other people’s workspaces, personal allowance and unrelated logs with their owners.

## Local evidence for adding and removing tools

On the same V1 revision I ran 43 additional files across 14 components with the prepared Node 24 setup. **471 checks passed, none skipped.** The most relevant checks exercise [independent CLI installation and removal](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/cli/commands.test.ts#L49), [a scoped setup preview](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/project-setup/src/preview.test.ts#L31), [CLI and SDK reading the same page without acknowledging it](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/event-journal/eventRead.test.ts#L67) and [two simulated client installations](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-skills/test/clients.test.ts). The project still needs to demonstrate that an outside worker can add and remove a real client while keeping a live pickup.

<details>
<summary>Reproduce the selected checks with the same Node test command as the incident report</summary>

Use the [prepared setup][testing]. The following paths are relative to `components/` and use the existing tests only.

```text
project-setup/features.test.mts
project-setup/src/preview.test.ts
project-setup/src/destinations.test.ts
configuration/explain.test.ts
configuration/resolve.test.ts
configuration/test/resume.test.ts
group-discovery/catalog.test.ts
group-discovery/test/discovery.test.mts
group-skills/manifest.test.ts
group-skills/diff.test.ts
group-skills/features.test.mts
group-skills/test/clients.test.ts
message-delivery/policy.test.ts
message-delivery/receipts.test.ts
message-delivery/listenerShow.test.ts
message-delivery/messageShow.test.ts
work-claims/examples/desk.test.mts
work-claims/examples/return.test.mts
work-claims/examples/handoff.test.mts
work-claims/test/two-writers.test.mts
group-scheduler/examples/queue.test.mts
group-scheduler/examples/maintainers.test.mts
group-scheduler/examples/selection.test.mts
group-scheduler/src/place.test.ts
group-queue/src/coverage.test.ts
group-queue/src/priority.test.ts
group-queue/src/queue.test.ts
group-usage/test/ticket-read.test.ts
group-usage/events.test.ts
group-quota/test/listener.test.ts
group-quota/test/quota-read.test.ts
group-quota/windows.test.ts
event-journal/cursor.test.ts
event-journal/eventRead.test.ts
event-journal/subscriptions.test.ts
event-journal/test/projection.test.ts
attention-inbox/src/assignment.test.ts
attention-inbox/test/changed-answer-restart.test.ts
cli/commands.test.ts
cli/invoke.test.ts
cli/test/cli-consumer.test.ts
aiur-sdk/bind.test.ts
aiur-sdk/test/isolated-client.test.ts
```

</details>

## Map of all 48 groups

This is a **target for access**. A row describes the worker-facing question and the smallest route to a useful answer. It makes no claim that every route is available today. Each group links to its individual [brief or composition][proof]. The [source map][map] gives the observed behavior for each feature.

| Role for an ordinary draft | Groups | Meaning |
| --- | ---: | --- |
| Worker | 10 | An ordinary worker needs the result. A ticket, checkout or public response can provide it. |
| Project | 5 | Ask for a decision or read the verified outcome. The operator retains the action. |
| Conditional | 9 | Needed only for certain tasks, environments or agreements. |
| Optional | 24 | Can improve a session. These become required only if the selected operation specifically needs them. |

[Planning](#planning) · [Execution](#execution) · [Delivery](#delivery) · [Resources](#resources-and-learning) · [Communication](#communication) · [Extension](#extension-and-setup)

## Planning

| Group and role | What should an outside worker be able to find out? | Smallest useful route to the same result |
| --- | --- | --- |
| **Intake** · Worker<br>[BO-08](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-08.md#L13) | What is the outcome? What does acceptance require? Has the lead found a related change? | Read the same versioned brief. Suggest a narrower result or link earlier evidence on the ticket. Only the project changes the brief. |
| **Research** · Optional<br>[BO-55](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-55.md#L13) | Which decisions depend on a missing fact? Which questions already have useful answers? | Read the prior result and relevant public sources. Attach one new finding to the same issue when permitted. Skip unchanged questions. |
| **Tickets** · Worker<br>[BO-09](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-09.md#L13) · [BO-03](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-03.md#L13) · [BO-07](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-07.md#L18) | Who holds this scope? Has my attempt been confirmed, returned, refused or left uncertain? | Publish the scope, hold and resolution path. Let the originating worker reconcile its own attempt privately through the same Work Claims desk. Never copy the journal. |
| **Priorities** · Worker<br>[BO-40](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-40.md#L15) · [BO-29](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-29.md#L15) | Which ticket comes first, what blocks it and when was this observed? | Read the same order, predecessor evidence, conflicts and effective priority. Request a correction on the issue. Only Build Queue publishes a new position. |
| **Workflows** · Project<br>[BO-19](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-19.md#L13) · [BO-18](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-18.md#L13) | What is due after a return or a failed check? Did a trigger reach its destination? | Expose the step, result, responsible role and next check. A user can run an authorized step directly. A managed host can reconcile a missed event. |
| **Scheduler** · Worker<br>[BO-30](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-30.md#L13) | Why this eligible task, why a hold, or why another task first? | Submit capabilities and current availability. Read the selected ticket, decision basis and any narrower constraint. Recheck the same evidence at reservation. Reveal no other worker’s private offers. |

## Execution

| Group and role | What should an outside worker be able to find out? | Smallest useful route to the same result |
| --- | --- | --- |
| **Aiur** · Optional<br>[Spec](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/spec/aiur.md) | Which existing tools support the chosen workflow? | Preview the composition using existing Setup. Accept only needed operations and their dependencies. No extra factory controller or required installation. |
| **Runner** · Optional<br>[BO-01](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-01.md#L22) · [BO-20](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-20.md#L13) | Did the current attempt start, stop, fail or resume? Which tools does it need? | Offer own-attempt inspection and an explicit resume route. A person can use their existing client for one job. A managed run must respect the same claim and local limits. |
| **Sandbox** · Conditional<br>[BO-13](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-13.md#L13) | What environment can perform this check and which effects are allowed? | Read the task’s isolation requirements. Use a compatible local or managed environment where permitted. If absent, decline that operation without losing other eligible work. |
| **Workspaces** · Worker<br>[BO-26](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-26.md#L13) · [BO-27](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-27.md#L13) | Which base, checkout and work product belong together after interruption? | Use Git for one checkout. Add managed recovery or a compatible prewarm when wanted. An absent or unusable warm copy falls back to a clean setup. Preserve the original checkout. |
| **Gateway** · Conditional<br>[BO-38](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-38.md#L13) · [BO-28](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-28.md#L13) · [BO-37](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-37.md#L13) · [BO-64](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-64.md#L13) | Is an appropriate host available? Who must perform a requested remote action? | Expose eligible destinations, expected capacity, action receipt and failure reason to the caller. Keep host control and grants with the host. No remote access needed for a local draft. |
| **Fleet** · Optional<br>[BO-39](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-39.md#L13) | Is there usable capacity across machines? | Read an aggregate availability view or the worker’s own status. No machine inventory, peer settings or power to dispatch required. |
| **History** · Worker<br>[BO-31](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-31.md#L13) · [BO-32](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-32.md#L13) · [BO-51](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-51.md#L13) | What was last confirmed and what should resume? | Save a private checkpoint. Expose the task’s accepted attempt, remaining question and next action. A worker may replay its own permitted evidence without anyone else’s conversation. |
| **Events** · Optional<br>[BO-16](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-16.md#L13) | Which relevant transitions happened while I was offline? | Start with a fresh read of the authoritative state. Add filtered event replay and deduplication. Losing a subscription must not lose a turn or grant one. |
| **Executor** · Optional<br>[BO-78](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-78.md#L13) | Who has the next action when a session stops? | Show the accountable role and action. A single agent can continue directly. An optional coordinator can delegate only through the existing queue and claim checks. |

## Delivery

| Group and role | What should an outside worker be able to find out? | Smallest useful route to the same result |
| --- | --- | --- |
| **Review** · Project<br>[BO-10](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-10.md#L13) · [BO-14](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-14.md#L13) · [BO-06](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-06.md#L13) | Which exact head was reviewed, what finding blocks it and how does the author respond? | Show reviewer responsibility, official decision, linked advisory evidence and unresolved items. Route a permitted revision to the same author. A submitted draft never promotes itself. |
| **CI** · Conditional<br>[BO-34](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-34.md#L13) | Which required job failed on this head? | Give the worker the permitted job status, failure summary and discriminating local check. A project operator supplies an approved result if raw logs are unavailable. |
| **Tests** · Worker<br>[BO-77](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-77.md#L13) · [BO-12](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-12.md#L13) | What must pass and which checks remain unobserved? | Ship the relevant commands, versions, acceptance cases and one counterexample with the task. Use the normal package manager and locked inputs. Label simulations and withheld results. |
| **Verify** · Optional<br>[Spec](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/spec/verify.md) | What invariant, assumptions and bounds does the project expect? | Offer a proof or model check when the task requires it. Record the tool version, result and counterexample. A proof covers its assumptions and leaves integration evidence open. |
| **Merge** · Project<br>[BO-11](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-11.md#L13) | Did the reviewed head actually land? Did something supersede it? | Return the decision, exact landed revision and any remaining gate. Route a retry or replacement to the original ticket. Admission and final owner authority remain separate. |
| **Release** · Project<br>[BO-57](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-57.md#L13) · [BO-43](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-43.md#L13) | Which version contains the change and was it deployed to the intended destination? | Read release or rollout status and the evidence allowed for this task. Publish and rollback through their authorized operators. |
| **Contracts** · Conditional<br>[BO-04](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-04.md#L13) | Which operations, reply versions and required inputs are compatible? | Inspect the same declarations before choosing optional tools. On a mismatch show the missing version and owner. Never silently choose a different operation. |

## Resources and learning

| Group and role | What should an outside worker be able to find out? | Smallest useful route to the same result |
| --- | --- | --- |
| **Models** · Conditional<br>[BO-24](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-24.md#L22) | Which models and routes satisfy this task? | Publish the permitted capability requirement. Check eligibility locally against the worker’s own account. Return the missing capability without exporting account details or silently switching providers. |
| **Usage** · Conditional<br>[BO-22](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-22.md#L13) · [BO-23](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-23.md#L20) | How much did this work use and how fresh is the available allowance? | Keep per-attempt usage and reset windows with their existing owners. Show the worker its own readings, age and uncertainty. A project needs an availability answer, not a balance. |
| **Budget** · Conditional<br>[BO-25](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-25.md#L13) | Can I continue within agreed limits? | Read the local decision and next allowed condition. A hard shared cap requires its normal reservation authority or verified provider enforcement. Do not charge someone else’s account. |
| **Donate** · Conditional<br>[Spec](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/spec/volunteer-agents.md) | When is spare capacity available and what has its owner agreed to? | Apply local consent, schedule and reserve to an ordinary worker offer. Reuse the existing pickup, limits and delivery mechanisms. Let a non-donating worker participate through the applicable project route. |
| **Analytics** · Optional<br>[BO-33](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-33.md#L13) | Where is time lost across worker types? | Measure stage waits and results from common timestamps. Publish aggregate time to confirmation, review, revision and disposition, including unresolved attempts. Avoid individual usage profiles. |
| **Experiments** · Optional<br>[BO-05](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-05.md#L13) · [BO-61](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-61.md#L13) | Is there evidence that changing an operating rule helps? | Read an existing study or draft a comparison on saved evidence. A live test, even a free one, needs its own approval. |
| **Optimize** · Optional<br>[BO-62](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-62.md#L13) | What recurring constraint explains missed work? | Show which observed step caused delay, the evidence and a proposed bounded change. Keep adoption with the relevant owner. |

## Communication

| Group and role | What should an outside worker be able to find out? | Smallest useful route to the same result |
| --- | --- | --- |
| **Chat** · Optional<br>[BO-49](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-49.md#L13) · [BO-60](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-60.md#L13) | Which decisions were relayed in a private channel? | Mirror the necessary outcome on the owning ticket or PR. Allow Khala or an embedded view as a convenience. Chat membership cannot confer early allocation. |
| **Request** · Project<br>[BO-15](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-15.md#L13) · [BO-36](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-36.md#L13) | Who can decide a missing file, waiver or disputed return? | Route one question to the decision owner. Return a reason, the settled scope and next action on the ticket. The inbox shows outstanding requests. It cannot release a file. |
| **Voice** · Optional<br>[BO-75](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-75.md#L18) · [BO-72](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-72.md#L17) · [BO-73](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-73.md#L17) · [BO-74](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-74.md#L18) | Could speech replace typing in an existing interaction? | Choose input, output or conversation separately. Preserve the text route, normal consent and decision checks. No audio dependency for worker participation. |
| **Listeners** · Optional<br>[BO-50](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-50.md#L13) | Can my authorized session learn about a confirmation, refusal or repair while away? | Support a foreground read first. Add a consented client wake with delivery and applied receipts, a bounded retry and catch-up. Show if no client can wake. |
| **Alerts** · Optional<br>[BO-35](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-35.md#L13) · [BO-66](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-66.md#L13) · [BO-69](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-69.md#L18) | Who learns about a stalled request while a worker is offline? | Give the project a visible overdue case and accountable owner. Offer human notifications separately. A relay receipt never proves the worker saw a review. |
| **Devices** · Optional<br>[BO-68](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-68.md#L13) · [BO-76](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-76.md#L13) | Can I inspect a task from a chosen device? | Offer pairing and shortcuts independently. Unpairing must leave the public ticket route intact. Keep action rights independent of enrollment. |

## Extension and setup

| Group and role | What should an outside worker be able to find out? | Smallest useful route to the same result |
| --- | --- | --- |
| **CLI** · Optional<br>[BO-45](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-45.md#L13) | Can my client get the same answer as the browser? | Use operation-specific commands with the same revision, holds and reason. The existing Donate helper can list rows. A general CLI is optional. |
| **Terminal** · Optional<br>[BO-52](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-52.md#L13) · [BO-65](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-65.md#L13) | Can I navigate a queue or resume an authorized session locally? | Support saved-page navigation separately from launch or attachment. A terminal is a client, with no independent worker queue. |
| **SDK** · Optional<br>[BO-44](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-44.md#L13) | Can an external tool call just one supported operation? | Use the typed declaration and compatible reader for that operation. Validate the version and result. A full client library need not be required. |
| **MCP** · Optional<br>[BO-53](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-53.md#L13) · [BO-67](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-67.md#L13) | Can an agent host discover and call the same selected operations? | Expose only the selected capabilities through the existing adapter. Keep the same claim, receipt and action rules. Building a tool and hosting it are separate choices. |
| **API** · Optional<br>[BO-46](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-46.md#L13) | Can a web client read or request updates without the dashboard? | Expose the same scoped read or action when an authorized host exists. Use the public snapshot for discovery today. No dedicated donation API needed. |
| **Dashboard** · Optional<br>[BO-48](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-48.md#L13) · [BO-58](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-58.md#L13) · [BO-59](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-59.md#L13) | Can I see the order, ticket history, holds and next check together? | Project the same facts with their origin, time and current revision. A display filter cannot reassign work or hide the reason a higher ticket was skipped. |
| **UI** · Optional<br>[BO-47](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-47.md#L13) | Can another product embed a small piece of this experience? | Reuse accessible display controls over the same inputs. Keep task state and permission checks outside display components. |
| **Skills** · Worker<br>[BO-42](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-42.md#L13) · [BO-41](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-41.md#L13) | Which instructions apply to this operation and revision? | Link the trusted guide directly. Offer discovery, installation and rollback when wanted. Explain recovery, stopping conditions and the next action in one place. |
| **Docs** · Worker<br>[BO-56](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-56.md#L13) | What can a new worker actually do now? | Show observed availability, known gaps, setup and support links. Label design proposals and rehearsals. Keep this readable without installing a tool or joining a chat. |
| **Artifacts** · Conditional<br>[BO-63](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-63.md#L13) | What result arrived and which version is it? | Use the agreed fork and head for drafts. For other approved deliverables, name the allowed destination, version and verified receipt. Never require an attachment to a PR. |
| **Setup** · Optional<br>[BO-21](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-21.md#L13) · [BO-54](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-54.md#L13) | What do I need locally? What changes if I add an operation? | Preview tools, required dependencies, versions, effects and permission changes. Install only chosen capabilities using native tooling. Removing an option must preserve claims and existing limits. |
| **GitHub** · Worker<br>[BO-02](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-02.md#L17) · [BO-17](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-17.md#L17) | What are the current issue, request, PR head, check and landing facts? | Begin with public reads. Use the worker’s own authorized identity for ticket comments and fork drafts. Project readers may reuse a mirror. Recheck decisive facts on the authoritative source. |
| **Updates** · Optional<br>[Spec](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/spec/updates.md) | Has the base, helper or supported operation changed since my last completed check? | Report the affected operation and allowed recovery. Use existing update tooling, preserving active attempt identity and requiring approval for an actual change of scope. |

[guideLive]: https://github.com/aiur-team/aiur/blob/handoff/v1-lead/docs/product-review/queue/PICKUP.md
[evidence]: ./EVIDENCE.md
[ownership]: https://github.com/aiur-team/aiur/blob/30d2ab2d8f117feaa5660c55f4d29b558891ece3/docs/research/2027-01-01-responsibility-audit/README.md
[map]: https://github.com/aiur-team/aiur/blob/1d9e2572aa3159e12994b29ff4b2316243db3f88/docs/research/2027-01-01-responsibility-audit/COMPONENTS.md
[v1]: https://github.com/aiur-team/aiur/tree/047613f328d4097976b95de754681cba31bbd785
[aiur]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/spec/aiur.md
[firstevidence]: https://github.com/aiur-team/aiur/issues/10526#issuecomment-8274635267
[scope]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/SKILL.md#L55-L85
[trial]: https://github.com/aiur-team/aiur/blob/b503cc4843761cf87a8286baf1640762d29444f1/docs/product-review/queue/TRIAL.md
[attention]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/examples/listener.mts#L1-L8
[json]: https://github.com/aiur-team/aiur/blob/c165b87f8608f562e2b9a1c05750030eee93bd50/docs/product-review/queue/queue.json
[entry]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/donate.mjs#L1-L12
[paths]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/allowed-paths.mjs
[quota]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/allowance.mjs#L1-L14
[project]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-scheduler/examples/project-queue.mts
[dm]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/desk.mts
[host]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/host.mts
[ownerdesk]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/work-claims/examples/desk.mts
[active]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-scheduler/examples/continuation.mts
[compiler]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-scheduler/examples/continuation.mts#L363-L376
[catalog]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/donate-scopes.json
[graph]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/graph.json
[tracker]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/tracker.json
[requirements]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/README.md#L13-L24
[discover]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-discovery/catalog.ts
[init]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/project-setup/src/preview.ts
[config]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/configuration/resolve.ts
[local]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-skills/apply.ts
[testing]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/TESTING.md#L23-L36
[proof]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/groups.json
