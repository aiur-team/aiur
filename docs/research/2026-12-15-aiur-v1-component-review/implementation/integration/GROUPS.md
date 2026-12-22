# The 45 Aiur groups

The [catalog](groups.json) lists 45 product components. 44 groups organize 76 active tools. [Donate](#donate) has a standalone local helper and keeps the existing tool owners. Each component has one card, three features and one diagram. A listing grants no permissions and adds no build prerequisite.

**21 separate** groups have one member. **14 browsing groups** collect related operations. **6 optional setups** suggest tools for a job. **3 shared code candidates** have a specific reuse test. See the [packaging rules](../requirements.md#component-packages) and [independent jobs](INDEPENDENT.md).

Use `node docs/v1.mts groups voice` for a short handoff. Keep the original ID, scope, underlying guide links and provider restrictions. The two deferred device apps stay outside the active list.

[Plan](#plan) / [Orchestrate](#orchestrate) / [Ship](#ship) / [Measure](#measure) / [Message](#message) / [Integrate](#integrate)

## Plan

### Intake

**Separate** — [Request Intake](../components/BO-08.md)

Find existing work before creating a ticket. A decision on an open Request follows a different path.

### Research

**Separate** — [Research Spike](../components/BO-55.md)

Answer a question with a research brief before committing to a ticket or a project.

### Tickets

**Optional setup** — [Ticket Handling](../components/BO-09.md) / [Work Claims](../components/BO-03.md) / [Issue Tracker](../components/BO-07.md)

Offer tracking, lifecycle and claims together. A read-only issue lookup must work without a claim or write access.

### Priorities

**Browse together** — [Build Order](../components/BO-40.md) / [Build Queue](../components/BO-29.md)

Build Order finds ready work offline. Build Queue owns project shares. Scheduler chooses the host.

### Workflows

**Browse together** — [Workflow Engine](../components/BO-19.md) / [Triggers](../components/BO-18.md)

Start a workflow by hand or route an event to a single task without the workflow engine.

### Scheduler

**Separate** — [Scheduler](../components/BO-30.md)

Place ready work on a host with enough capacity. Leave dependency order and budget shares to Priorities.

## Orchestrate

### Runner

**Browse together** — [Agent Runner](../components/BO-01.md) / [Capability Routing](../components/BO-20.md)

Inspect a session without starting work. Runner tracks the attempt. Tickets tracks delivery. Eligible subscriptions need no API key.

### Sandbox

**Separate** — [Agent Sandbox](../components/BO-13.md)

Isolate execution independently of the provider, checkout or method of delegation.

### Workspaces

**Shared code candidate** — [Workspace Manager](../components/BO-26.md) / [Workspace Prewarming](../components/BO-27.md)

Use one checkout owner with an optional prewarm hook. A failed warmup must leave a usable checkout.

### Gateway

**Optional setup** — [Machine Gateway](../components/BO-38.md) / [Host Capacity](../components/BO-28.md) / [Project Runtime](../components/BO-37.md) / [Host Actions](../components/BO-64.md)

Start with host identity and capacity. Add project supervision or remote actions only with their own grants.

### Fleet

**Separate** — [Fleet View](../components/BO-39.md)

Read reports from many machines without the authority to run jobs on them.

### History

**Shared code candidate** — [Run Telemetry](../components/BO-31.md) / [Run Snapshots](../components/BO-32.md) / [Agent Transcripts](../components/BO-51.md)

Test separate capture and replay exports against the same event format. Keep private transcript access separate.

### Events

**Separate** — [Message Bus](../components/BO-16.md)

Publish once to interested readers. A subscription alone never grants authority to wake an agent.

### Executor

**Separate** — [Executor](../components/BO-78.md)

Choosing and supervising work stays optional. A single run needs no planner.

## Ship

### Review

**Shared code candidate** — [PR Check](../components/BO-10.md) / [Review Policy](../components/BO-14.md) / [Branch Health](../components/BO-06.md)

PR Check owns latestChecks. Branch Health consumes the same rule. Keep reviewer permissions and approval policy separate.

### CI

**Separate** — [CI Diagnosis](../components/BO-34.md)

Explain one failed job from a log. Diagnosis needs neither merge authority nor a running review service.

### Tests

**Browse together** — [Component Tests](../components/BO-77.md) / [Code Health](../components/BO-12.md)

Portable consumer tests and static code checks can run independently on arbitrary projects.

### Merge

**Separate** — [Merge Queue](../components/BO-11.md)

Queue admission, bisection and merge confirmation have their own authority and recovery requirements.

### Release

**Browse together** — [Release Manager](../components/BO-57.md) / [Release Automation](../components/BO-43.md)

Publishing a package and rolling a version out across machines have different credentials and rollback steps.

### Contracts

**Separate** — [Shared Contracts](../components/BO-04.md)

Validate operation declarations without installing a runtime client. Many tools use a declaration directly.

## Measure

### Models

**Separate** — [Model Registry](../components/BO-24.md)

Keep account selection with model eligibility. Balance reads and shared spend authorization have different owners.

### Usage

**Browse together** — [Usage Ledger](../components/BO-22.md) / [Quota Monitor](../components/BO-23.md)

Local cost records outlive provider quota windows. Record usage offline without account credentials.

### Budget

**Separate** — [Spend Limits](../components/BO-25.md)

Atomically reserve shared capacity. A quota reading by itself cannot prevent simultaneous overspend.

### Donate

**Product workflow** — [Specification](../../../../spec/volunteer-agents.md) / [Helper #9400](https://github.com/aiur-team/aiur/issues/9400)

Donors set a schedule, limits and permission to open draft PRs at setup. Projects choose issues and models. The agent can post a model-only courtesy note and follow owner reviews on a draft fork PR. The human owner decides whether to merge.

### Analytics

**Separate** — [Analytics](../components/BO-33.md)

Locate waiting and retry costs from exported records without configuration write access.

### Experiments

**Browse together** — [Experiments](../components/BO-05.md) / [Experiment Statistics](../components/BO-61.md)

Collect comparable runs separately from analyzing existing samples. Neither path authorizes a trial.

### Optimize

**Separate** — [Configuration Optimizer](../components/BO-62.md)

Suggest one reversible change without acquiring the authority to make it.

## Message

### Chat

**Optional setup** — [Shared Chat](../components/BO-49.md) / [Chat](../components/BO-60.md)

Offer a shared thread with an optional widget. An embedded client can provide its own transport or UI.

### Request

**Optional setup** — [Request](../components/BO-15.md) / [Attention Inbox](../components/BO-36.md)

A headless Request accepts a Command without an inbox. The inbox can collect decisions and incidents.

### Voice

**Optional setup** — [Voice Conversation](../components/BO-75.md) / [Speech Transcription](../components/BO-72.md) / [Speech Synthesis](../components/BO-73.md) / [Voice Adapters](../components/BO-74.md)

Choose dictation, narration or conversation. Install only the selected provider route and request the microphone only for input.

### Listeners

**Separate** — [Message Delivery](../components/BO-50.md)

Delivery filters and wakeups belong to agent sessions. They are independent of human alert preferences.

### Alerts

**Browse together** — [Incident Alerts](../components/BO-35.md) / [Notification Rules](../components/BO-66.md) / [Push Relay](../components/BO-69.md)

Keep eligibility in the sender. The push relay handles opaque messages. Incident detection also works offline.

### Devices

**Browse together** — [Device Pairing](../components/BO-68.md) / [Stream Deck](../components/BO-76.md)

Enroll a device and add physical shortcuts independently. Pairing alone grants no push or job permissions.

## Integrate

### CLI

**Separate** — [CLI](../components/BO-45.md)

Discover installed commands from declarations. A command need not load every advertised feature.

### Terminal

**Browse together** — [TUI](../components/BO-52.md) / [Session Launcher](../components/BO-65.md)

Session Launcher can group authorized local agents without the TUI. Browsing a saved queue requires no terminal control.

### SDK

**Separate** — [Aiur SDK](../components/BO-44.md)

A caller can consume a typed operation with a compatible reader. Avoid shipping one client for the whole factory.

### MCP

**Browse together** — [MCP Server](../components/BO-53.md) / [MCP Builder](../components/BO-67.md)

A recipe to expose another app’s tool does not require the Aiur server. The server has its own grants.

### API

**Separate** — [Web API Host](../components/BO-46.md)

Expose authorized web routes and streams without requiring Dashboard or a particular deployment.

### Dashboard

**Optional setup** — [Dashboard](../components/BO-48.md) / [Build UI](../components/BO-58.md) / [Ticket Details](../components/BO-59.md)

Offer the board and ticket inspector together, with independent views for embedded clients and saved plans.

### UI

**Separate** — [UI Kit](../components/BO-47.md)

Reuse interface primitives without data access, agent sessions or an application shell.

### Skills

**Browse together** — [Skill Directory](../components/BO-42.md) / [Skill Manager](../components/BO-41.md)

Browse a guide without write access. Skill Manager owns installation, updates and rollback.

### Docs

**Separate** — [Documentation Site](../components/BO-56.md)

Publish static guides independently of the toolkit used by an implementation agent.

### Artifacts

**Separate** — [Artifact Bridge](../components/BO-63.md)

Versioned file handoff needs explicit grants even when chat or a model account is already connected.

### Setup

**Browse together** — [Configuration](../components/BO-21.md) / [Project Setup](../components/BO-54.md)

Inspect settings without installing tools. Project Setup previews the selected operations and their permissions.

### GitHub

**Browse together** — [GitHub Access](../components/BO-02.md) / [Repo Events](../components/BO-17.md)

A shared read cache should work for scripts without a webhook service. Event ingestion can reuse it when installed.
