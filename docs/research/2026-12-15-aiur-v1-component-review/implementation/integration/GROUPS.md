# The 48 Aiur groups

The [catalog](groups.json) lists 48 product components. 44 groups organize 76 active tools. [Aiur](#aiur) assembles the factory. [Verify](#verify) explains formal checks. [Donate](#donate) has a standalone local helper. [Updates](#updates) is a planned workflow. A listing grants no permissions and adds no build prerequisite.

**21 separate** groups have one member. **14 browsing groups** collect related operations. **6 optional setups** suggest tools for a job. **3 shared code candidates** have a specific reuse test. See the [packaging rules](../requirements.md#component-packages) and [independent jobs](INDEPENDENT.md).

Read [Factory or product?](SCOPE.md) for context boundaries, caller requirements and differences within each group.

Use `node docs/v1.mts groups voice` for a short handoff. Keep the original ID, scope, underlying guide links and provider restrictions. The two deferred device apps stay outside the active list.

[Plan](#plan) / [Orchestrate](#orchestrate) / [Ship](#ship) / [Measure](#measure) / [Message](#message) / [Integrate](#integrate)

## Plan

### Intake

**Separate** — [Request Intake](../components/BO-08.md)

Clarify broad goals in conversation. Check for existing work before proposing tickets. Request handles formal decisions.

- Factory — Clarify what would count as success and find related work before proposing a ticket.
- Product — Match a player’s missing save report to an existing support ticket.
- Skill and code — Search only the chosen tracker. Let its owner approve any consolidation.

### Research

**Separate** — [Research Spike](../components/BO-55.md)

Answer a question with a research brief before committing to a ticket or a project.

- Factory — Trace how touch input works and test the riskiest assumption.
- Product — Investigate a creator’s balance question using selected match replays.
- Skill — Choose the question, permitted evidence and readers for each research note.

### Tickets

**Optional setup** — [Ticket Handling](../components/BO-09.md) / [Work Claims](../components/BO-03.md) / [Issue Tracker](../components/BO-07.md)

Offer tracking, lifecycle and claims together. A read-only issue lookup must work without a claim or write access.

- Factory — Track ownership, progress and the change that unblocks a ticket.
- Product — Show players the status of their own save recovery tickets.
- Code — Use a supported tracker. Expose only fields the player can read.

### Priorities

**Browse together** — [Build Order](../components/BO-40.md) / [Build Queue](../components/BO-29.md)

Build Order finds ready work offline. Build Queue owns project shares. Scheduler chooses the host.

- Factory — Find independent work that can start before an upstream change lands.
- Product — Order a studio’s queued asset jobs by project and dependency.
- Code — Connect the studio’s queue and projects. Leave machine selection to Scheduler.

### Workflows

**Browse together** — [Workflow Engine](../components/BO-19.md) / [Triggers](../components/BO-18.md)

Start a workflow by hand or route an event to a single task without the workflow engine.

- Factory — Resume integration when the required interface passes its checks.
- Product — Resume narration when the creator approves the current mission script.
- Code — Track each workflow separately. Match approvals to the exact script revision.

### Scheduler

**Separate** — [Scheduler](../components/BO-30.md)

Rank eligible repairs before fresh work. Respect each project’s share, landing rate, CI capacity and host limits.

- Factory — Place workers on machines that meet their requirements.
- Product — Find a graphics machine for a creator’s replay export.
- Code — Supply eligible jobs and current machine limits. Placement alone starts nothing.

## Orchestrate

### Aiur

**Factory package** — [Specification](../../../../spec/aiur.md) / [Proposal #9422](https://github.com/aiur-team/aiur/issues/9422) · The factory package uses each component’s own defaults, permissions and entry points. Setup starts no workers.

- Factory — Prepare a project with the default factory setup and add tools as needed.
- Factory use only in V1.
- Skill and code — Preview the selected components and check approval before installation. Starting work requires its own authorization.

### Runner

**Browse together** — [Agent Runner](../components/BO-01.md) / [Capability Routing](../components/BO-20.md)

Inspect a session without starting work. Runner tracks the attempt. Tickets tracks delivery. Eligible subscriptions need no API key.

- Factory — Recover a test result after losing the worker connection.
- Product — Ask an editor assistant to summarize the creator’s selected mission.
- Skill and code — Restrict each agent’s tools, data and delegation to its assigned task.

### Sandbox

**Separate** — [Agent Sandbox](../components/BO-13.md)

Isolate execution independently of the provider, checkout or method of delegation.

- Factory — Restrict a test worker’s files, network access and memory.
- Product — Isolate an editor assistant reading an uploaded map.
- Code — Apply the creator’s file and resource limits to every child process.

### Workspaces

**Shared code candidate** — [Workspace Manager](../components/BO-26.md) / [Workspace Prewarming](../components/BO-27.md)

Use one checkout owner with an optional prewarm hook. A failed warmup must leave a usable checkout.

- Factory — Prepare private checkouts of the same verified game commit.
- Product — Give an assistant a private draft of a creator’s Git-backed world.
- Code — Verify the world repository and commit. Keep writable copies separate.

### Gateway

**Optional setup** — [Machine Gateway](../components/BO-38.md) / [Host Capacity](../components/BO-28.md) / [Project Runtime](../components/BO-37.md) / [Host Actions](../components/BO-64.md)

Verify a local or hosted destination and its worker options. Add project supervision or remote actions only with their own grants.

- Factory — Check a build machine’s identity and available capacity.
- Product — Run an approved capture on a studio machine.
- Code — Register the capture action. Grant access only for the selected machine and build.

### Fleet

**Separate** — [Fleet View](../components/BO-39.md)

Read reports from many machines without the authority to run jobs on them.

- Factory — Compare worker reports from both gateways and flag stale claims.
- Product — Show studio operators which machines last reported each editor assistant job.
- Code — Use reports from participating gateways. Limit each studio to its own projects.

### History

**Shared code candidate** — [Run Telemetry](../components/BO-31.md) / [Run Snapshots](../components/BO-32.md) / [Agent Transcripts](../components/BO-51.md)

Test separate capture and replay exports against the same event format. Keep private transcript access separate.

- Factory — Reconstruct a pause between a test run and integration.
- Product — Show a creator where a narration attempt stopped.
- Code — Read only this creator’s job records. Check transcript access separately.

### Events

**Separate** — [Message Bus](../components/BO-16.md)

Publish once to interested readers. A subscription alone never grants authority to wake an agent.

- Factory — Publish a branch update to subscribers waiting for a specific change.
- Product — Notify the editor timeline when a scene finishes rendering.
- Code — Separate event sources and read positions by project. Recheck access on replay.

### Executor

**Separate** — [Executor](../components/BO-78.md)

The current agent can coordinate complex work. A single run needs no separate planner.

- Factory — Delegate independent work within the approved budget.
- Product — Coordinate a creator’s narration and thumbnail tasks.
- Skill — Give the lead only approved operations, limits and a clear stopping point.

## Ship

### Review

**Shared code candidate** — [PR Check](../components/BO-10.md) / [Review Policy](../components/BO-14.md) / [Branch Health](../components/BO-06.md)

PR Check owns latestChecks. Branch Health consumes the same rule. Keep reviewer permissions and approval policy separate.

- Factory — Check findings and approvals against the current pull request revision.
- Factory use only in V1.
- Code — Requires repository review evidence. Use Request for creative approvals.

### CI

**Separate** — [CI Diagnosis](../components/BO-34.md)

Explain one failed job from a log. Diagnosis needs neither merge authority nor a running review service.

- Factory — Trace a failed steering check to the responsible build job.
- Factory use only in V1.
- Skill — Requires a specific build attempt and its logs. Player incidents need runtime evidence.

### Tests

**Browse together** — [Component Tests](../components/BO-77.md) / [Code Health](../components/BO-12.md)

Portable consumer tests and static code checks can run independently on arbitrary projects.

- Factory — Compare steering behavior across browser and desktop builds.
- Factory use only in V1.
- Code — Checks software behavior and code changes. The editor defines playable level requirements.

### Verify

**Formal verification** — [Specification](../../../../spec/verify.md) / [Proposal #9544](https://github.com/aiur-team/aiur/issues/9544) · Verify explains one rule and its evidence. Tests compares that evidence with required cases. Review and Release decide whether to proceed.

- Factory — Check whether a stale claim can start a second worker.
- Product — Check whether a transfer can create inventory.
- Skill and code — Keep each project’s rules, authorized tools and results separate. A model proof covers only its definitions.

### Merge

**Separate** — [Merge Queue](../components/BO-11.md)

Use the native queue or a protected batch. Keep admission, failure diagnosis and proof of each merge separate.

- Factory — Confirm the approved revision reached the main branch.
- Factory use only in V1.
- Code — Requires a reviewed pull request and permission to change the target branch.

### Release

**Browse together** — [Release Manager](../components/BO-57.md) / [Release Automation](../components/BO-43.md)

Publishing a package and rolling a version out across machines have different credentials and rollback steps.

- Factory — Verify which game build reached the preview machine.
- Factory use only in V1.
- Code — Software deployment credentials cannot authorize publication of a creator’s world.

### Contracts

**Separate** — [Shared Contracts](../components/BO-04.md)

Validate operation declarations without installing a runtime client. Many tools use a declaration directly.

- Factory — Check a worker command’s inputs, results and error examples.
- Product — Validate an editor extension’s declared scene commands before listing them.
- Code — The app supplies the command rules. Its handler checks permission at use.

## Measure

### Models

**Separate** — [Model Registry](../components/BO-24.md)

Keep account selection with model eligibility. Balance reads and shared spend authorization have different owners.

- Factory — Resolve a ticket’s model, account and effort against current policy.
- Product — Choose an approved model for the editor’s dialogue assistant.
- Code — Respect the configured account order. Verify each release, permission and payment source.

### Usage

**Browse together** — [Usage Ledger](../components/BO-22.md) / [Quota Monitor](../components/BO-23.md)

Local cost records outlive provider quota windows. Record usage offline without account credentials.

- Factory — Read the usage billed to a ticket or check a provider balance.
- Product — Show the studio’s remaining OpenRouter balance for its dialogue assistant.
- Code — Use the studio’s provider account. Show when the balance was last checked.

### Budget

**Separate** — [Spend Limits](../components/BO-25.md)

An agent can track a spending target and pause. A strict shared limit needs one reservation authority or a verified provider cap.

- Factory — Reserve both workers’ costs against the same project limit.
- Product — Cap dialogue generation costs for a studio’s editor projects.
- Code — Track each job separately and enforce shared account limits across all projects.

### Donate

**Product workflow** — [Specification](../../../../spec/volunteer-agents.md) / [Helper #9400](https://github.com/aiur-team/aiur/issues/9400) · Donors set a schedule, limits and permission to open draft PRs at setup. Projects choose issues and models. The agent can post a model-only courtesy note and follow owner reviews on a draft fork PR. The human owner decides whether to merge.

- Factory — Offer reviewed tasks to contributors with spare subscription allowance.
- Factory use only in V1.
- Skill and code — The donor authorizes contributions at setup. Only the project owner can merge.

### Analytics

**Separate** — [Analytics](../components/BO-33.md)

Record facts and show history, intervals and gaps. Keep an app’s records separate from factory records.

- Factory — Record when a build pauses and query its restart history.
- Product — Record editor starts, failures and missing results by release.
- Code — Keep product records separate from factory history. Only Optimize investigates causes.

### Experiments

**Browse together** — [Experiments](../components/BO-05.md) / [Experiment Statistics](../components/BO-61.md)

Define a study from saved evidence. Estimate uncertainty only for supported designs. New trials require owner approval.

- Factory — Compare checkout times with and without a prepared workspace.
- Product — Compare editor load failures before and after a release.
- Skill and code — Before-and-after results describe change. A causal claim needs a suitable study design.

### Optimize

**Separate** — [Configuration Optimizer](../components/BO-62.md)

Diagnose slow delivery, stalls or unused capacity. For an app, propose a change only to that app. Approval stays with its owner.

- Factory — Investigate why ready jobs waited while workers were idle.
- Product — Investigate failed editor loads and propose a reversible change.
- Skill — Recommend a change with supporting evidence. A trial still needs approval.

## Message

### Chat

**Optional setup** — [Shared Chat](../components/BO-49.md) / [Chat](../components/BO-60.md)

Offer a shared thread with an optional widget. An embedded client can provide its own transport or UI.

- Factory — Share a handoff across machines in an authorized Khala channel.
- Product — Let collaborators discuss a scene in their editor.
- Code — Keep drafts and history with the selected account, project and thread.

### Request

**Optional setup** — [Request](../components/BO-15.md) / [Attention Inbox](../components/BO-36.md)

A headless Request accepts a Command without an inbox. The inbox can collect decisions and incidents.

- Factory — Route a decision to the right person and record their answer.
- Product — Ask a creator to approve a particular mission preview.
- Skill and code — Check who can answer and which preview they saw before recording approval.

### Voice

**Optional setup** — [Voice Conversation](../components/BO-75.md) / [Speech Transcription](../components/BO-72.md) / [Speech Synthesis](../components/BO-73.md) / [Voice Adapters](../components/BO-74.md)

Choose dictation, narration or conversation. Install only the selected provider route and request the microphone only for input.

- Factory — Dictate a bug report into an editable ticket draft.
- Product — Read a mission briefing aloud in the player’s chosen voice.
- Code — Select the approved voice provider. Narration needs no microphone access.

### Listeners

**Separate** — [Message Delivery](../components/BO-50.md)

Delivery filters and wakeups belong to agent sessions. They are independent of human alert preferences.

- Factory — Check whether Flight received the latest handoff during its turn.
- Product — Let approved creator mentions wake the editor assistant.
- Code — Recheck the channel, recipient, session and listening preferences before delivery.

### Alerts

**Browse together** — [Incident Alerts](../components/BO-35.md) / [Notification Rules](../components/BO-66.md) / [Push Relay](../components/BO-69.md)

Keep eligibility in the sender. The push relay handles opaque messages. Incident detection also works offline.

- Factory — Group repeated provider failures into one incident.
- Product — Suppress a preview reminder after the creator answers.
- Code — Match each reminder to a current Request, recipient and subscribed device.

### Devices

**Browse together** — [Device Pairing](../components/BO-68.md) / [Stream Deck](../components/BO-76.md)

Enroll a device and add physical shortcuts independently. Pairing alone grants no push or job permissions.

- Factory — Show the waiting build queue on a Stream Deck key.
- Product — Bind a Stream Deck key to an editor preview command.
- Code — Register the command and reject presses after the displayed project changes.

## Integrate

### CLI

**Separate** — [CLI](../components/BO-45.md)

Discover installed commands from declarations. A command need not load every advertised feature.

- Factory — Read the saved build order from a terminal.
- Product — List a creator’s scenes through an editor command.
- Code — The app must register its own commands and preserve the caller’s permissions.

### Terminal

**Browse together** — [TUI](../components/BO-52.md) / [Session Launcher](../components/BO-65.md)

Session Launcher can group authorized local agents without the TUI. Browsing a saved queue requires no terminal control.

- Factory — Reconnect to the lead’s original local project session.
- Factory use only in V1.
- Skill and code — Access requires the local user’s verified project and terminal session.

### SDK

**Separate** — [Aiur SDK](../components/BO-44.md)

A caller can consume a typed operation with a compatible reader. Avoid shipping one client for the whole factory.

- Factory — Read permitted ticket costs from a TypeScript build tool.
- Product — Look up a creator’s scenes in the desktop editor.
- Code — Connect the editor’s own scene lookup and check the expected response format.

### MCP

**Browse together** — [MCP Server](../components/BO-53.md) / [MCP Builder](../components/BO-67.md)

A recipe to expose another app’s tool does not require the Aiur server. The server has its own grants.

- Factory — Offer a coding assistant approved quota and ticket usage reads.
- Product — Let an editor assistant list scenes the creator can access.
- Skill and code — Use MCP Builder with the editor’s own handler and permissions.

### API

**Separate** — [Web API Host](../components/BO-46.md)

Expose authorized web routes and streams without requiring Dashboard or a particular deployment.

- Factory — Stream build updates to an authorized project status page.
- Product — Stream each creator’s export progress into their editor.
- Code — Expose separate routes and check project membership before streaming updates.

### Dashboard

**Optional setup** — [Dashboard](../components/BO-48.md) / [Build UI](../components/BO-58.md) / [Ticket Details](../components/BO-59.md)

Offer the board and ticket inspector together, with independent views for embedded clients and saved plans.

- Factory — Inspect Flight’s blockers, owner and latest checks.
- Product — Show a creator’s narration and thumbnail jobs together.
- Code — Supply authorized jobs to the activity view. Clear selections when projects change.

### UI

**Separate** — [UI Kit](../components/BO-47.md)

Reuse interface primitives without data access, agent sessions or an application shell.

- Factory — Confirm a worker pause in a keyboard-accessible dialog.
- Product — Confirm a scene deletion in the editor’s own theme.
- Code — Keep styles local. The host checks permission and performs the action.

### Skills

**Browse together** — [Skill Directory](../components/BO-42.md) / [Skill Manager](../components/BO-41.md)

Browse a guide without write access. Skill Manager owns installation, updates and rollback.

- Factory — Resolve the required guides for each worker role.
- Product — Give an editor assistant the studio’s approved dialogue guide.
- Skill and code — Select trusted guidance for each client. Verify it reaches the intended session.

### Docs

**Separate** — [Documentation Site](../components/BO-56.md)

Publish static guides independently of the toolkit used by an implementation agent.

- Factory — Publish guides for the factory commands available in each release.
- Product — Offer searchable help for the editor’s released scene commands.
- Code — Use public command descriptions and examples verified for that version.

### Artifacts

**Separate** — [Artifact Bridge](../components/BO-63.md)

Versioned file handoff needs explicit grants even when chat or a model account is already connected.

- Factory — Verify the approved design export before implementing the HUD.
- Product — Fetch one approved artwork revision for a creator’s scene.
- Skill and code — Check the source account, file version and permitted destination. The editor handles import.

### Setup

**Browse together** — [Configuration](../components/BO-21.md) / [Project Setup](../components/BO-54.md)

Inspect settings without installing tools. Project Setup previews the selected operations and their permissions.

- Factory — Preview repository changes before installing selected components.
- Product — Explain which studio setting controls the creator’s export.
- Code — Supply the editor’s settings and limits. Keep repository setup separate.

### GitHub

**Browse together** — [GitHub Access](../components/BO-02.md) / [Repo Events](../components/BO-17.md)

A shared read cache should work for scripts without a webhook service. Event ingestion can reuse it when installed.

- Factory — Recover missed review comments on a pull request.
- Product — Show creators new comments on their GitHub scene submissions.
- Code — Read only authorized repository discussions. Keep private results separate for each audience.

### Updates

**Product workflow** — [Specification](../../../../spec/updates.md) / [Proposal #9419](https://github.com/aiur-team/aiur/issues/9419) · Track changes since the last complete check. Reuse an existing updater for routine fixes. Only investigate new evidence that could affect this project. Ask the owner before adopting a feature.

- Factory — Check a new messaging capability or track stable Aiur releases across installed components.
- Product — Let a studio’s editor surface new work from artists the studio follows.
- Skill and code — Keep sources, ownership and decisions private to each project. Confirm access before acting on a change.
