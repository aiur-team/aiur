# Factory handoffs

The [walkthrough](OVERVIEW.md) explains how the parts fit together. Its sequence is illustrative. Component contracts define what must hold. Use this reference to review one handoff in a large feature or [compare a future build](#compare-an-implementation). The [V0 comparison and operator checks](../integration/OPERATOR-OUTCOMES.md) identify where package behavior still falls short. Repeat this walkthrough against an installed factory before declaring those outcomes complete.

[December 31 caller audit](../../../2026-12-30-readiness/FACTORY.md) traces every displayed action and recovery against the implementation. When revisiting it, name the process that restarts a quiet host, what each receiver actually observed and every simulated input. Keep the [managed project contract](../../../../spec/aiur.md#who-makes-a-managed-project-run) with its owner.

## Find the owner

1. Pick the requested outcome. The [full example](journeys.json) shows 46 of the [48 components](../integration/GROUPS.md). [SDK](../integration/GROUPS.md#sdk) serves a typed client. [MCP](../integration/GROUPS.md#mcp) serves a tool host. Neither is needed for this game.
2. Look up the step by ID in `journeys.json`. Each `tools` entry gives the component, its job and whether it is optional in the example. Use `node docs/v1.mts groups workflows` for Workflows, then `node docs/v1.mts 9131` for the [resume rule](../components/BO-19.md#v1-19-b). Repeat only for the operation under review.
3. Give the worker its [role brief](ROLES.md) and [required guides](DELEGATION.md#skill-delivery). For an open question, choose one [skill action](../integration/SKILLS.md#actions) and check its [status](../integration/SKILL-STATUS.md). Follow a related guide only if the gap remains. A proposed skill confers no access and its name cannot prove delivery to a session.

## What must hold

For a multi-part prompt, [follow each creator outcome](../integration/CREATOR-REQUESTS.md) through the handoffs. Test the factory building software first. Later [embedded views](../integration/EMBEDDED.md) require separate host permissions and reuse the same records.

The selected [component specifications](../README.md) define the required inputs, permissions, results and recovery behavior. The issue and current policy limit what can run. The game, stage order, estimates, tool choices and [proposed calls](../integration/INTERFACES.md#capability-decisions) illustrate one project. Steps can overlap. A smaller change can reuse decisions and a status question can end with a read.

| Step | Example call and evidence for the next owner | Exception | Proposed guide |
| --- | --- | --- | --- |
| [`setup`](PLANNING.md#set-up-the-project) | Setup previews changes with [`/aiur-init`](../components/BO-54.md#interfaces). Match the approved preview to the installed settings. | Reconcile partial setup. Pickup requires a separate grant. | [`/aiur-init`](../integration/SKILLS.md#aiur-init) |
| [`request`](PLANNING.md#clarify-the-game) | [`/aiur-executor`](../components/BO-78.md#interfaces) takes the creator’s goal, devices and first playable test from Intake to Research. | Ask about unresolved choices. A preference cannot authorize spending. | [`/aiur-executor`](../integration/SKILLS.md#aiur-executor) |
| [`plan`](PLANNING.md#research-in-parallel) | [`/aiur-research-spike`](../components/BO-55.md#interfaces) supplies evidence for scoped tickets, shared interfaces and dependencies. | Hold only work that needs a missing answer. Drafts start nothing. | [`/aiur-research-spike`](../integration/SKILLS.md#aiur-research-spike) |
| [`model`](DISPATCH.md#before-marking-work-ready) | Budget returns a [`spend.quote`](../components/BO-25.md#interfaces) for the executor’s optional review. | A skill can track an advisory target. A quote reserves nothing. Recheck strict caps at launch. | [`/aiur-usage budget`](../integration/SKILLS.md#aiur-usage-budget) |
| [`launch`](DISPATCH.md#automatic-pickup) | Scheduler proposes [one eligible worker option](../integration/DESTINATIONS.md#allocate-ready-work) per start, with or without an executor. Parallel agents [share GitHub reads](DISPATCH.md#parallel-starts) within the same access scope. [Prepare the writer](DISPATCH.md#before-the-first-turn) before spending a turn. Runner binds [`agent.run`](../components/BO-01.md#interfaces) to one claim, private checkout, role brief and any required reservation. | Recheck current state before claiming work. Use the original task key to recover the attempt and its last result before retrying. | [`/aiur-agent-run run`](../integration/SKILLS.md#aiur-agent-run-run) |
| [`design`](PLANNING.md#from-mock-to-playable-hud) | [`request.respond`](../components/BO-15.md#interfaces) records the creator’s choice. Workflows passes the approved mock to prototyping and the approved prototype to implementation. | A changed artifact needs a new decision. | [`/aiur-request`](../integration/SKILLS.md#aiur-request) |
| [`handoff`](PROGRESS.md#wait-for-a-commit) | The blocked agent continues independent work. The producer pushes the missing change. Workflows checks the subscribed branch, commit and result before [`resumeStep`](../components/BO-19.md#interfaces). | An unrelated push leaves the dependency open. The right commit resumes work once. | [`/aiur-workflow`](../integration/SKILLS.md#aiur-workflow) |
| [`progress`](PROGRESS.md#follow-the-build) | [`mountDashboard`](../components/BO-48.md#interfaces) shows the creator saved estimates, usage and gateway health by attempt. | Show gaps and report age. Viewing costs no worker turn. | [`/aiur-monitor dashboard`](../integration/SKILLS.md#aiur-monitor-dashboard) |
| [`review`](REVIEW-CYCLE.md#start-on-readiness) | [`review.explain`](../components/BO-14.md#interfaces) identifies required approvals. Merge checks the revision, verdict and tests. [Choose one path](../integration/QUEUE-PROVIDERS.md), a verified queue or a protected PR. Confirm each landed member. | A push invalidates earlier approval. Recheck all findings. | [`/aiur-pr-review policy`](../integration/SKILLS.md#aiur-pr-review-policy) |
| [`verify`](POST-MERGE.md#verify-after-merge) | [`branch.health`](../components/BO-06.md#interfaces) checks the target tip. For authorized live QA, Release must identify the serving build before the verifier checks play. | A staging upload cannot prove production behavior. Missing proof leaves delivery unverified. | [`/aiur-pr-review main`](../integration/SKILLS.md#aiur-pr-review-main) |
| [`improve`](../integration/EXPERIMENTS.md#factory-delivery) | Optimize investigates recorded startup delays. [`experiment.plan`](../components/BO-05.md#interfaces) previews a comparison. After approval, the host runs paired checkouts. Experiments compares outcomes against the assignments. | Include failed and missing pairs. Approval to compare grants no rollout. | [`/aiur-experiment compare`](../integration/SKILLS.md#aiur-experiment-compare) |

For the second agent, trace [which operation it reused](../integration/HANDOFFS.md#before-writing-a-helper) and [how an interrupted wait resumed](../integration/HANDOFFS.md#a-wait-that-outlives-its-caller). Check [an offline review answer](../integration/REQUEST.md#project-an-answer) and [a cold restart](../integration/COORDINATION.md#recover-the-current-work) without asking a worker to reconstruct state from chat.

At pickup and PR creation, [check the target’s capacity and grants](../integration/LANDING.md#dispatch-and-publish). Trace the [current PR owner](../integration/LANDING.md#keep-an-owner) across a lost worker. Retain stalled and deferred tickets in the comparison.

## Compare an implementation

When a build exists, review one real feature end to end. Pin the reviewed V1 revision, implementation commit or release, caller, selected components, policy and target. Use authorized evidence only. This comparison grants no permission to run workers, change settings, merge, deploy or experiment.

1. For each applicable handoff, cite the owner’s acceptance rule and expected result. Trace the actual input, permission check, effect and consumer receipt. Where a skill is required, verify the version delivered to that role and session.
2. Check a successful path and a failure or recovery path against the same rule. For example, inspect whether a blocked step ignored an unrelated push and resumed once on the verified change. Cite the exact test, revision and redacted evidence. A diagram, fixture or plan check cannot establish live behavior.
3. Record one row per decision. Mark **Matches** for demonstrated behavior, **Differs** for a confirmed mismatch, **Unverified** for missing or stale proof and **Skipped** for an inapplicable step with a reason. A different implementation can meet the same contract. Never count missing proof as a pass.

| Step and owner | Expected behavior and spec | Observed behavior and evidence | Status | User impact and next check |
| --- | --- | --- | --- | --- |

Report the first divergence, affected handoffs and coverage gaps. Distinguish a defect from an approved design change by citing the decision. Route unresolved differences to the owning component and identify [which views need correction](../../../../../V1.md#keep-the-four-views-current). Keep the original comparison baseline.
