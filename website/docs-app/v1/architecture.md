# V1 architecture

The V1 proposal starts with the smallest operation that produces a result someone can check. A developer asking an agent to reproduce a failure should be able to stop there. A tracker, dashboard, second machine and supervising [Executor](/components/executor-fallback) are each optional.

Use the [quick start](/guide/quick-start) for today's product. The [implementation matrix](/components/matrix) lists the evidence behind each proposed change.

Explore [loops, graphs and verification](/v1/verification) to see when one prompt is enough, which work can run in parallel and how a failed check changes the next step.

Read the [volunteer agent proposal](#volunteer-agents) for public contributions or [compare reusable tools](/v1/roadmap#reuse-options) before planning a new package.

## Try a current operation

The [V0 checkout](https://github.com/aiur-team/aiur/tree/archive/v0-be8676b3) contains a GitHub reader that works outside the daemon. With GitHub CLI already authenticated, run this from that checkout and substitute a public repository and issue number.

```sh
make -C packages/gh-access install PREFIX="$HOME/.local"
"$HOME/.local/bin/gh-access" api repos/aiur-team/aiur/issues/9059 --jq .title
```

Use the [offline tests and credential instructions](/apis/gh-access) if you lack access. For a running Aiur instance, [`aiur status`](/reference/cli-operations) shows current state. Neither example requires V1.

## One run

1. **Select** the active provider and account. Check supported limits, workspace access, output recovery and cancellation for this session. Use the native operation when it can satisfy the goal. An unsupported feature may justify an adapter. A permission denial stops the action.
2. **Run** in a supplied workspace with an explicit limit. Persist an attempt ID before launching. Return events, final output, an exit marker and the location of any promised artifact. An interrupted parent can look up that attempt.
3. **Verify** the artifact against the user's acceptance test at a known revision. Exit zero with no file is still unverified. Record failure, success or missing evidence separately from process exit.

If a child is already running, reattach or wait. If the launch outcome is unknown, inspect the process and durable record before starting another. If replay cannot determine whether a remote write succeeded, read the target or ask for a decision. Keep the original attempt visible in the cost and time totals.

<span class="guide-links">[Agent Runner](/components/group-runner) [Workspace Manager](/components/workspace-manager) [Capability Routing](/components/capability-routing)</span>

The [offline recovery fixture](https://github.com/aiur-team/aiur/blob/e4c3eed0c617620db416140993c36746c3eb13cb/docs/research/2026-12-15-aiur-v1-component-review/audit/run-recovery.md) recovered three successful exit markers after caller loss. Only one attempt delivered the expected file. A real provider still needs to pass the same test.

## Provider ownership

Choose a [provider route](/v1/providers) for a particular task. A provider package can also be useful by itself. The [Claude App Server](/v1/aiur-claude) translates a local Claude Code session into an app-server interface. Keep it independently installable. Agent Runner records what happened to an attempt using that interface.

[Provider Selection](/components/group-providers) ranks allowed accounts and routes. [Shared Chat](/components/group-chat) can use Khala inside an existing session. [Message Delivery](/components/message-delivery) checks which turn consumed the message. None needs to start a second Claude server to do its job.

## Channels and messages

[Khala and Aiur](/v1/khala) compares the listener rules and describes a proposed Channels interface for a preselected group of agents and people. Keep audience, attention and receipt evidence separate. A read-only status card can reach the group without waking anyone.

## Implementation languages

Bash, TypeScript and Rust are all options in V1. Choose for the caller. A short Unix command can ship entirely in Bash. Prefer TypeScript for shared client behavior and Rust for native guarantees or measured hot paths. Keep a working native tool or skill when it covers the whole operation.

For a local example, inspecting the same detached tmux pane took a median 8.78 ms with Bash, 8.36 ms with Rust and 55.08 ms with fresh Node. An existing Node process took 5.56 ms. These timings cover a single read and verification on Linux. They do not predict time to finish a ticket.

[Session Launcher](/components/session-launcher#reuse-options) and the [TUI](/components/tui#reuse-options) are candidates for standalone Bash commands. Keep an ordinary Aiur package with declared tool requirements. Check installation, failures and recovery on each supported host. A successful exit alone can hide a missing target.

[Experiment and failure cases](https://github.com/aiur-team/aiur/blob/93dae3b2cf22ade82481598cf69859728eea42d1/docs/research/2026-12-15-aiur-v1-component-review/studies/shell/selection.md) and [Filter all 78 proposals](/v1/roadmap#reuse-options)

## Interfaces

Each component ships through its own independently installable Aiur package. Keep both the direct and reuse paths open for [individual review](/v1/roadmap#reuse-options). Both preserve the same features, inputs, results, errors, defaults, permissions and recovery behavior.

Keep vendor types inside the wrapper. Reuse an existing Aiur package where it fits. A skill package can consist of guidance and assets.

When a primary component needs a missing operation, supply just that operation in the dependency’s package. Check it alone and through the original caller. Then return to the primary component. For example, Message Delivery can use Agent Runner’s recovery result without maintaining its own worker history.

Do not require a global SDK, registry process or message bus for a direct import.

| Interface | How to use it |
| --- | --- |
| Current CLI | [Launch and setup](/reference/cli-launch) and [operations](/reference/cli-operations) document supported commands. |
| Proposed CLI | Bind named operations. Return a stable result and a readable diagnostic with the failed stage and safe next action. |
| Proposed SDK | Import a typed operation directly. Publish TypeScript packages or typed Node bindings over prebuilt Rust artifacts. Test npm, pnpm and Yarn without Cargo. Reject an unsupported platform before any side effect. |
| Proposed MCP | Expose only operations the session has permission to use. Prefer bounded reads. Local stdio needs a server process. Remote HTTP clients can use their configured service. Never expose arbitrary shell execution. |
| Current UI and APIs | Try [ticket details](/apis/ticket-detail), [the activity board](/apis/build-activity) or [embedded conversations](/guide/conversation-components). Preserve the dashboard's working views. |

For example, a proposed `request.open` accepts a question, choices and evidence. A proposed `request.respond` checks actor, revision and retry key. A widget, CLI or SDK would return the same receipt. The initial MCP proposal covers two reads only. These operation names are design examples.

## Ownership

**An agent opens a [Request](/components/request). The user or an authorized Executor answers with a Command.** A response applies to that revision only. Replaying it returns the original receipt. Reject a late response after the question changes. Today's [Commands](/concepts/commands) keep their V0 vocabulary.

For shared work, find related issues, active attempts and pull requests before filing. Show likely overlaps to a person when scopes differ. Reuse an exact match. Scope every claim by repository identity and work item. A claim grants temporary authority to work. Publication requires current ownership, the intended revision and repository permission.

- GitHub owns tracked work and merge evidence. Direct attempts may stay local. Coordinated work needs receipts that survive loss of the initiating host.
- One reconciliation step decides the next action from current facts. Review, CI and merge remain observations with different owners. A final merge closes the ticket. Deployment is a distinct observation.
- A disconnected machine can do local work within its authority. Delay shared writes until the current claim is confirmed. Re-read after a timeout before retrying.
- Khala can deliver a message. A delivered message establishes neither task completion nor permission to publish.

In [12 offline Git races](https://github.com/aiur-team/aiur/blob/e4c3eed0c617620db416140993c36746c3eb13cb/docs/research/2026-12-15-aiur-v1-component-review/audit/lease-race.md), a destination that skipped the ownership check accepted every stale write. Verifying ownership inside the transaction refused all 12. GitHub remains untested.

## When to wait

The proposed [Request skill](/components/request#proposed-skill) starts with the next action. What would go wrong if the user picked the other option tomorrow? Check permission and explicit instructions first. The agent can make routine choices without an Executor.

Choose the least disruptive option that the project allows.

| Situation | Action | Game project example |
| --- | --- | --- |
| Little value in asking | Decide, verify and ship within scope. | A menu needs a spacing value to finish. Use the existing spacing. |
| Useful feedback, cheap correction | Ship the recommendation provisionally and keep the Request open. | “The HUD is on the left. Want it on the right instead?” |
| Required approval or no safe default | Identify the step that must wait and who can release it. Continue the rest. | The creator wants to review hero art. Finish input tests and previews while holding the artwork change. |

An optional Request never adds a dependency. The agent states what will happen without a reply. Each host can see whether a specific step requires a decision. Silence grants no permission to spend, publish, or cross another protected boundary.

A later Command confirming what shipped needs no ticket. For a different authorized choice, update active work once. After merge, [Intake](/components/group-intake) reuses or files one linked correction and keeps the original ticket Done. If the question or evidence changed, show the current version before accepting the choice.

### Tune a project

Tell the agent who the preference covers, which project and area it applies to, and what to do. For example, “For Garden, choose routine UI details yourself, show me palette previews without waiting, and wait for me before changing the hero.” Ask to see, narrow or reset that direction at any time.

For a single project, start with its existing instructions. At the [improvement review](#from-analytics-to-a-request), repeated unchanged approvals may justify fewer questions. A bulk approval is one interaction. Repeated corrections in one area can justify earlier previews or a wait when a mistake would be costly.

Show the examples and compare delays with correction time. A pattern can inform a recommendation. Only an explicit choice changes a standing preference. Keep other users and projects separate. This is a proposed workflow. There is no automatic approval threshold or new configuration key.

[Set project guidance or embed Aiur](/v1/project-guidance) with worked examples for two games in the same repository.

## One ticket on two machines

Open, Active and Done describe progress. **Paused** and **Blocked** describe conditions that can coexist. A ticket can be Active, paused by its owner and blocked on a required design decision. Resuming removes only that pause. It leaves the pending Request in place.

[Ticket Handling](/components/group-tickets#interfaces) returns one permitted action or none, with every pause and blocker for the affected step. A second machine can read the same evidence. An incomplete page of dependencies cannot clear a known stop.

See the [worked example](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/COORDINATION.md#a-decision-on-a-second-machine).

In the proposed GitHub mapping, `aiur:paused` and `aiur:blocked` are manual stops. Native dependencies, required Requests and versioned holds retain separate causes. Only the hold’s own current version may expire. Repeating an old request to remove a label can erase a newer stop at the same name.

Two instances on one host and a third on another can share an authorized parent claim. Each child works on an explicit, disjoint scope. Protect shared paths across tickets too. A different ticket number cannot make two writes to the same manifest independent.

If the first host disappears after asking a provider to start, the second host checks the shared launch key. A confirmed start supports Active. An unresolved launch forbids a replacement even after ownership expires.

The [offline experiment](https://github.com/aiur-team/aiur/blob/637080fbe2af28cf8e1e4cfc10710d01adc0b2ae/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/REPLAY.md) uses local Git stores. Live provider behavior still needs verification.

## When a build waits

**V1 proposal.** Ten agents are working on a notebook. Two test suites are using all the available build capacity. A third suite waits while another agent reviews a diff. If the notebook is running out of memory, even a new review session may need to wait.

> The build is waiting. Both test slots are occupied. Your session is active. The host will recheck when a slot opens. Verification is still required.

[Machine Gateway](/components/group-gateway) would report what the execution host can measure and enforce. [Host Capacity](/components/host-capacity) would check the additional cost of the command across projects. [Scheduler](/components/group-scheduler) could still place lighter work there. The example counts are illustrative.

A client with asynchronous tools could continue independent work while it waits. A synchronous client might have to wait for the command to return. Either way, a queue delay leaves the ticket Active. On wake, check the input revision again so a result for old code cannot approve a newer change.

[Analytics](/components/group-delivery) would separate time spent waiting for a build from unused agent slots. A low provider budget, a hot laptop and a full disk each call for a different response.

### Which agent slows down first?

Two agents each want four threads for tests. The machine has six available. One test is required for a change that could unblock three tickets. The other tests a feature that blocks none.

If both are equally urgent and the tests remain valid at either width, V1 would try this split at the next safe point.

| Work | Threads requested | Threads granted |
| --- | ---: | ---: |
| Shared prerequisite | 4 | 4 |
| Independent feature | 4 | 2 |

If only one test fits, favor the shared prerequisite. After one such pass, give the oldest fitting waiter the next turn in its class. Keep both sessions active. An ongoing test that cannot safely change width keeps its grant until it finishes. Urgency, reserved shares and hard limits still apply.

If tickets start independently and later need the same result, [check active work and save only the affected step](/v1/verification#when-parallel-work-meets). Opening a producer PR can allow inspection. Delivery still needs the evidence the project requires.

### One ticket impact calculation

**V1 proposal.** [Build Order](/components/group-build-order#ticket-examples) would provide one pure function, `ticketImpact(snapshot)`. It counts the tickets that could start or resume if a prerequisite reached its required milestone. [Ticket Handling](/components/group-tickets) supplies current holds and dependency facts.

For example, B and C both need A. If B is paused, finishing A frees only C. Lift the pause and finishing A frees both. Replaying the earlier snapshot still returns one, even on another machine.

The function needs no database, clock or network access. Each result belongs to one revision. Look up the scoped ticket, generation and milestone. A known zero means nothing would become ready. If evidence is missing, stale or restricted, skip this comparison.

The [Scheduler](/components/group-scheduler#ticket-examples) applies urgency and fairness separately. A test required for merge can earn priority, but dependents still wait for the merge. The board and CLI display the same authorized count even when a filter hides part of the graph.

[Replaying the plan](https://github.com/aiur-team/aiur/blob/f3bad7231bf246455827966c026f77e30a41e165/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/IMPACT.md) gave zero or three immediate releases for the same 34 descendants. One long chain can outweigh three short ones. Test delivery times first.

### How two projects share a machine

In V0, saving a project effort weight leaves dispatch priority unchanged. With ten free slots and two busy projects, the higher priority project took all ten in an isolated test. A separate function split the same capacity seven to three when given those weights.

In V1, [Build Queue](/components/group-queue) would keep queue position, relative effort and weekly provider allowance separate. Among equally urgent initiatives, Scheduler would favor the one that has used less slot time relative to its share. Either can borrow idle capacity within its own limits.

The [capacity study and V0 replay](https://github.com/aiur-team/aiur/blob/5af7be22a798162189e4602ec8256be9a87bae82/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/HOST-CAPACITY.md) cover those distinctions.

## Dashboard reads under load

Opening the board, scrolling, reconnecting or opening details must add zero GitHub calls or refresh jobs. A separate owner reconciles missed events under a shared budget. An empty cache shows unavailable sections. Authorized older results include their age. They cannot grant a launch or merge.

Compare the same five minutes of scheduled work with zero, one, three and fifty viewers. Include retries, background jobs, conditional requests and subprocesses.

The [measurement study](https://github.com/aiur-team/aiur/blob/637080fbe2af28cf8e1e4cfc10710d01adc0b2ae/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/BUDGET.md) explains why historical quota exhaustion alone cannot identify what each page cost.

## When changes arrive faster than they merge

In the [Open Game Maker study](https://github.com/aiur-team/aiur/blob/74f515af8855056f825913fcbbf8620170935d5c/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/OGM-THROUGHPUT.md), 198 of 215 changes that started level with main in a matched sample had fallen behind by merge time. V1 proposes three controls.

1. **Finish open work.** Check open PRs even after their workers exit. Count an intended PR once when reserving capacity across machines. A held parent still blocks a change that includes it. Keep room for repairs and let unrelated work continue.
2. **Check the combination.** If main changes, verify the candidate against the new base when it reaches the front. A newer pending check supersedes an old success on the same head. Use one protected landing path that guards the target during the write. If the repository cannot guarantee that, show the reason and leave automatic landing off.
3. **Avoid repeated work.** A refused merge waits for changed evidence. A lost reply requires a lookup. Keep one repair open for a confirmed shared failure across revisions. Preserve independent defects and recheck affected candidates after recovery.

Start with [GitHub merge queue](/reference/merge-policy#github-merge-queue) where supported. V1 would first help diagnose delays. If a group has no checks, look for a missing workflow trigger. If jobs are waiting for runners, avoid starting extra builds. Leave the entry in place.

Aiur could also test two reviewed branches together before submitting the second. An early failure could save a rebuild. A pass never replaces GitHub’s required checks. Compare each idea against GitHub alone, counting time spent waiting to enter the queue. A custom queue would have to beat the best safe combination.

## When a merge batch fails

Suppose four reviewed changes fail together on a healthy base. Once the failure repeats, test the two ordered halves under the same conditions. If the second half reproduces it, test the third and fourth changes separately. Reuse matching native results and stop at the job or time limit.

If both halves pass, report a possible interaction. If the base fails or the runner disappears, diagnose that first. Even after isolating a problem, validate the surviving combination against its current target. Only the protected queue can land it.

[Merge Queue](/components/merge-queue) and [Bisection examples and limits](https://github.com/aiur-team/aiur/blob/637080fbe2af28cf8e1e4cfc10710d01adc0b2ae/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/BISECT.md)

## From Analytics to a Request

For a direct suggestion or a recurring bottleneck, use [aiur-improve](/skills#designing-a-factory-improvement) once to choose the smallest design. For example, an agent can judge whether queue delays warrant an experiment. Code counts attempts and GitHub enforces merge order. The design may need no new setting.

**Proposed V1 workflow.** When monitoring is enabled, [Analytics](/components/group-delivery) measures delivery from the original request through verification. The [improvement checkpoint](/components/group-workflow) reviews changed evidence even if the original agent session has ended. A quiet window needs no agent call.

1. **Find the delay.** For a slow merge, separate review, waiting to enter the queue, job scheduling and failed builds. Count retries once and keep unfinished work visible. A higher merge count can reflect work started under the previous settings.
2. **Consult the component.** The [Merge Queue](/components/merge-queue) skill explains which delays each control can affect. [Optimize](/components/configuration-optimizer) reads that same guidance. It can propose a reversible setting change or ask the [Skill Directory](/components/group-discovery) whether a missing component would help. Keep the current setup when evidence is weak.
3. **Ask once.** An authorized agent opens a nonblocking [Request](/components/request) with the evidence, cost, stop rule and rollback. The user answers with a Command. Other work continues while the decision is open.

For example, suppose reviewers keep rerunning failed checks to identify the cause. The agent could ask “Compare the CI diagnosis skill with our current review on saved failures? This would use one offline review session, with no installs or live CI runs.” The user can authorize that comparison or keep the current setup.

The next checkpoint checks what actually changed and whether delivery improved. Permission to compare options expires with the trial. Adopting a component or changing the permanent configuration requires its own decision.

## Configuration

For the current product see the [configuration reference](/reference/configuration). In V1, resolve ordinary settings from component defaults, then shared profile, project and finally run overrides. Apply host settings only to machine-owned fields. Reject duplicate active keys. Preserve unknown inactive sections without running them.

For example, a proposed provider promotion window might default to 48 hours. A project chooses 24 and a single run requests 12. Report the effective 12 hours and its source, then return to 24 on the next run. Permissions and spending ceilings still bind. Expose secret references only.

## Skills and agent discovery

Start with the [current skills](/skills), [agent guide](https://aiur.team/llms.txt) or [component index](/components.json). The proposed `/aiur` directory would search by goal, component, skill or capability. Try [provider adapters](/components/?q=provider-adapters).

A proposed skill name does not establish that the skill is installed.

| Where judgment belongs | Example |
| --- | --- |
| Skill only | MCP Builder guides an agent through exposing one existing read. |
| Skill-led | Research Spike uses a helper to collect source lines, then weighs conflicting evidence. |
| Shared | An agent proposes prerequisites. Build Order checks for cycles. |
| Code-led | A tool records a response. An agent explains a rejected revision. |
| Code | A runner enforces cancellation and records exit. |

Assign a role only when it changes required instructions or tools. A design step may need a reference and a UI check. A typo fix rarely does. Resolve required skills once by content hash at launch and resume. Report a missing prerequisite before execution. Validate required outcomes independently of whether instructions arrived.

The [skill ecosystem study](https://github.com/aiur-team/aiur/blob/2d59276cd2d962d73dcda13e11be06c9631c6999/docs/research/2026-12-15-aiur-v1-component-review/studies/skill-ecosystem.md) checks six libraries. Test a concise handoff first. Compare discovery, instruction delivery and verified outcomes separately.

### Sharing skills

Components can share a skill, a subskill or a short reference. Ask what would fail if the component that supplied it were unavailable. If only advice disappears, keep the operation independent.

In the [V1 skill hierarchy](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/SKILLS.md#aiur), pick one action or go straight to it by name. Follow another guide only for an open question. Stop when the request is answered.

Keep one source for each rule and load it once for the active step.

| What gets shared | What the consumer needs |
| --- | --- |
| Optional advice or an example | A link or supplied text. Skip it when absent. |
| Instructions the project requires | The specified version of the guide. Verify delivery for that step. |
| An operation, data or guarantee | The exact input or supported provider. Check permissions and handle absence explicitly. |

For example, [Merge Queue](/components/merge-queue#proposed-skill) points to [CI Diagnosis](/components/ci-diagnosis#proposed-skill) for a missing check. If the check might cover a different commit, consult [PR Check](/components/pr-evidence-check#proposed-skill). All three share one revision rule. Diagnosis alone needs no queue installation.

A shared name with several matches gives the agent a choice. A suggestion cannot override required instructions. If two required versions conflict, report both and stop the affected step. An unrelated step can continue.

The [graph](/components/graph?focus=BO-11) shows shared skill routes separately from the inputs needed for integration tests. A common name grants no access and creates no ticket prerequisite.

## Compose a workflow

For a broken build, start with [CI evidence](/apis/ci-failure-evidence). Search for existing repair work. If a claim is needed, acquire it once. Run a focused reproduction, prepare the patch and run independent checks in parallel. Verify the PR head against [review policy](/reference/merge-policy), then observe its merge.

An optional Executor handles exceptions within delegated limits. Resume a stalled change from the last verified effect. Preserve the direct path if coordinating takes longer. Compare [design tradeoffs](/v1/decisions), [build priorities](/v1/roadmap) and the [unrun trial](/v1/benchmark).

<!--@include: ../../../docs/research/2026-12-17-volunteer-agents/GUIDE.md-->

<span class="guide-links">[Quota Monitor](/components/group-quota) [Spend Limits](/components/spend-limits) [Review Policy](/components/review-policy)</span>

[Component spec](https://github.com/aiur-team/aiur/blob/95793784eadb8233597e20b2e94ab14f1d004528/docs/spec/volunteer-agents.md) and [Provider limits, tools and experiments](https://github.com/aiur-team/aiur/tree/95793784eadb8233597e20b2e94ab14f1d004528/docs/research/2026-12-17-volunteer-agents)
