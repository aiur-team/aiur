# Aiur v1 component review

[Start with the reviewed V1 plan](../../../V1.md) · [Current ticket order](implementation/launch/ORDER.md) · [Pilot and process](implementation/launch/PILOT.md)

**15 December 2026 · Research draft · Planning and evidence**

Can a smaller set of independently useful tools deliver verified work at least as quickly as asking an agent directly? This snapshot covers 78 proposed components, their build order and the decisions each would own. The BO identifiers refer to proposals in this review. The original proposal is historical. Later ticket work remains separate from runtime implementation.

**Current handoff** · [Implementation research and linked tickets](implementation/README.md) · [Small change rule](implementation/LEAN.md) · [Three ticket states](implementation/STATE.md) · [Shared state across machines](implementation/STORAGE.md)

## Start here

**Khala review** · [Channels, listener comparison, UI and encrypted hosting](implementation/integration/KHALA.md) · [Upgrade sequence](implementation/integration/KHALA.md#upgrade-sequence)

**Provider review** · [V0 routes and V1 ownership](implementation/launch/PROVIDERS.md) · [Claude App Server](implementation/launch/AIUR-CLAUDE.md) · [Google Neon follow-up](https://github.com/aiur-team/aiur/issues/9354)

**16 December continuation** · [Research coverage](TRACEABILITY.md) · [Implementation audit](audit/README.md) · [Architecture and experiments](DECISIONS.md) · [Build priorities](ROADMAP.md) · [Factory comparison and offline kit](BENCHMARK.md)

[Bash, native Git and Rust](studies/shell/README.md) · [Measured startup costs](studies/shell/launch.md) · [Worktree recovery](studies/shell/worktree.md)

[Codex Cloud handoff](HANDOFF.md) · [Decisions and open questions](CONTEXT.md) · [Local component library](https://github.com/aiur-team/aiur/blob/main/docs/research/2026-12-15-aiur-v1-component-review/library/README.md)

| What you need | Where to look |
| --- | --- |
| Earlier work beyond the interactive catalog | [Architecture, incident evidence, workbook and OGM study](archive/README.md) |
| Research assignments and external evidence | [Ten studies and 78 briefs](studies/README.md) |
| How the original design grouped dependencies | [Six milestones](ROLLOUT.md) and [seven component waves](#build-order) |
| How four factories compare | [Historical feature table and BO-05.1](FACTORIES.md) · [Separate A/B/C/D demo, on hold](benchmark/ABCD.md) |
| Current findings and their origins | [Generated matrix](audit/REPORT.md) and [historical starter inventory](inventory.json). [Audit rubric](HANDOFF.md#implementation-and-effort-audit) |
| What the website serves | [Marketing homepage](https://github.com/aiur-team/aiur/blob/main/website/HOMEPAGE.md) and [documentation build](https://github.com/aiur-team/aiur/blob/main/website/DOCUMENTATION.md). The detailed research library runs separately. |

The current snapshot supersedes the [earlier branch export](https://github.com/aiur-team/aiur/tree/34ff131957118e459a7c2fbede2c185369f97cf8/docs/research/2026-12-15-aiur-v1-component-review). **BO-15 is Request**. A user or authorized Executor answers with a Command. Public capability counts exclude one internal helper. The proposed interfaces are research targets. Audit current behavior before advertising them as available.

## Assignment for each machine

Review this plan independently against the Aiur and Open Game Maker (OGM) history available on your machine. Start with your own biggest sources of delay, failure, repeated work or recovery. Include successes where the existing tool beat direct delegation. Then trace the evidence to the proposed owners below.

1. **Describe coverage.** Give the dates, deployed revision, repositories and evidence sources you actually have. Separate direct agent runs from factory runs. Keep work from other machines separate when combining data. Label missing sources and uncertain attribution.
2. **Follow work to its outcome.** Distinguish requests, unique repository and ticket pairs, attempts, resumes, process exits, verified deliveries and merged PRs. Include open stalls and their ages. Where possible split waiting for a slot, setup, execution, review, CI, merge and manual recovery. Report sample sizes and comparable time windows.
3. **Challenge the proposed boundaries.** Find existing packages, commands, scripts or native features that already solve the problem. Look for duplicated policy, missing operations, stale claims, unnecessary dependencies and machine-specific workarounds. Check what changed between the deployed revision and current main. Identify what to reuse, drop, merge, split, move earlier or leave as a skill.
4. **Return up to five changes in impact order.** Cite the BO ID, evidence, estimated time or failures affected, uncertainty, proposed change and the smallest check that could disprove it. Include at least one counterexample if available. If two plans fit the evidence, say what would distinguish them.

Use existing evidence only. Leave daemons, runs, repositories, issues and labels untouched. Reply in the requesting conversation. Keep credentials, private URLs, identities, raw logs and machine details out of the response. Cite public issues or code and anonymized aggregate counts. State when a number cannot be supported.

### Suggested reply

> **Coverage** — machine A or B, repositories, dates, release, sample sizes and gaps.
>
> **BO-xx · recommended change** — observed outcome, numerator and denominator, evidence and alternative explanation. Give the affected owner or dependency, expected benefit, confidence and a test.
>
> **Keep as is** — one existing behavior worth protecting.
>
> **Unresolved** — what the other machine or a future trial could clarify.

## Read in this order

1. [Design principles and 43 decision rules](DESIGN.md)
2. [Current ticket order](implementation/launch/ORDER.md) and [reviewed specifications](implementation/README.md). For the original proposal see the [component pages](#component-pages).
3. [Registry crosswalk](REGISTRY.md) for 67 historical registry IDs and 114 capabilities, including one internal helper
4. [Fleet milestones and OGM proposals](INTEGRATIONS.md) for 47 existing tracker links and 14 consumer proposals awaiting separate approval
5. [Agent Roles](AGENT-ROLES.md) for mandatory skill delivery and tool evidence
6. [Machine-readable plan](plan.json) and [contract index](contracts.json) for precise dependencies, proposed paths, test cases, operation examples and policies

## Evidence worth checking

- **Run recovery.** The [driver report](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/nuc-findings/codex-driver-runs.md#L6-L25) counts 169 completed attempts on 95 distinct tickets. The [earlier brief](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/aiur-research-brief-v2.md) mentions 110 tickets. Reconcile the units and periods before estimating speed. Look for failures invisible to exit status. See [BO-01 Agent Runner](area-04.md#bo-01) and [BO-32 Run Snapshots](area-09.md#bo-32).
- **Idle work.** Compare [local progress and repository throughput](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/nuc-findings/velocity.md) with [recovery and review evidence](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/meta-improve-synthesis.md). Were workers idle with eligible work? Did a claim, quota, listener, approval or broken main block them? What did a person or Executor have to remember? See [BO-30 Scheduler](area-05.md#bo-30), [BO-36 Attention Inbox](area-02.md#bo-36) and [BO-78 Executor](area-09.md#bo-78).
- **Metric integrity.** Trace [usage emitted by the producer](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur/run_telemetry/usage_capture.ex#L59-L70) through [ledger ingestion](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/analytics/lib/analytics/ledger_store.py#L64-L111). Check missing or corrected totals. Confirm that [merged PRs and completed tickets](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur_web/operator_control_center/analytics/presenter.ex#L313-L359) count the intended entities. See [BO-22 Usage Ledger](area-07.md#bo-22) and [BO-33 Analytics](area-08.md#bo-33).
- **Experiments.** Check [the simplification experiment for issue #8716](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/experiment-analysis/8716-p1-simplify/README.md) against [BO-05 Experiments](area-08.md#bo-05). Which evidence would justify a rollout, rollback or an inconclusive result? Assess whether measuring added overhead.
- **Duplicate work.** Look for a repeated request, an expanded scope or a late review causing a second run. Check whether an existing ticket or PR could have been reused. See [BO-08 Request Intake](area-03.md#bo-08), [BO-03 Work Claims](area-03.md#bo-03) and [BO-50 Message Delivery](area-02.md#bo-50).

## Component pages

| Area | Components | Build-order IDs |
|---|---:|---|
| [Interfaces & APIs](area-01.md) | 6 | [BO-53](area-01.md#bo-53), [BO-44](area-01.md#bo-44), [BO-45](area-01.md#bo-45), [BO-48](area-01.md#bo-48), [BO-46](area-01.md#bo-46), [BO-52](area-01.md#bo-52) |
| [Communication](area-02.md) | 6 | [BO-49](area-02.md#bo-49), [BO-50](area-02.md#bo-50), [BO-15](area-02.md#bo-15), [BO-36](area-02.md#bo-36), [BO-51](area-02.md#bo-51), [BO-66](area-02.md#bo-66) |
| [Planning & tickets](area-03.md) | 5 | [BO-03](area-03.md#bo-03), [BO-08](area-03.md#bo-08), [BO-09](area-03.md#bo-09), [BO-29](area-03.md#bo-29), [BO-40](area-03.md#bo-40) |
| [Agents & workspaces](area-04.md) | 7 | [BO-01](area-04.md#bo-01), [BO-20](area-04.md#bo-20), [BO-13](area-04.md#bo-13), [BO-26](area-04.md#bo-26), [BO-27](area-04.md#bo-27), [BO-64](area-04.md#bo-64), [BO-65](area-04.md#bo-65) |
| [Workflow & scheduling](area-05.md) | 4 | [BO-19](area-05.md#bo-19), [BO-18](area-05.md#bo-18), [BO-28](area-05.md#bo-28), [BO-30](area-05.md#bo-30) |
| [Code & releases](area-06.md) | 8 | [BO-17](area-06.md#bo-17), [BO-14](area-06.md#bo-14), [BO-06](area-06.md#bo-06), [BO-10](area-06.md#bo-10), [BO-11](area-06.md#bo-11), [BO-34](area-06.md#bo-34), [BO-43](area-06.md#bo-43), [BO-57](area-06.md#bo-57) |
| [Usage & capacity](area-07.md) | 4 | [BO-23](area-07.md#bo-23), [BO-22](area-07.md#bo-22), [BO-25](area-07.md#bo-25), [BO-24](area-07.md#bo-24) |
| [Analytics & experiments](area-08.md) | 4 | [BO-05](area-08.md#bo-05), [BO-33](area-08.md#bo-33), [BO-61](area-08.md#bo-61), [BO-62](area-08.md#bo-62) |
| [Fleet & gateways](area-09.md) | 8 | [BO-78](area-09.md#bo-78), [BO-16](area-09.md#bo-16), [BO-37](area-09.md#bo-37), [BO-38](area-09.md#bo-38), [BO-31](area-09.md#bo-31), [BO-32](area-09.md#bo-32), [BO-39](area-09.md#bo-39), [BO-35](area-09.md#bo-35) |
| [UI components](area-10.md) | 4 | [BO-47](area-10.md#bo-47), [BO-58](area-10.md#bo-58), [BO-59](area-10.md#bo-59), [BO-60](area-10.md#bo-60) |
| [Voice & devices](area-11.md) | 9 | [BO-68](area-11.md#bo-68), [BO-69](area-11.md#bo-69), [BO-70](area-11.md#bo-70), [BO-71](area-11.md#bo-71), [BO-72](area-11.md#bo-72), [BO-73](area-11.md#bo-73), [BO-74](area-11.md#bo-74), [BO-75](area-11.md#bo-75), [BO-76](area-11.md#bo-76) |
| [Skills & tooling](area-12.md) | 6 | [BO-41](area-12.md#bo-41), [BO-42](area-12.md#bo-42), [BO-56](area-12.md#bo-56), [BO-55](area-12.md#bo-55), [BO-63](area-12.md#bo-63), [BO-67](area-12.md#bo-67) |
| [Setup & integrations](area-13.md) | 4 | [BO-02](area-13.md#bo-02), [BO-07](area-13.md#bo-07), [BO-21](area-13.md#bo-21), [BO-54](area-13.md#bo-54) |
| [Quality & contracts](area-14.md) | 3 | [BO-04](area-14.md#bo-04), [BO-12](area-14.md#bo-12), [BO-77](area-14.md#bo-77) |

## Build order

**Historical component order.** For V1 follow the [current ticket priorities](implementation/launch/ORDER.md) and focus on one component at a time. Neither the seven component waves below nor the [nine ticket waves](implementation/validation.md) authorize assignments or trials.

The table is sorted by expected impact. IDs remain stable when priority changes. A wave indicates the earliest integration round allowed by the 125 prerequisite links. These links describe verification order. Individual packages can prototype against fixtures without pulling every prerequisite into the runtime.

The longest chain by number of steps is [BO-01](area-04.md#bo-01) → [BO-37](area-09.md#bo-37) → [BO-38](area-09.md#bo-38) → [BO-68](area-11.md#bo-68) → [BO-70](area-11.md#bo-70) → [BO-71](area-11.md#bo-71) → [BO-77](area-14.md#bo-77). It spans seven waves. This is a structural dependency path, with no estimates of elapsed time. Start component tests at the first change. BO-77 closes the combined verification. Its full prerequisite list is on the ticket.

| Rank | ID | Component | Wave | Integration prerequisites | Intended outcome |
|---:|---|---|---:|---|---|
| 1 | [BO-01](area-04.md#bo-01) | Agent Runner | 1 | — | Give an agent a prompt and workspace. Get events, a final answer and an exit record. |
| 2 | [BO-03](area-03.md#bo-03) | Work Claims | 1 | — | Give one worker ownership of a ticket, even when two machines start together. |
| 3 | [BO-04](area-14.md#bo-04) | Shared Contracts | 1 | — | Define how Rust and TypeScript exchange data and how components describe their operations to clients. |
| 4 | [BO-20](area-04.md#bo-20) | Capability Routing | 1 | — | Use the provider’s own tools first and bridge only the missing capability. |
| 5 | [BO-49](area-02.md#bo-49) | Shared Chat | 1 | — | Bring people and agents into a shared Khala channel, across accounts or models. Install the service or embed the client independently. |
| 6 | [BO-50](area-02.md#bo-50) | Message Delivery | 2 | [BO-01](area-04.md#bo-01), [BO-49](area-02.md#bo-49), [BO-20](area-04.md#bo-20) | Set how an agent listens and track whether a message reached the intended session. |
| 7 | [BO-12](area-14.md#bo-12) | Code Health | 1 | — | Check changed code for dependency violations, repeated logic and unnecessary growth. |
| 8 | [BO-05](area-08.md#bo-05) | Experiments | 1 | — | Compare a change with its baseline, try different builds or evaluate a canary. Keep the question, evidence and decision together. |
| 9 | [BO-02](area-13.md#bo-02) | GitHub Access | 1 | — | Cache GitHub CLI reads and share an API budget across scripts and agents with gh-access. |
| 10 | [BO-07](area-13.md#bo-07) | Issue Tracker | 2 | [BO-02](area-13.md#bo-02) | Read and update work through one tracker contract with optional GitHub and Linear adapters. |
| 11 | [BO-08](area-03.md#bo-08) | Request Intake | 3 | [BO-07](area-13.md#bo-07), [BO-03](area-03.md#bo-03) | Find existing work and active owners before creating, expanding or combining tickets. |
| 12 | [BO-09](area-03.md#bo-09) | Ticket Handling | 3 | [BO-01](area-04.md#bo-01), [BO-03](area-03.md#bo-03), [BO-07](area-13.md#bo-07) | Explain a ticket’s next action, carry it out once and resume from recorded evidence. |
| 13 | [BO-19](area-05.md#bo-19) | Workflow Engine | 2 | [BO-01](area-04.md#bo-01), [BO-04](area-14.md#bo-04) | Run reusable steps in parallel and resume unfinished work. Include optional workflows for design review and continuous improvement. |
| 14 | [BO-15](area-02.md#bo-15) | Request | 2 | [BO-04](area-14.md#bo-04) | An agent asks a question. You or an authorized Executor can reply with a Command. |
| 15 | [BO-78](area-09.md#bo-78) | Executor | 4 | [BO-03](area-03.md#bo-03), [BO-09](area-03.md#bo-09), [BO-15](area-02.md#bo-15) | Use one agent as a command center to plan, delegate, monitor and steer work across projects and machines. |
| 16 | [BO-16](area-09.md#bo-16) | Message Bus | 2 | [BO-04](area-14.md#bo-04) | Publish one fact to interested subscribers. Retain selected streams for replay. |
| 17 | [BO-17](area-06.md#bo-17) | Repository Events | 3 | [BO-02](area-13.md#bo-02), [BO-16](area-09.md#bo-16) | Turn webhooks and catch-up reads into one stream of repository changes. |
| 18 | [BO-18](area-05.md#bo-18) | Triggers | 1 | — | Run an action when an event matches or a timer fires. |
| 19 | [BO-28](area-05.md#bo-28) | Host Capacity | 1 | — | Check whether a machine has room for one more worker before starting it. |
| 20 | [BO-23](area-07.md#bo-23) | Quota Monitor | 1 | — | Read provider limits, reset windows and optional estimates of remaining capacity. |
| 21 | [BO-22](area-07.md#bo-22) | Usage Ledger | 2 | [BO-04](area-14.md#bo-04) | Record token use once and calculate costs by model, run, project or retry. |
| 22 | [BO-29](area-03.md#bo-29) | Build Queue | 2 | [BO-04](area-14.md#bo-04) | Set work order, machine-time shares and weekly provider allowances by initiative. |
| 23 | [BO-25](area-07.md#bo-25) | Spend Limits | 3 | [BO-22](area-07.md#bo-22) | Check a proposed run against a budget before committing more money. |
| 24 | [BO-30](area-05.md#bo-30) | Scheduler | 3 | [BO-28](area-05.md#bo-28), [BO-29](area-03.md#bo-29), [BO-03](area-03.md#bo-03) | Rank ready work and choose an eligible machine using the same capacity snapshot. |
| 25 | [BO-24](area-07.md#bo-24) | Provider Selection | 4 | [BO-23](area-07.md#bo-23), [BO-25](area-07.md#bo-25) | Set model and account priority. Smart mode can use expiring quota to raise effort above a task’s minimum. |
| 26 | [BO-21](area-13.md#bo-21) | Configuration | 2 | [BO-04](area-14.md#bo-04) | Combine the settings shipped by selected components and show which value wins at each level. |
| 27 | [BO-13](area-04.md#bo-13) | Agent Sandbox | 1 | — | Run a whole worker under enforceable isolation and resource limits. |
| 28 | [BO-26](area-04.md#bo-26) | Workspace Manager | 1 | — | Give each worker an isolated checkout at the exact revision it requested. |
| 29 | [BO-37](area-09.md#bo-37) | Project Runtime | 2 | [BO-01](area-04.md#bo-01), [BO-13](area-04.md#bo-13), [BO-26](area-04.md#bo-26), [BO-28](area-05.md#bo-28) | Run several isolated repositories on one machine under a shared capacity limit. |
| 30 | [BO-38](area-09.md#bo-38) | Machine Gateway | 3 | [BO-37](area-09.md#bo-37) | Discover a gateway, inspect what it can do and address a permitted operation to it. |
| 31 | [BO-31](area-09.md#bo-31) | Run Telemetry | 2 | [BO-01](area-04.md#bo-01) | Collect live observations or import past records into one run history. |
| 32 | [BO-32](area-09.md#bo-32) | Run Snapshots | 3 | [BO-31](area-09.md#bo-31) | Turn a run’s event history into a current status any client can display. |
| 33 | [BO-39](area-09.md#bo-39) | Fleet View | 4 | [BO-38](area-09.md#bo-38), [BO-32](area-09.md#bo-32) | See one project across machines, including remote workers, queues and stale reports. |
| 34 | [BO-27](area-04.md#bo-27) | Workspace Prewarming | 2 | [BO-26](area-04.md#bo-26) | Build a reusable repository snapshot once so parallel workers can start faster. |
| 35 | [BO-40](area-03.md#bo-40) | Build Order | 2 | [BO-04](area-14.md#bo-04) | Turn a plan into tickets and parallel work. Open a saved dependency tree with just the renderer. |
| 36 | [BO-53](area-01.md#bo-53) | MCP Server | 2 | [BO-04](area-14.md#bo-04) | Connect agents to selected tools locally or remotely, even when they cannot install the Aiur CLI. |
| 37 | [BO-33](area-08.md#bo-33) | Analytics | 3 | [BO-31](area-09.md#bo-31), [BO-07](area-13.md#bo-07) | Ask where work stalled, how often a failure recurs or what changed. Combine measurements from selected components. |
| 38 | [BO-61](area-08.md#bo-61) | Experiment Statistics | 1 | — | Compare two saved samples and see how large and reliable the difference is. |
| 39 | [BO-14](area-06.md#bo-14) | Review Policy | 1 | — | Decide which findings an agent can resolve and which need human review. |
| 40 | [BO-06](area-06.md#bo-06) | Main Branch Health | 2 | [BO-02](area-13.md#bo-02) | Check whether the latest commit on the target branch has passed every required test. |
| 41 | [BO-10](area-06.md#bo-10) | PR Evidence Check | 2 | [BO-02](area-13.md#bo-02) | Check whether a pull request includes the proof required for its latest changes. |
| 42 | [BO-11](area-06.md#bo-11) | Merge Queue | 3 | [BO-06](area-06.md#bo-06), [BO-10](area-06.md#bo-10), [BO-14](area-06.md#bo-14) | Land approved changes in order and verify each one on the target branch. |
| 43 | [BO-34](area-06.md#bo-34) | CI Diagnosis | 2 | [BO-02](area-13.md#bo-02) | Find the evidence behind a failed check and suggest what to do next. |
| 44 | [BO-35](area-09.md#bo-35) | Incident Alerts | 3 | [BO-16](area-09.md#bo-16) | Group repeated failures into one incident and report when it clears. |
| 45 | [BO-36](area-02.md#bo-36) | Attention Inbox | 4 | [BO-15](area-02.md#bo-15), [BO-35](area-09.md#bo-35) | See unresolved cases and, in a proposed Unread view, messages waiting across connected sources. |
| 46 | [BO-44](area-01.md#bo-44) | Aiur SDK | 2 | [BO-04](area-14.md#bo-04) | Use typed component functions from TypeScript applications and scripts. |
| 47 | [BO-43](area-06.md#bo-43) | Release Automation | 2 | [BO-04](area-14.md#bo-04) | Publish changed components and skills nightly, with separate rules for stable releases. |
| 48 | [BO-45](area-01.md#bo-45) | CLI | 2 | [BO-04](area-14.md#bo-04) | Use one tool, a chosen set or the entire factory from a shell. Get readable answers or stable output for scripts. |
| 49 | [BO-47](area-10.md#bo-47) | UI Kit | 2 | [BO-04](area-14.md#bo-04) | Build a consistent interface from shared controls, cards, dialogs and styles. |
| 50 | [BO-48](area-01.md#bo-48) | Dashboard | 3 | [BO-47](area-10.md#bo-47) | A lightweight host that assembles the views and actions shipped by installed components. |
| 51 | [BO-41](area-12.md#bo-41) | Skill Manager | 2 | [BO-04](area-14.md#bo-04) | Package, install and update one skill with its instructions and scripts. |
| 52 | [BO-42](area-12.md#bo-42) | Skill Directory | 2 | [BO-04](area-14.md#bo-04) | Find tools for a task or inspect a project for recurring work worth simplifying. |
| 53 | [BO-46](area-01.md#bo-46) | Web API Host | 2 | [BO-04](area-14.md#bo-04) | Expose selected component operations and live updates to web clients. |
| 54 | [BO-52](area-01.md#bo-52) | TUI | 2 | [BO-04](area-14.md#bo-04) | Use one component or a whole factory through keyboard-driven menus, panels and actions. |
| 55 | [BO-58](area-10.md#bo-58) | Build Activity Board | 4 | [BO-40](area-03.md#bo-40), [BO-32](area-09.md#bo-32) | Show a project’s work as a list, a Kanban board, a timeline or a dependency graph. |
| 56 | [BO-59](area-10.md#bo-59) | Ticket Details | 3 | [BO-07](area-13.md#bo-07) | Open a ticket’s history, current owner and evidence without leaving the current page. |
| 57 | [BO-60](area-10.md#bo-60) | Conversation Widget | 3 | [BO-15](area-02.md#bo-15) | Add a chat input with attachments, dictation and optional voice controls. |
| 58 | [BO-54](area-13.md#bo-54) | Project Setup | 3 | [BO-21](area-13.md#bo-21), [BO-41](area-12.md#bo-41) | Prepare a repository with just the Aiur components the project chooses. |
| 59 | [BO-56](area-12.md#bo-56) | Documentation Site | 3 | [BO-42](area-12.md#bo-42), [BO-47](area-10.md#bo-47) | Publish aiur.team, its searchable component directory and the docs from the same release data. |
| 60 | [BO-57](area-06.md#bo-57) | Release Manager | 4 | [BO-38](area-09.md#bo-38), [BO-43](area-06.md#bo-43) | Deploy a published build to a machine, verify it and roll back if needed. |
| 61 | [BO-51](area-02.md#bo-51) | Agent Transcripts | 3 | [BO-31](area-09.md#bo-31) | Trace a run back to the instructions and replies that shaped it. Rejoin the original agent session if it is still available. |
| 62 | [BO-55](area-12.md#bo-55) | Research Spike | 1 | — | Investigate open questions and turn the findings into an actionable plan. |
| 63 | [BO-62](area-08.md#bo-62) | Configuration Optimizer | 3 | [BO-05](area-08.md#bo-05), [BO-61](area-08.md#bo-61), [BO-21](area-13.md#bo-21) | Use past results to suggest one settings change and a way to test it. |
| 64 | [BO-63](area-12.md#bo-63) | Artifact Bridge | 2 | [BO-20](area-04.md#bo-20) | Get an artifact through an authorized helper when your agent cannot access it directly. |
| 65 | [BO-64](area-04.md#bo-64) | Host Actions | 4 | [BO-38](area-09.md#bo-38) | Ask a machine to carry out a named task and send back the result. |
| 66 | [BO-65](area-04.md#bo-65) | Session Launcher | 1 | — | Start a terminal session for a project and reconnect to it later. |
| 67 | [BO-66](area-02.md#bo-66) | Notification Rules | 3 | [BO-16](area-09.md#bo-16) | Choose which events reach each device and which ones stay quiet. |
| 68 | [BO-67](area-12.md#bo-67) | MCP Builder | 1 | — | Help any project expose an existing operation and check that the MCP result matches direct use. |
| 69 | [BO-68](area-11.md#bo-68) | Device Pairing | 4 | [BO-38](area-09.md#bo-38) | Connect a new device to a machine and discover its available Aiur instances. |
| 70 | [BO-69](area-11.md#bo-69) | Push Relay | 5 | [BO-68](area-11.md#bo-68), [BO-66](area-02.md#bo-66) | Forward encrypted notifications to the Apple devices a person has registered. |
| 71 | [BO-70](area-11.md#bo-70) | Phone App | 5 | [BO-68](area-11.md#bo-68) | Check on a project and respond to pending requests from a phone. |
| 72 | [BO-71](area-11.md#bo-71) | Watch App | 6 | [BO-70](area-11.md#bo-70) | Glance at a project update or answer a short request from your wrist. |
| 73 | [BO-72](area-11.md#bo-72) | Speech Transcription | 1 | — | Turn microphone audio into live text and a final transcript. |
| 74 | [BO-73](area-11.md#bo-73) | Speech Synthesis | 1 | — | Turn written text into playable audio with a chosen voice. |
| 75 | [BO-74](area-11.md#bo-74) | ElevenLabs Adapter | 2 | [BO-72](area-11.md#bo-72), [BO-73](area-11.md#bo-73) | Use ElevenLabs for speech, transcription and usage reporting through a common interface. |
| 76 | [BO-75](area-11.md#bo-75) | Voice Conversation | 2 | [BO-72](area-11.md#bo-72), [BO-73](area-11.md#bo-73) | Run a spoken conversation that listens, replies aloud and handles interruptions. |
| 77 | [BO-76](area-11.md#bo-76) | Stream Deck | 2 | [BO-04](area-14.md#bo-04) | Put live project status and controls on physical Stream Deck keys. |
| 78 | [BO-77](area-14.md#bo-77) | Component Tests | 7 | [39 checks](area-14.md#bo-77) | Check a clean installation, compare behavior or run the fleet acceptance suite. |

## Using this snapshot

The component pages and JSON reflect the same draft. Read `tickets[].members` for the stable capability IDs and `tickets[].depends_on` for the graph. Shared acceptance checks apply in addition to each ticket’s own checks. BO-05.1, BO-19.1 and BO-48.1 are subtasks. Keep them with their parents when counting components.

From this directory, inspect one proposed owner and the work depending on it.

~~~sh
jq '.tickets[] | select(.id == "BO-01")' plan.json
jq -r '.tickets[] | select(.depends_on | index("BO-01")) | [.id, .title] | @tsv' plan.json
~~~

This review uses [Aiur 357f7724](https://github.com/aiur-team/aiur/tree/357f7724c1eb47319ac595c15ae6373b71350ed7) as the comparison base. Earlier inputs include the [component review](https://github.com/aiur-team/aiur/blob/9ebb7c9c08d872c27281db10d98caa0212d76210/docs/research/2026-12-15-component-library-review.md), [Replaceable Core](https://github.com/aiur-team/aiur/blob/9ebb7c9c08d872c27281db10d98caa0212d76210/docs/research/artifacts/2026-12-07-aiur-replaceable-core.md), [registry](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components.json) and [OGM handoff](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/HANDOFF.md). Individual citations preserve the revision inspected. Verify current behavior before treating an older observation as a live defect. The draft contains no run logs or live approval records.
