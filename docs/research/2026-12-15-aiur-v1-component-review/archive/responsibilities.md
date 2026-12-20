# First map of responsibilities

**Historical draft · 15 December 2026**. The [architecture review](architecture.md) grouped 54 responsibilities into 12 areas. All remained pending. Each registry ID appears once in this map. Candidate numbers match the original item numbers in the [fleet ranking](architecture.md#prioritize-the-failures-that-stop-a-fleet). The [later catalog](catalog.md) considers multiple use cases for some of those IDs. The [current proposal](../README.md) assigns ownership differently.

## C5 Run Supervisor

| Responsibility | Registry | Earlier review | Proposal and rationale |
| --- | --- | --- | --- |
| C5.1 Agent runner | [`agent-runner`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/agent-runner.json) | Run supervisor | **Build**. One prompt and prepared directory produce one durable attempt. Ticket work becomes a caller. Includes terminal evidence and bounded wait. |
| C5.2 Provider adapters | [`harness-adapters`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/harness-adapters.json) | Harness adapters / runtime provider | **Adapt**. Codex and Claude handle start, turn, interrupt and supported resume. Separate model protocol from OS process supervision. |
| C5.3 Sandbox and limits | [`agent-sandbox`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/agent-sandbox.json) | Agent sandbox | **Adapt**. Enforce isolation and caps over the process tree. The sandbox accepts an existing workspace without importing its creator. |
| C5.4 Workspace preparation | [`workspace`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/workspace.json) | Workspace | **Keep**. Checkout, dependencies, hooks and retention belong to an optional caller. Scratch directories can be local to a run. |
| C5.5 Ticket worker | No dedicated ID | — | **Split**. Compose prompt, skills, branch, allowed tools, evidence and lease. Today these leak into agent-runner and provider frames. Calls the same runner as a person. |
| C5.6 Host operations | No dedicated ID | — | **Defer**. Candidate 9. Accept a typed request for a registered host action with scoped approval. Keep game screenshots and asset handlers in OGM. |

## C3 Ticket Core

| Responsibility | Registry | Earlier review | Proposal and rationale |
| --- | --- | --- | --- |
| C3.1 Ticket decisions | No dedicated ID | Ticket Core | **Build**. One answer for eligibility, outstanding work, next action and reason. Replace competing lifecycle decisions now spread through orchestration and tracker. |
| C3.2 Waits and recovery | No dedicated ID | — | **Split**. Candidate 3. Keep authoritative holds separate from derived blockers. Attach owner, next check, release condition and escalation to each wait. This can be part of Ticket decisions. |

## C4 Scheduler & Lease

| Responsibility | Registry | Earlier review | Proposal and rationale |
| --- | --- | --- | --- |
| C4.1 Scheduling | [`orchestration`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/orchestration.json) | Scheduler | **Split**. Choose from eligible work by capacity and priority. Current registry also owns parts of claims, ticket decisions and landing. Do not port the entire GenServer. |
| C4.2 Claims | No dedicated ID | Lease / claim | **Adapt**. One renewable claim per work item, checked again before effects. Reuse ownership revisions and rework receipts. Separate expiry from listing. |
| C4.3 Backend and host admission | No dedicated ID | Health patrol & fleet admission | **Build**. Candidates 2 and 4. A bad backend must pause new starts across tickets. Resource policy can run without the factory and should keep account and machine scopes distinct. |
| C4.4 Scheduled actions | No dedicated ID | Exec orders | **Defer**. Gas City exec orders cover deterministic periodic work. Avoid creating a worker to poll a deadline. |
| C4.5 Release and rollback | No dedicated ID | Release & promotion | **Adapt**. Candidate 5. Verify running build, containment and adoption after promotion. A staged build does not establish deployment. |

## C6 Landing

| Responsibility | Registry | Earlier review | Proposal and rationale |
| --- | --- | --- | --- |
| C6.1 Landing and CI | [`pr-lifecycle`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/pr-lifecycle.json) | Lander | **Split**. Candidate 6. Choose one landing owner per target and one repair per PR head. Reuse local queue checks. Actual behavior spans orchestration, GitHub and Workflows. |
| C6.2 Evidence check | No dedicated ID | PR body & evidence check | **Keep**. Keep PR body and test evidence checks separate from the merge decision. A check failure must have an actionable owner. |
| C6.3 Review policy | No dedicated ID | Review | **Adapt**. Preserve TypeScript decisions in Workflows. Workflows chooses when to review. Landing verifies the result for the current head. |
| C6.4 Main health and drain | No dedicated ID | — | **Split**. Candidate 6. Keep the latest required verdict distinct from a newer pending run. Feed scheduling a stop-new-work decision while allowing repair. |

## C2 Mirror

| Responsibility | Registry | Earlier review | Proposal and rationale |
| --- | --- | --- | --- |
| C2.1 Tracker | [`tracker`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/tracker.json) | Tracker contract | **Keep**. Normalize tracker facts. The reader cannot grant permission to start a worker. |
| C2.2 GitHub API and budget | [`github-access`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/github-access.json) | GitHub access & budget owner | **Adapt**. Share request accounting and cache. Include scripts during the transition. A local hold is an observation gap. |
| C2.3 GitHub observations | [`github-listeners`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/github-listeners.json)<br>[`github`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/github.json) | Mirror / ingest | **Split**. Mirror means a time-stamped read model. Split repair effects from polling. Cross-machine projections stay with Gateways. |
| C2.4 Linear | [`linear`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/linear.json) | Linear adapter | **Keep**. Optional tracker adapter. No dependency on the chosen issue service in the runner. |

## C1 Intake & Planner

| Responsibility | Registry | Earlier review | Proposal and rationale |
| --- | --- | --- | --- |
| C1.1 Intake and Build Order | [`build-orders`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/build-orders.json)<br>[`build-queue`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/build-queue.json) | Intake & planner | **Keep**. Plan scope, dependencies and queue order. Keep the rendering package under Surfaces. Shared intent belongs to gateways. |
| C1.2 Queue edits | No dedicated ID | — | **Adapt**. Treat add, remove and reorder as requests with durable receipts. A timed-out caller can find out whether the change applied. |

## C7 Workflows

| Responsibility | Registry | Earlier review | Proposal and rationale |
| --- | --- | --- | --- |
| C7.1 Workflows | [`workflow-engine`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/workflow-engine.json) | Workflows engine | **Adapt**. Versioned graphs with host operations for decisions and evidence. Keep stages separate from ticket status. OGM supplies domain policy. |
| C7.2 Packs | No dedicated ID | Packs | **Defer**. Version project skills and workflow choices together. Map the existing skills ID once under Surfaces. Avoid importing game rules into the runner. |

## C8 Commands & Decisions

| Responsibility | Registry | Earlier review | Proposal and rationale |
| --- | --- | --- | --- |
| C8.1 Commands | [`commands`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/commands.json) | Commands & decisions | **Keep**. Keep question, answer and human authorization semantics. The UI package displays them. |
| C8.2 Executor attention | [`executor-attention`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/executor-attention.json) | Executor attention | **Keep**. An optional observer and escalation inbox. Routine progress must survive an absent Executor. |
| C8.3 Conversations | [`conversations`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/conversations.json) | Conversations | **Keep**. Preserve transcripts and entry into a live session. Reading a transcript does not require owning the work. |
| C8.4 Delivery | [`listener-modes`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/listener-modes.json)<br>[`listener-spec`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/listener-spec.json) | Listener / delivery modes | **Adapt**. Candidate 7. Separate durable acceptance from delivery. Share steering modes with Khala. A waiting ticket needs a wake route. |
| C8.5 Notifications | [`notification-policy`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/notification-policy.json) | — | **Keep**. Device preferences remain separate from actual transport. Placeholder registry entry with no paths. |
| C8.6 External waits | No dedicated ID | — | **Defer**. Candidate 8. Give run wait to the runner first. Consider arbitrary file, PR and Command predicates later. |

## C9 Events & Experiments

| Responsibility | Registry | Earlier review | Proposal and rationale |
| --- | --- | --- | --- |
| C9.1 Event log | [`event-bus`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/event-bus.json) | Event log / bus | **Keep**. A consumer may relay the local run stream to the event bus. The runner must work when the bus is absent. |
| C9.2 Alerts | [`signal`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/signal.json) | Signal & alerts | **Adapt**. Aggregate one incident by scope and cause and emit a recovery event. Do not infer incident counts from alert rows. |
| C9.3 Measurements and views | [`telemetry`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/telemetry.json)<br>[`projections`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/projections.json) | Telemetry & projections | **Keep**. Read models for agents, hosts and surfaces. Preserve observation time, provenance and unknowns. |
| C9.4 Experiments | [`experiment-stats`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/experiment-stats.json)<br>[`experiments`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/experiments.json) | Experiments | **Keep**. Use stable cohorts and independent evidence for timing. The dashboard page stays under Surfaces. |
| C9.5 Usage and spend | [`accounting`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/accounting.json) | Accounting & spend | **Adapt**. Candidate 10. Keep per-run usage separate from account availability across machines. Make stale input explicit. |
| C9.6 Optimizer | [`optimizer`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/optimizer.json) | Optimization loop | **Defer**. The registry already has an optimizer. The proposed service would expand its role. Keep changes opt-in. |

## C10 Gateways view

| Responsibility | Registry | Earlier review | Proposal and rationale |
| --- | --- | --- | --- |
| C10.1 Gateways and placement | [`gateway-registry`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/gateway-registry.json)<br>[`gateway-state`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/gateway-state.json)<br>[`gateway-trust`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/gateway-trust.json)<br>[`machine-gateway`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/machine-gateway.json)<br>[`pairing-discovery`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/pairing-discovery.json) | Gateways | **Keep**. Independent machines and a reconciled view. Claims authorize execution. A stale peer view cannot grant it. |
| C10.2 Identity | [`identity`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/identity.json) | Identity | **Keep**. Machine and run IDs plus capabilities. Standalone callers can choose a local identity. |
| C10.3 Shared intent | [`intent`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/intent.json) | — | **Keep**. Replicate operator changes between machines. The review grouped this under intake, while its manifest describes cross-gateway intent. |

## C11 Surfaces

| Responsibility | Registry | Earlier review | Proposal and rationale |
| --- | --- | --- | --- |
| C11.1 CLI and setup | [`control-cli`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/control-cli.json)<br>[`init`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/init.json)<br>[`launcher`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/launcher.json) | Control CLI, launcher, init | **Adapt**. Keep existing daemon commands. Use a separate runner binary and optional alias. Setup is a consumer of config. |
| C11.2 Terminal UI | [`tui`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/tui.json) | TUI | **Keep**. Preserve existing TUI. It can show the new run status via an adapter. |
| C11.3 Dashboard | [`dashboard-ui`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/dashboard-ui.json)<br>[`experiments-page`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/experiments-page.json)<br>[`ticket-context`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/ticket-context.json)<br>[`web-kit`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/web-kit.json)<br>[`web-shell`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/web-shell.json) | Dashboard (web shell, web kit, dashboard UI) | **Keep**. Keep web shell, views, experiment page and ticket context. Change data adapters as needed. |
| C11.4 Embeddable UI | [`aiur-build-activity`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/aiur-build-activity.json)<br>[`aiur-build-order`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/aiur-build-order.json)<br>[`aiur-commands`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/aiur-commands.json)<br>[`aiur-conversation`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/aiur-conversation.json)<br>[`aiur-style`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/aiur-style.json)<br>[`aiur-ticket-detail`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/aiur-ticket-detail.json) | UI packages | **Keep**. Activity, Build Order, Commands, conversations, style and ticket detail. Distinct from the server features with similar names. |
| C11.5 Stream Deck | [`streamdeck-server`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/streamdeck-server.json)<br>[`streamdeck-sidecar`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/streamdeck-sidecar.json) | Stream Deck | **Keep**. Preserve server and sidecar as surface integrations. |
| C11.6 Mobile and push | [`mobile-app`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/mobile-app.json)<br>[`push-relay`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/push-relay.json)<br>[`relay-service`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/relay-service.json)<br>[`watch-apps`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/watch-apps.json) | Mobile, watch, push relay | **Keep**. Mobile and watch clients, push integration and relay service. Do not infer maturity from a reserved registry ID. |
| C11.7 Voice | [`voice-conversation-core`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/voice-conversation-core.json)<br>[`voice-conversation`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/voice-conversation.json)<br>[`voice-elevenlabs`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/voice-elevenlabs.json)<br>[`voice-stt`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/voice-stt.json)<br>[`voice-transcribe-core`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/voice-transcribe-core.json) | Voice | **Keep**. Voice input, conversation, providers and core libraries. Five explicit voice IDs. Steering stays under delivery. |
| C11.8 Documentation and skills | [`docs-site`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/docs-site.json)<br>[`skills`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/skills.json) | Docs and skills | **Keep**. Project instructions remain optional inputs. The OGM entry skill selects game work. Separate loader mechanics from content. |
| C11.9 Newsletter | [`newsletter`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/newsletter.json) | — | **Keep**. Reporting client missed by the shorter list. No role in scheduling. |

## C12 Config

| Responsibility | Registry | Earlier review | Proposal and rationale |
| --- | --- | --- | --- |
| C12.1 Configuration | [`config`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/config.json) | Config & policy schema | **Adapt**. Resolve typed policy at the edge. Do not load the full suite config for a library call. |
| C12.2 Common utilities | [`kernel`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/kernel.json) | Kernel | **Keep**. Shared implementation support. Grouped with C12 for review only. No blanket shared runtime dependency. |
| C12.3 Contracts | [`aiur-contracts`](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/aiur-contracts.json) | Wire contracts | **Adapt**. One source for versioned input and output. Generate Rust and TypeScript bindings and reject incompatible frames. |
| C12.4 Compatibility tests | No dedicated ID | Conformance harness / differential oracle | **Build**. Run consumer fixtures and compare decisions on recorded input. Use Gas City conformance where the exact protocol is implemented. |
| C12.5 Shared architecture checks | No dedicated ID | Boundary and language guards in CI | **Adapt**. Run the same standalone checks in Aiur, OGM and generated projects. Keep policies local. Cover duplicate owners, dependency direction, package contents and total growth. |
