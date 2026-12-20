# Workflow & scheduling

[Review instructions](README.md) · [Common checks](DESIGN.md#common-checks) · [Registry map](REGISTRY.md)

These are draft boundaries. Evidence describes the cited revision. The checks are proposals for future verification.

- [BO-19 · Workflow Engine](area-05.md#bo-19)
- [BO-18 · Triggers](area-05.md#bo-18)
- [BO-28 · Host Capacity](area-05.md#bo-28)
- [BO-30 · Scheduler](area-05.md#bo-30)

## BO-19

**Workflow Engine** · `group-workflow` · `/aiur-workflow` · Wave 2 · Impact rank 13

Run reusable steps in parallel and resume unfinished work. Include optional workflows for design review and continuous improvement.

**Integration prerequisites**  [BO-01](area-04.md#bo-01), [BO-04](area-14.md#bo-04)
**Direct dependents**  [BO-77](area-14.md#bo-77)

**Suggested sequence**  Follow [BO-20](area-04.md#bo-20) when practical.

Coordinate parallel work across providers. Ship /aiur-meta-improve separately as a skill and workflow. Try its instructions from the first change. Resume unfinished steps once.

**Why group these capabilities**  A pack is a versioned definition. Waiting and retrying belong to the step that has the dependency. Use one record for outputs, deadlines, attempts and release conditions.

Reading a definition or evaluating a gate needs no agents, tickets or scheduler. Run compatible steps natively. Only add the portable coordinator for dependencies a provider cannot express. Projects can still publish workflow packs separately. Ship optional examples with their skills and sample inputs. A team can use the instructions alone, run a compatible native workflow or use Aiur for cross-provider handoffs. Publish /aiur-meta-improve independently so an agent can run a checkpoint from saved evidence alone.

**Example**  Take a mock through an interactive prototype to a working app. At each handoff, compare the same screen and behavior with the last approved version.

**Judgment and code** · 4/5 · Code-led

- **Agent**  Use /aiur-workflow to propose branches and dependencies, identify which outputs need judgment and explain how a rejected step should resume.
- **Code**  Pin the approved definition and reviewers, validate prerequisites and resume only unfinished attempts after a restart.
- **Proposed change**  Use native workflows for compatible branches and reserve the portable engine for cross-provider dependencies or missing guarantees.
- **Native alternative**  Run a single-provider workflow natively when dependencies, approval gates and restart behavior match. Keep only unsupported cross-model steps in Aiur.
- **MCP**  Read the approved steps and the unmet requirement for one workflow. Ask separately before resuming it.
- **Risk**  Replay can repeat a side effect or wake the wrong agent.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/priv/workflow_engine/engine.mts#L73-L99)**  The workflow engine hashed its validated definition and determined the reviewer for each active gate at startup.

**Review checks**

- Run the same graph natively and through the portable path. Count all waiting time and check that a restart neither skips approval nor repeats a successful step. Try the optional design workflow with a stale approval, a missing export, a deliberate change and an unintended visual regression. Reuse the existing request ladder. Leave unrelated work untouched.
- Complete two parallel checks, restart before a human gate and verify neither check repeats and the agent cannot approve publication.
- Make review, tests and optional design steps project-configurable. Preview a change to one transition, reject a cycle, pin active work to its revision and roll back future starts without rewriting tickets.
- Run a read-only checkpoint on saved evidence in Aiur and an unrelated project. Replay a duplicate, a missing window, a failed fix and a verified fix. Demonstrate zero idle agent wakes and one owner per finding. Confirm that a second execution can resume without repeating an action.

### BO-19.1 · Ship /aiur-meta-improve and use it while building Aiur

Run a read-only checkpoint on saved evidence in Aiur and an unrelated project. Replay a duplicate, a missing window, a failed fix and a verified fix. Demonstrate zero idle agent wakes and one owner per finding. Confirm that a second execution can resume without repeating an action.

### Workflow Engine · `workflow-engine`

Run the stages of one job and choose the next step from recorded results.

Describe steps, inputs, parallel branches, joins and approval conditions. Use a native workflow when the whole request fits. For mixed teams run a supported group of steps natively, record durable outcomes and use the open engine for dependencies that cross models. Preserve review rules across a switch.

**Earlier evidence**  Aiur has a TypeScript ticket workflow engine and per-stage provider routing. Native Claude Dynamic Workflows interoperability appears in research. I could not verify a released adapter.

**Example**  One agent reviews two modules in parallel. Another starts integration after both reports pass and the required approval is present.

**Check**  Run two independent checks with a gated integration step. Compare a native Claude workflow with the portable path. Require the same approval, branch outcomes and accepted change, including a failed check and retry.

**Skill guidance**  Choose pinned stages and pack versions. Preview the relevant decision and evidence requirements.

C7 Workflows · Claude Dynamic Workflows fan out join gated parallel orchestration portable cross model · Registry [workflow-engine](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/workflow-engine.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/concepts/workflows.md) · [Interoperability research](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/docs/research/2026-11-29-native-workflow-interoperability.md#L47-L65) · [Stage routing](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/workflow_engine/stage_route.ex#L1-L26) · [Native workflows](https://code.claude.com/docs/en/workflows)

### Workflow Packs · `workflow-packs`

Bundle prompts, skills and workflow steps into a version a project can reuse.

Select a published set of routines and pin its version for a project or run. Inspect the included stages, required tools and decision points before enabling it. Existing runs can finish with their original instructions when a newer pack becomes available. Ship the instructions, example inputs, expected evidence, review rules and a native execution path together. Start with a reusable adaptation of the request ladder for design work. Local profiles choose tools, visual tolerances, screen sizes and reviewer authority. Include a continuous improvement workflow that investigates recurring patterns, routes one fix to its owner and checks whether the improvement lasts.

**Earlier evidence**  Aiur already defines request-ladder on one ticket, with optional mock and prototype, reviews, send-backs and verification. OGM adds skills, source exports, matching screenshots and interaction checks. The portable pack is a proposal.

**Example**  Share a playtest and feedback routine across three games while trying a revision in just one.

**Check**  Verify the intended next action, deadline and terminal outcome. Count missed wakes, repeated work and unnecessary waits.

**Skill guidance**  Select the smallest applicable workflow. For an approved design, retain its source, revision, states and decisions. Compare at the same sizes and show both the last approved step and the original before proposing acceptance.

C7 Workflows · Packs mock image prototype design fidelity mockup implementation visual drift Claude Design request ladder gm-design-loop /meta-improve /aiur-meta checkpoints retrospectives root cause continuous improvement /aiur-meta-improve · Registry [workflow-engine](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/workflow-engine.json), [skills](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/skills.json)

[Original meta-improve](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/meta-improve/SKILL.md#L31-L57) · [Aiur meta-check](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/.claude/skills/aiur-meta/SKILL.md#L6-L22) · [Existing request ladder](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/website/docs-app/concepts/workflows.md#L105-L146) · [Stage definition](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/priv/workflow_engine/ladder.mts#L5-L37) · [Evidence test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/test/aiur/workflow_engine_ladder_test.exs#L136-L150) · [OGM design loop](https://github.com/its-everdred/open-game-maker/blob/8c15dd9d1c8996ee6f01a5d8d4eb8208746561b0/skills/gm-design-loop/SKILL.md#L8-L46) · [Prototype export](https://github.com/its-everdred/open-game-maker/blob/8c15dd9d1c8996ee6f01a5d8d4eb8208746561b0/skills/gm-design-prototype/SKILL.md#L29-L52) · [Implementation](https://github.com/its-everdred/open-game-maker/blob/8c15dd9d1c8996ee6f01a5d8d4eb8208746561b0/skills/gm-design-implement/SKILL.md#L11-L29) · [Past failures](https://github.com/its-everdred/open-game-maker/blob/8c15dd9d1c8996ee6f01a5d8d4eb8208746561b0/skills/gm-design-loop/references/lessons.md#L1-L26) · [Matched app captures](https://github.com/its-everdred/open-game-maker/blob/8c15dd9d1c8996ee6f01a5d8d4eb8208746561b0/apps/web/design-parity/README.md#L3-L48) · [Comparison script](https://github.com/its-everdred/open-game-maker/blob/8c15dd9d1c8996ee6f01a5d8d4eb8208746561b0/packages/gm-cli/src/look/parity-app.ts#L97-L205) · [Advisory policy](https://github.com/its-everdred/open-game-maker/blob/8c15dd9d1c8996ee6f01a5d8d4eb8208746561b0/packages/gm-cli/test/parity-scope.test.ts#L36-L60) · [Review delivery](https://github.com/its-everdred/open-game-maker/blob/8c15dd9d1c8996ee6f01a5d8d4eb8208746561b0/services/api/src/commands/advance.ts#L183-L222)

### Waits and Recovery · `waits-and-recovery`

Track a missing decision, file or review and set a deadline for follow-up.

Describe the condition that would let work resume, a deadline and who can resolve the wait. Save the next check so a restart can pick up where it left off. On expiry, report the missing evidence and the agreed next step.

**Earlier evidence**  Some waits exist in the app. A shared wait operation is proposed.

**Example**  Resume a build when its assets arrive or alert the designer if the deadline passes.

**Check**  Verify the intended next action, deadline and terminal outcome. Count missed wakes, repeated work and unnecessary waits.

**Skill guidance**  Read the step deadline and attempts. Resume once when the named condition is met.

C3 Ticket Core
C8 Requests & Commands · Registry [orchestration](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/orchestration.json), [commands](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/commands.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/concepts/ticket-lifecycle.md) · [aiur-run](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/.claude/skills/aiur-run/SKILL.md) · [first machine evidence](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/nuc-findings/incidents.md#L49-L64)

[Back to build order](README.md#build-order)

---

## BO-18

**Triggers** · `group-triggers` · `/aiur-events trigger` · Wave 1 · Impact rank 18

Run an action when an event matches or a timer fires.

**Integration prerequisites**  —
**Direct dependents**  [BO-77](area-14.md#bo-77)

**Suggested sequence**  Follow [BO-16](area-09.md#bo-16), [BO-17](area-06.md#bo-17) when practical.

Let a matching event or timer start one permitted action. Remove the routine need for an executor to notice a change.

**Why group these capabilities**  A clock and an event subscription can invoke the same rule. Share the target, overlap limits and record of the action. A plain subscription remains a Message Bus operation.

Use a timer without a bus or a callback without an automation service. A trigger owns whether to act, never how to read GitHub or deliver a chat message. Check for an existing action before retrying. Workflows own retries of their steps.

**Example**  Run a cleanup command nightly or when disk use crosses a threshold. Reject a second start while that cleanup is active.

**Judgment and code** · 5/5 · Code

- **Agent**  Use /aiur-events trigger to preview which rule would fire, which operation it would invoke and what prevents a duplicate start.
- **Code**  Check current state, claim each matching occurrence once and record the outcome before deciding whether to retry.
- **Proposed change**  Call the selected operation directly and reuse Work Claims for worker ownership so routine triggers can skip ticket creation and supervision.
- **Native alternative**  Let a native trigger launch a permitted action if redelivery produces no duplicate. Keep a fallback for unsupported event sources.
- **MCP**  Changing a listener can start work later. Keep these changes in a separately authorized operator context.
- **Risk**  Replay can repeat a side effect or wake the wrong agent.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/agent_triggers.ex#L61-L76)**  The trigger service checked leadership before handling scheduled work and selected events only from its configured topics.

**Review checks**

- Compare with a native hook or scheduled script. Replay an occurrence and restart the listener. Verify one effect and measure trigger-to-result latency.
- Deliver one event twice while a timer requests the same job and verify only one worker acquires it.
- Run listeners in observation mode first. Deliver the same event twice and race the coordinator. The same idempotency key must resolve to one action.
- Coalesce repeated checkpoint signals and ignore self-generated audit activity. Verify an unchanged window uses no model call.
- Use one Request per reviewable revision. Recover a missed event and apply the confirmed Command once. Do not require an Executor.

### Event Listeners · `event-listeners`

Turn a selected event into a bounded action, such as resuming one worker.

A subscription simply observes. A trigger decides whether to run an action. Match an event or timer against fresh state, prefer a deterministic operation, reuse a current owner and claim an effect before starting new work. Reuse the Message Bus subscription API. Store a result for the action separately from the event.

**Earlier evidence**  Current agent_triggers accept live topics and schedules. The standard path creates a GitHub issue and notifies the Executor. A direct, durable cross-machine run is proposed.

**Example**  A dependency merges. Recheck the blocked work and launch one ready worker without waking an Executor.

**Check**  Replay a delayed event and a duplicate delivery. Require one correct resumption or one actionable exception. Measure through the verified outcome.

**Skill guidance**  Preview matching rules and their targets, limits and duplicate protection. Trace a result from the original event.

C5 Run Supervisor · agent_triggers autonomous self perpetuating event-driven subscriptions · Registry [event-bus](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/event-bus.json), [github-listeners](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/github-listeners.json)

[Trigger contract](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/concepts/conversations.md#L320-L351) · [Current callback](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/application/project_children.ex#L46-L61) · [Issue creation](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur_web/agent_conversations.ex#L42-L59) · [Shared input path](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/agent_triggers.ex#L61-L86)

### Scheduled Jobs · `scheduled-jobs`

Run routine tasks on a clock without spending a model turn.

Give a script a schedule and a rule for handling overlapping runs. Record when it last ran, how it finished and when it is due again. A project can use this for maintenance even when no agents are running.

**Earlier evidence**  Proposed reusable scheduler for deterministic jobs, inspired by Gas City.

**Example**  Clear expired build caches every Sunday while leaving active workspaces alone.

**Check**  Verify the intended next action, deadline and terminal outcome. Count missed wakes, repeated work and unnecessary waits.

**Skill guidance**  Preview the next time and the rule for missed or overlapping runs.

C4 Scheduler & Lease · Exec orders · No direct registry match

[Source](https://github.com/aiur-team/aiur/blob/9ebb7c9c08d872c27281db10d98caa0212d76210/docs/research/2026-12-15-component-library-review.md)

[Back to build order](README.md#build-order)

---

## BO-28

**Host Capacity** · `host-capacity` · `/aiur-run capacity` · Wave 1 · Impact rank 19

Check whether a machine has room for one more worker before starting it.

**Integration prerequisites**  —
**Direct dependents**  [BO-30](area-05.md#bo-30), [BO-37](area-09.md#bo-37)

Measure the room for another worker on this machine. Make saturation visible before launching expensive builds.

Compare a proposed worker’s resource needs with available memory, disk space, CPU and process limits on one machine. The result names the limiting resource and reports how much room remains, so any launcher can decide whether to wait.

**Earlier evidence**  Resource checks are distributed across the app. One independent check is proposed.

**Example**  Delay another build when a laptop has free CPU but too little disk space.

**Skill guidance**  Report the host’s available slots and which resource is limiting them.

C4 Scheduler & Lease · Health patrol & fleet admission MPG-307 #7659 #7620 · Registry [orchestration](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/orchestration.json), [telemetry](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/telemetry.json), [agent-sandbox](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/agent-sandbox.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/concepts/headroom-dispatch.md) · [aiur-run](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/.claude/skills/aiur-run/SKILL.md)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to request a resource check and surface the limiting measurement, its age and the next check time.
- **Code**  Distinguish an explicitly uncapped resource from an unavailable sample and enforce configured limits during admission.
- **Proposed change**  Keep stale measurements visible and use an explicit fallback policy instead of inferring free capacity from missing data.
- **Native alternative**  Use the host’s admission controls when they account for all concurrent workers and return an explicit refusal under pressure.
- **MCP**  Report available worker slots and observation age on eligible machines, independently of model quota.
- **Risk**  Disconnected machines can report stale ownership or capacity.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/gateway/capacity.ex#L42-L58)**  Gateway Capacity returns infinity for missing headroom entries but distinguishes an acquisition timeout from a missing broker.

**Review checks**

- Verify the intended next action, deadline and terminal outcome. Count missed wakes, repeated work and unnecessary waits.
- With one remaining slot, race two starts and drop the capacity feed. Require at most one grant under the configured cap.
- Measure CPU, memory, disk and process headroom per host. Bound concurrent starts by the scarcest resource. A project’s relative weight cannot override a physical limit.

[Back to build order](README.md#build-order)

---

## BO-30

**Scheduler** · `group-scheduler` · `/aiur-place-work` · Wave 3 · Impact rank 24

Rank ready work and choose an eligible machine using the same capacity snapshot.

**Integration prerequisites**  [BO-28](area-05.md#bo-28), [BO-29](area-03.md#bo-29), [BO-03](area-03.md#bo-03)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Place eligible work using one view of priorities, available capacity and ownership. Avoid duplicate starts when several hosts see the same item.

**Why group these capabilities**  Choosing a job and choosing a host use the same eligibility constraints. Return the decision and its explanation together to prevent different clients assigning work under different rules.

Preview placement independently with supplied capacity data. A local run needs no machine directory. Keep queue editing, actual resource limits and ownership outside the scheduler. Allocate measured service under each host’s resource ceiling and each initiative’s independent provider allowance. Skip stale destinations.

**Example**  Preview where a graphics job could run. If no capable machine is online, leave that job waiting and schedule a local test instead.

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to preview placement and explain a rejected candidate from the scheduler’s recorded reasons.
- **Code**  Rank only eligible candidates using explicit priorities, fresh capacity and a stable tie rule. Leave ownership to Work Claims.
- **Proposed change**  Make ties consistent across gateways so a different discovery order cannot change the winner for identical inputs.
- **Native alternative**  Let a model or native scheduler propose placement. Keep admission and ownership checks until the chosen host enforces both.
- **MCP**  Explain placement through the work owner. Preserve one scheduler for placement and admission.
- **Risk**  Disconnected machines can report stale ownership or capacity.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/gateway/placement_policy.rs#L45-L57)**  The Rust placement policy filters by slots and capabilities, then breaks ties on priority, available slots and input index.

**Review checks**

- Compare a direct assignment and a scheduled batch under equal caps. Check fairness, offline peers, explicit assignments and time to verified completion.
- Reverse the order of equally qualified gateways with identical capacity. Both previews must choose the same gateway and start no workers.
- Rank eligible work by ready dependencies, explicit holds and urgency, then weighted service already received across fresh peers. Check the claim and allowance reservation again at launch. Lend spare compute only to a funded task. No extra provider entitlement.

### Scheduler · `scheduler`

Match ready work to open slots and explain which tickets have to wait.

Give the scheduler a queue, project priorities and available workers. It proposes assignments and explains each delay using the same rules. You can preview a change in project weights before asking anyone to pick up a ticket. Share available capacity across repositories. Respect urgent work, then distribute remaining slots by relative weights. Lend unused capacity to ready work.

**Earlier evidence**  This is part of orchestration today.

**Example**  See which three tickets would start if Open Game Maker got twice the priority.

**Check**  Verify the intended next action, deadline and terminal outcome. Count missed wakes, repeated work and unnecessary waits.

**Skill guidance**  Choose among eligible work using host limits and priority. Record why a candidate had to wait.

C4 Scheduler & Lease · Scheduler MPG-401 #7595 MPG-402 #7668 #7625 · Registry [orchestration](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/orchestration.json)

[Source](https://github.com/aiur-team/aiur/blob/9ebb7c9c08d872c27281db10d98caa0212d76210/docs/research/2026-12-15-component-library-review.md) · [aiur-run](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/.claude/skills/aiur-run/SKILL.md) · [first machine evidence](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/meta-improve-synthesis.md#L68-L98)

### Work Placement · `work-placement`

Choose an eligible machine for a job and explain why other machines were skipped.

Filter by allowed project, runtime, capabilities, freshness and available capacity. Honor an explicit assignment. Return eligible targets or a reason to wait. Scheduling orders the work and a separate ownership check decides who may start.

**Earlier evidence**  The CLI reference describes capability matching with a shared database. The independent gateway plan still needs a proven path without that dependency.

**Example**  Keep a GPU job pending when its only eligible machine is offline. Let another host run the unit tests.

**Check**  Verify the intended next action, deadline and terminal outcome. Count missed wakes, repeated work and unnecessary waits.

**Skill guidance**  Preview machine choices and explain constraints before dispatch.

C4 Scheduler & Lease · routing multi machine placement capabilities · Registry [orchestration](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/orchestration.json)

[Placement rules](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/cli-gateways.md#L179-L200) · [Gateway intent](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/docs/research/multi-gateway/intent.md#L7-L45) · [Ordinary placement #9026](https://github.com/aiur-team/aiur/issues/9026)

[Back to build order](README.md#build-order)
