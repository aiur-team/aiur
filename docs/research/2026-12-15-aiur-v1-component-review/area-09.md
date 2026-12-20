# Fleet & gateways

[Review instructions](README.md) · [Common checks](DESIGN.md#common-checks) · [Registry map](REGISTRY.md)

These are draft boundaries. Evidence describes the cited revision. The checks are proposals for future verification.

- [BO-78 · Executor](area-09.md#bo-78)
- [BO-16 · Message Bus](area-09.md#bo-16)
- [BO-37 · Project Runtime](area-09.md#bo-37)
- [BO-38 · Machine Gateway](area-09.md#bo-38)
- [BO-31 · Run Telemetry](area-09.md#bo-31)
- [BO-32 · Run Snapshots](area-09.md#bo-32)
- [BO-39 · Fleet View](area-09.md#bo-39)
- [BO-35 · Incident Alerts](area-09.md#bo-35)

## BO-78

**Executor** · `executor-fallback` · `/aiur-executor` · Wave 4 · Impact rank 15

Use one agent as a command center to plan, delegate, monitor and steer work across projects and machines.

**Integration prerequisites**  [BO-03](area-03.md#bo-03), [BO-09](area-03.md#bo-09), [BO-15](area-02.md#bo-15)
**Direct dependents**  [BO-77](area-14.md#bo-77)

**Suggested sequence**  Follow [BO-18](area-05.md#bo-18) when practical.

Let one agent plan, delegate, monitor and steer work across projects. Check that the command center and listeners share claims and approvals, then close the session and let work continue.

Give a supported agent session a goal, permitted projects and limits. It can propose a plan, delegate through installed operations, answer status questions and redirect work. Offer the same controls through an optional command-center panel. A team can keep the agent active, call it only for exceptions, or run with no Executor. Listeners and the Executor share work claims and recorded decisions. On reconnect, reconstruct progress from those records. The agent owns no parallel queue, approval store or ticket lifecycle.

**Earlier evidence**  Dispatch already works without a dedicated Executor session. Existing listeners can wake an Executor. The standalone role and command-center view are proposed.

**Example**  Ask one agent to coordinate a release across two repositories. A listener sees the same ticket at the same time. One worker starts. Close the command center, let work continue, then resume from the recorded outcomes.

**Skill guidance**  Delegate through existing operations. Issue a Command only for a Request within the Executor’s authority. Keep human-only decisions with the user and route exceptions through Attention Inbox.

C8 Requests & Commands · optional supervisor command center coordinator triage exception dispatch operator steering · Registry [executor-attention](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/executor-attention.json)

[Executor role](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/concepts/executor.md#L3-L15) · [Wake path](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/executor_listener.ex#L1-L8)

**Judgment and code** · 2/5 · Skill-led

- **Agent**  Use /aiur-executor to turn a goal into a plan, negotiate tradeoffs and redirect existing workers as evidence changes.
- **Code**  Route actions through existing claims, decision records and permitted operations, with a small helper to restore the session from receipts.
- **Proposed change**  Keep the optional command center as a skill with a thin panel and avoid introducing another scheduler or queue.
- **Native alternative**  Use an existing agent session as command center. Remove special supervisory machinery when delegation, handoff and recovery work with shared records.
- **MCP**  An agent can coordinate with the operations it already has. Exposing an unrestricted delegation tool would obscure authority.
- **Risk**  Replay can repeat a side effect or wake the wrong agent.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/executor_listener.ex#L171-L188)**  The Executor listener replayed subscribed events from a watermark and halted replay when delivery failed.

**Review checks**

- Compare direct delegation with the command center active, on demand and absent. Race a listener with its request and reconnect after a lost receipt. Require one worker, one decision and continued progress while the agent is offline.
- Close the supervising session after delegation, let a listener continue the task and verify reconnecting starts no second worker.
- Start as a thin coordinator skill. Ask one session to delegate, inspect, pause and resume. Switch provider or login, reconcile in-flight work from the owners and prove progress with the coordinator absent.

[Back to build order](README.md#build-order)

---

## BO-16

**Message Bus** · `event-journal` · `/aiur-events bus` · Wave 2 · Impact rank 16

Publish one fact to interested subscribers. Retain selected streams for replay.

**Integration prerequisites**  [BO-04](area-14.md#bo-04)
**Direct dependents**  [BO-17](area-06.md#bo-17), [BO-35](area-09.md#bo-35), [BO-66](area-02.md#bo-66)

Publish each fact once, with replay for disconnected subscribers. This gives listeners a common input without coupling them to chat.

Publish a scoped event with its source, subject and revision. Callers can subscribe to matching events and disconnect without launching a worker. Readers of retained streams can resume from a cursor. For live-only topics, recover missed facts from the source. Keep chat, ticket state and wake decisions outside the bus.

**Earlier evidence**  The backends package exposes a topic exchange, event IDs and journal independently. In Aiur, GitHub and CI notifications are live. A reconnect needs a fresh source check. Some other streams are retained. Event IDs are local to each instance.

**Example**  One progress update refreshes the dashboard and a terminal subscriber. An optional rule can forward a summary to a channel. None of those reads starts another worker.

**Skill guidance**  Show matching topics, whether they replay and what each subscriber does. Subscribe without running an agent.

C9 Events & Experiments · message bus event journal event log publish subscribe listener subscriptions observe fan out replay · Registry [event-bus](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/event-bus.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/concepts/message-bus.md) · [aiur-agent](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/skills.md#agent-workspace-skills) · [Topic exchange](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/events.ex#L13-L25) · [Standalone backend](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/packages/elixir/backends/README.md#L19-L28) · [Replay rules](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/concepts/message-bus.md#L36-L49) · [Subscription rules](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/concepts/message-bus.md#L97-L109)

**Judgment and code** · 5/5 · Code

- **Agent**  Use /aiur-events bus to inspect subscriptions and explain whether a missed event can be replayed or requires checking the source.
- **Code**  Match topics, preserve event identity within its source and resume retained streams from a cursor.
- **Proposed change**  Keep the bus focused on publishing and subscribing so ordinary events never need an agent to interpret or forward them.
- **Native alternative**  Use native event streams where ordering and replay survive disconnects. Retain a common adapter only for cross-provider consumption.
- **MCP**  The Message Bus owns subscriptions and replay. A client can read a scoped result without receiving the underlying event stream.
- **Risk**  Replay can repeat a side effect or wake the wrong agent.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/events.ex#L13-L31)**  The event facade delegated publication to Publisher and subscription and removal to Exchange.

**Review checks**

- Disconnect and reconnect ten times. Publish one fact. Require one observation per intended subscriber, no extra agent starts and no missing retained events. Compare with a direct callback.
- Reconnect to a retained stream and a live topic and verify only the retained events replay without waking a worker.
- Durable dispatch facts survive a missing subscriber. Recover by cursor and unique event ID after restart. Keep chat contents outside the work journal.

[Back to build order](README.md#build-order)

---

## BO-37

**Project Runtime** · `project-runtime` · `/aiur-project-runtime` · Wave 2 · Impact rank 29

Run several isolated repositories on one machine under a shared capacity limit.

**Integration prerequisites**  [BO-01](area-04.md#bo-01), [BO-13](area-04.md#bo-13), [BO-26](area-04.md#bo-26), [BO-28](area-05.md#bo-28)
**Direct dependents**  [BO-38](area-09.md#bo-38)

Run several repositories under one host budget. Prove an interrupted or overloaded project cannot take resources from its neighbors.

Give each project its own settings, queues, workflow, workspace root and run history. Pause, reload or hand off one project without disturbing its neighbors. Preserve single-project defaults and expose the source of effective settings.

**Earlier evidence**  Project trees and isolated controls have closed implementation tickets. The December 10 test did not run with a second project.

**Example**  Reload Open Game Maker while a worker in a second repository continues with its original settings.

**Skill guidance**  List project contexts and compare effective settings before targeting a change.

C10 Gateways view · multi repo multirepo multi project repository isolation MPG-301 #7594 MPG-302 #7635 #7615 MPG-303 #7643 #7616 MPG-304 #7644 #7617 MPG-305 #7645 #7618 MPG-306 #7653 #7619 MPG-308 #7660 #7621 · Registry [kernel](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/kernel.json), [config](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/config.json)

[Project trees #7653](https://github.com/aiur-team/aiur/issues/7653) · [Independent controls #7660](https://github.com/aiur-team/aiur/issues/7660) · [Acceptance record](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/docs/research/MPG-701-evidence.md#L23-L36)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to select a repository, preview its effective settings and request a scoped pause or reload.
- **Code**  Scope state, queues and commands to a project. Enforce the shared machine limit while leaving other projects running.
- **Proposed change**  Allow implicit project selection only for an unambiguous single project. Require an explicit target for changes in a mixed workspace.
- **Native alternative**  Use a managed runtime when project isolation, shared host limits and restart behavior hold across repositories without a resident Aiur process.
- **MCP**  Start and stop are machine operations. Keep them separate from read-only fleet inspection.
- **Risk**  Disconnected machines can report stale ownership or capacity.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/project.ex#L22-L38)**  The project module scopes keys and topics by current project identity but returns them unchanged when context is absent.

**Review checks**

- Run two repositories concurrently. Change settings and pause one. Require isolated work, one shared cap and no interruption of the other repository.
- Run two repositories with the same ticket number. Reject an unscoped pause, then pause one and verify the other keeps working.
- Run OGM and V1 side by side with separate worktrees, settings, histories and pauses. A host has one capacity ceiling. Fault one repository and require the other to continue.

[Back to build order](README.md#build-order)

---

## BO-38

**Machine Gateway** · `group-gateway` · `/aiur-gateway machine` · Wave 3 · Impact rank 30

Discover a gateway, inspect what it can do and address a permitted operation to it.

**Integration prerequisites**  [BO-37](area-09.md#bo-37)
**Direct dependents**  [BO-39](area-09.md#bo-39), [BO-57](area-06.md#bo-57), [BO-64](area-04.md#bo-64), [BO-68](area-11.md#bo-68)

Expose the projects available on one machine, their health and permitted operations. Reconnect without duplicating a remote request.

**Why group these capabilities**  Registration, grants and commands all refer to one machine identity. One protocol keeps the receiver, scope, request ID and result consistent across the CLI, TUI and dashboard.

Ship a read-only client that neither hosts workers nor requires write privileges. Keep grants enforced by the receiver. Project Runtime and Fleet View have separate consumers and can run without remote control.

**Example**  List machines from a laptop, then request the queue for one project. A disconnected target returns a visible failure with no queued write.

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to inspect permitted operations, identify the intended machine and relay its receipt.
- **Code**  Verify the gateway, project, caller and grant at the receiver. Reconcile interrupted requests against the original target.
- **Proposed change**  Keep discovery read-only by default and separate from remote changes. A recommendation cannot grant access or redirect a pending write.
- **Native alternative**  Use a native remote session when it addresses the intended machine and project with equivalent permissions and a verifiable result.
- **MCP**  Resolve a registered, authorized target. A gateway may host MCP but general remote machine control is outside the pilot.
- **Risk**  Disconnected machines can report stale ownership or capacity.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/gateway/grant_confirmation.ex#L46-L60)**  Grant confirmation checks the requested peer, categories and local gateway identity against an open decision and rejects stale grants.

**Review checks**

- Verify two hosts, denied operations, replayed requests and offline behavior. Compare the time needed to obtain the same verified result from the intended machine.
- Lose a response and discover a replacement gateway. Check the original receipt and never send that change to the replacement.
- Verify the second machine and first machine independently and together. Publish last contact, capacity and permitted operations. Reconcile command receipts after a lost reply. Treat hosted sessions as capability-based destinations, never assumed gateways.

### Machine Gateway · `machine-gateway`

Give one machine a stable identity and report the Aiur instances it can run.

Represent a machine once, even when several launches or projects share it. Report capabilities, instance IDs, queue, active work, capacity and last observation. Keep local work independent of peer availability. The gateway can host a factory or expose just the requested operations.

**Earlier evidence**  The registry’s machine-gateway module reads instance records. The broader hosting role spans the launcher, project trees and gateway summaries. Live acceptance is open.

**Example**  List a machine running two projects as one machine, with a shared limit of four workers.

**Check**  Check the same projects, machine identities, observations and owners. Include a peer outage and replay.

**Skill guidance**  Identify the machine, projects and running instances before selecting a target.

C10 Gateways view · multi machine multi repo machine host fleet instance gateway_id MPG-001 #7603 #7581 MPG-309 #7661 #7622 MPG-407 #7637 #7597 · Registry [machine-gateway](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/machine-gateway.json), [launcher](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/launcher.json)

[Capabilities](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/concepts/capabilities.md#L133-L161) · [Rollout #8484](https://github.com/aiur-team/aiur/issues/8484) · [Gateway intent](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/docs/research/multi-gateway/intent.md#L7-L45)

### Machine Directory · `machine-directory`

Discover available machines, the instances they run and what each can do.

Look up a machine by its stable identity and list the instances and operations it advertises. Include the most recent contact time so a caller can distinguish an unavailable machine from one that lacks a requested capability.

**Earlier evidence**  Gateway and instance identifiers are distinct. Peer registration, manual entry and network discovery are part of the rollout. Two-machine verification is open.

**Example**  Find which connected machine offers a graphics preview task.

**Check**  Check the same projects, machine identities, observations and owners. Include a peer outage and replay.

**Skill guidance**  List registered machines, identifiers and last contact times.

C10 Gateways view · Identity MPG-201 #7633 #7584 MPG-207 #7652 #7590 MPG-208 #7657 #7591 · Registry [identity](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/identity.json), [machine-gateway](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/machine-gateway.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/identity.json)

### Gateway Permissions · `gateway-permissions`

Control which actions one machine can request from another.

Grant a specific machine access to a selected set of operations on a peer. Check a proposed action against the current grant and return the decision. The owner can inspect or revoke that grant without changing unrelated connections.

**Earlier evidence**  Grant handling and peer communication are in the app.

**Example**  Let the laptop read fleet status while keeping deployment controls on the first machine.

**Check**  Check the same projects, machine identities, observations and owners. Include a peer outage and replay.

**Skill guidance**  Check the caller’s grant for this project, machine and action.

C10 Gateways view · Gateways MPG-205 #7634 #7588 MPG-206 #7642 #7589 · Registry [gateway-registry](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/gateway-registry.json), [gateway-trust](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/gateway-trust.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/cli-gateways.md)

### Gateway Control · `gateway-control`

Address one machine and project from any client and see who accepted a request.

Resolve gateway, instance and project independently. Check permission at the receiving gateway, deduplicate retried writes and report the outcome. An unreachable peer fails promptly. Only explicit durable instructions such as a fleet pause survive disconnection.

**Earlier evidence**  CLI selectors and receiving-side checks exist. Cross-machine verification and the remaining enrollment work are open.

**Example**  Ask for the queue of one project on the second machine. An offline response never schedules a future command.

**Check**  Check the same projects, machine identities, observations and owners. Include a peer outage and replay.

**Skill guidance**  Resolve the target, preview scope and report the receiver’s acknowledgment.

C10 Gateways view · remote command delegation gateway project instance multi machine MPG-106 #7640 #7609 MPG-202 #7641 #7585 MPG-203 #7613 #7586 MPG-204 #7614 #7587 MPG-311 #7663 #7624 MPG-406 #7654 #7628 · Registry [gateway-trust](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/gateway-trust.json), [control-cli](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/control-cli.json)

[CLI commands](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/cli-gateways.md) · [Remote proof #7667](https://github.com/aiur-team/aiur/issues/7667) · [Enrollment #8574](https://github.com/aiur-team/aiur/issues/8574)

[Back to build order](README.md#build-order)

---

## BO-31

**Run Telemetry** · `group-telemetry` · `/aiur-monitor telemetry` · Wave 2 · Impact rank 31

Collect live observations or import past records into one run history.

**Integration prerequisites**  [BO-01](area-04.md#bo-01)
**Direct dependents**  [BO-32](area-09.md#bo-32), [BO-33](area-08.md#bo-33), [BO-51](area-02.md#bo-51)

Import run records and collect live observations with matching IDs. Diagnose hangs from evidence that survives worker exit.

**Why group these capabilities**  Live collection and offline import normalize the same run IDs, timestamps and sources. One validation path prevents duplicate or inconsistent measurements.

The importer can run on a file without a running collector. Event delivery remains independent. No analytics or dashboard is required to emit a sample.

**Example**  Backfill a missing merge time from a PR. Importing the same evidence twice leaves one attributed observation.

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to import a trace or inspect collection gaps for one run.
- **Code**  Preserve source identity, event order and missing observations across live capture and import without blocking the worker.
- **Proposed change**  Separate successful work from successful recording so an unavailable collector leaves a visible gap rather than a false zero.
- **Native alternative**  Ingest native traces when they include terminal records and stable run IDs. Remove duplicate collectors for covered providers.
- **MCP**  Keep collection and imports near the run. Read one result from Run Snapshots or Usage Ledger.
- **Risk**  Missing observations can be mistaken for success or zero cost.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/run_telemetry.ex#L113-L126)**  RunTelemetry.record returns success even when recording is disabled or the writer exits.

**Review checks**

- Compare a direct import and live capture against a frozen sample. Check duplicates, unknown times, attribution and overhead on the worker.
- Stop the writer mid-run, then import overlapping records twice. Preserve the terminal result, count each observation once and flag remaining gaps.
- Unify live and offline replay. Cover mirrored events, carried points, missing source identity, two repositories with ticket #42, late corrections and bounded incremental summaries.

### Run and Host Telemetry · `run-and-host-telemetry`

Record what workers and machines were doing at the same point in time.

Capture time-stamped worker activity alongside machine measurements such as CPU, memory and disk usage. Link each observation to its host and run so a script can compare slow and fast attempts even when no dashboard was open.

**Earlier evidence**  The app records worker activity and host health.

**Example**  Check whether startup delays coincided with sixteen agents compiling dependencies at once.

**Check**  Check the same projects, machine identities, observations and owners. Include a peer outage and replay.

**Skill guidance**  Sample load and worker metrics. Include machine identity, time and missing intervals.

C9 Events & Experiments · Telemetry & projections · Registry [telemetry](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/telemetry.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/concepts/operating-aiur.md) · [aiur-monitor](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/skills.md#executor-skills)

### Telemetry Import · `telemetry-import`

Turn scattered logs and ticket history into records you can compare.

Read a set of logs and line up events by run, ticket and time. Recover missing milestones from other recorded activity when the evidence supports it. Keep a link to the source of each recovered value and leave unresolved gaps visible.

**Earlier evidence**  The repository has a reducer and a milestone backfill tool. Some paths need Elixir.

**Example**  Recover a missing merge time from the linked pull request after a logging outage.

**Check**  Compare with a checked calculation on a frozen sample. Include missing data, uncertainty and time to a usable answer.

**Skill guidance**  Validate source and time units. Import the same sample twice and check deduplication.

C9 Events & Experiments · Telemetry & projections · Registry [telemetry](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/telemetry.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/analytics/README.md#L70-L88)

[Back to build order](README.md#build-order)

---

## BO-32

**Run Snapshots** · `run-snapshots` · `/aiur-monitor snapshot` · Wave 3 · Impact rank 32

Turn a run’s event history into a current status any client can display.

**Integration prerequisites**  [BO-31](area-09.md#bo-31)
**Direct dependents**  [BO-39](area-09.md#bo-39), [BO-58](area-10.md#bo-58)

Give every client the same current run state. Replaying the same events must produce the same snapshot.

Fold the runner’s existing events through a specified position. Return phase, waiting reason and last verified result. Each view can rebuild this snapshot without creating a second source of run status.

**Earlier evidence**  The application already builds snapshots for UI consumers.

**Example**  Show the same paused state in the terminal and the phone app after reconnecting.

**Skill guidance**  Read through a specified event position. Return the last confirmed phase and its age.

C9 Events & Experiments · Telemetry & projections · Registry [projections](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/projections.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/projections.json) · [aiur-monitor](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/skills.md#executor-skills)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to request a snapshot at a specific event position and report its freshness.
- **Code**  Rebuild phase, waiting reason and terminal evidence from the same recorded events, preserving partial and unavailable states.
- **Proposed change**  Keep a single projection shared by all clients. An agent’s reading of a transcript must never become authoritative run status.
- **Native alternative**  Use native status directly when it can reproduce the same answer after reconnect. Keep a projection only across inconsistent sources.
- **MCP**  Return status, progress and latest evidence for one permitted run. Do not return the entire log by default.
- **Risk**  Missing observations can be mistaken for success or zero cost.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/current_run_outcome_snapshot/projection.ex#L43-L64)**  The outcome projection marks invalid merge entries and truncated results as partial before returning the public state.

**Review checks**

- Check the same projects, machine identities, observations and owners. Include a peer outage and replay.
- Replay a truncated stream twice at the same position. Both clients must report the same incomplete status without inventing success.

[Back to build order](README.md#build-order)

---

## BO-39

**Fleet View** · `fleet-view` · `/aiur-monitor fleet` · Wave 4 · Impact rank 33

See one project across machines, including remote workers, queues and stale reports.

**Integration prerequisites**  [BO-38](area-09.md#bo-38), [BO-32](area-09.md#bo-32)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Show one project across machines. Distinguish a disconnected gateway from an idle worker and reconcile on reconnect.

Combine time-stamped observations by repository, gateway and daemon. Show the age of every last report and whether the peer can be reached. A viewer can display a last known owner. A writer must recheck Work Claims before acting. Show weekly shares per account beside machine-time targets, actual service, in-flight commitments and paused or stale peers. Mount the Build Queue editor without duplicating its rules.

**Earlier evidence**  The reconciled API exists. The gateway view still has a placeholder for local agents and queues. The all-gateway dashboard and live offline checks remain open.

**Example**  Check the second machine’s latest work while the first machine’s last report is an hour old.

**Skill guidance**  Show the source, age and last reported state for every peer. Never grant work from this view.

C10 Gateways view · Gateways MPG-209 #7658 #7592 MPG-602 #7648 #7629 MPG-604 #7665 #7631 · Registry [gateway-state](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/gateway-state.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/cli-gateways.md) · [aiur-monitor](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/skills.md#executor-skills) · [Reconciled reads](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/cli-gateways.md#L72-L88) · [Dashboard gap](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur_web/live/gateway_live.ex#L82-L94)

**Judgment and code** · 5/5 · Code

- **Agent**  /aiur-monitor fleet shows a named project across gateways and points to the observation behind each displayed owner.
- **Code**  Reconcile records by repository and ticket, show freshness and require a fresh Work Claims check before changing ownership.
- **Proposed change**  Reuse one reconciliation function across the CLI, TUI, Node and dashboard so no view infers ownership.
- **Native alternative**  Use native fleet views where they cover every selected machine. Retain aggregation only for missing hosts or conflicting freshness information.
- **MCP**  Use the constituent status and capacity operations. Add a combined read only if measured latency warrants it.
- **Risk**  Disconnected machines can report stale ownership or capacity.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/gateway/reconcile_policy.rs#L55-L65)**  The Rust reconciliation function returns no owner when observations disagree at the latest ownership epoch.

**Review checks**

- Check the same projects, machine identities, observations and owners. Include a peer outage and replay.
- Two machines name different owners at the same revision, so every interface shows a conflict and grants no new claim.
- Show both projects across fresh and stale hosts. Embed the owners’ allocation editor and account meters. Compare requested shares, time actually used, unassigned work and the reason for each hold. Link the current policy revision.

[Back to build order](README.md#build-order)

---

## BO-35

**Incident Alerts** · `incident-alerts` · `/aiur-monitor alerts` · Wave 3 · Impact rank 44

Group repeated failures into one incident and report when it clears.

**Integration prerequisites**  [BO-16](area-09.md#bo-16)
**Direct dependents**  [BO-36](area-02.md#bo-36)

Group repeated alerts into one incident with one recovery notice. Keep routine retries out of the human inbox.

Collect related symptoms and track the first occurrence, latest occurrence and number of affected runs. Notify the responsible person when the incident opens or materially changes. Record recovery when fresh evidence shows the problem has cleared.

**Earlier evidence**  Aiur emits signals and alerts. Grouping them consistently is proposed.

**Example**  Turn 200 failed requests during one provider outage into a single alert.

**Skill guidance**  Group repeated signals and identify the affected service and time window.

C9 Events & Experiments · Signal & alerts MPG-408 #7647 #7598 · Registry [signal](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/signal.json), [executor-attention](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/executor-attention.json)

[Source](https://github.com/aiur-team/aiur/blob/9ebb7c9c08d872c27281db10d98caa0212d76210/docs/research/2026-12-15-component-library-review.md) · [aiur-monitor](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/skills.md#executor-skills) · [first machine evidence](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/meta-improve-synthesis.md#L267-L284)

**Judgment and code** · 4/5 · Code-led

- **Agent**  Suggest links between unfamiliar symptoms and summarize their impact without changing which incidents are open.
- **Code**  Group repeat events by project and failure identity, count affected runs and clear an incident only on fresh matching evidence.
- **Proposed change**  Keep inferred similarities advisory. Stable keys and explicit recovery evidence should control notifications and resolution.
- **Native alternative**  Delegate grouping to the alert provider when a replay produces one incident and one recovery, including across disconnected listeners.
- **MCP**  Read current incident groups and their latest verified status. Acknowledging an incident has a separate effect.
- **Risk**  Replay can repeat a side effect or wake the wrong agent.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/alert_ledger.ex#L293-L304)**  AlertLedger retains the latest active entry by attention key and removes it on a matching resolution.

**Review checks**

- Check the same projects, machine identities, observations and owners. Include a peer outage and replay.
- Replay identical failures across two repositories, then recover just one. Keep two incident histories and issue only one recovery notice.
- Link repeated failures to one finding and distinguish a cleared symptom from verified remediation. Recurrence after deployment reopens the history.

[Back to build order](README.md#build-order)
