# Agents & workspaces

[Review instructions](README.md) · [Common checks](DESIGN.md#common-checks) · [Registry map](REGISTRY.md)

These are draft boundaries. Evidence describes the cited revision. The checks are proposals for future verification.

- [BO-01 · Agent Runner](area-04.md#bo-01)
- [BO-20 · Capability Routing](area-04.md#bo-20)
- [BO-13 · Agent Sandbox](area-04.md#bo-13)
- [BO-26 · Workspace Manager](area-04.md#bo-26)
- [BO-27 · Workspace Prewarming](area-04.md#bo-27)
- [BO-64 · Host Actions](area-04.md#bo-64)
- [BO-65 · Session Launcher](area-04.md#bo-65)

## BO-01

**Agent Runner** · `group-runner` · `/aiur-agent-run run` · Wave 1 · Impact rank 1

Give an agent a prompt and workspace. Get events, a final answer and an exit record.

**Integration prerequisites**  —
**Direct dependents**  [BO-50](area-02.md#bo-50), [BO-09](area-03.md#bo-09), [BO-19](area-05.md#bo-19), [BO-37](area-09.md#bo-37), [BO-31](area-09.md#bo-31)

Use one agent to start another in an isolated workspace. Recover the result after a disconnect. Try it on the next V1 ticket while OGM continues independently.

**Why group these capabilities**  Provider adapters translate the same start, cancel and result contract. Keep one owner for run identity and terminal status so providers agree on what finished. The runner can confirm which instructions reached a particular session. The role resolver also works with a supplied profile and no ticket.

Choose a backend directly. Load only its adapter. Accept an existing path and explicit limits without tickets, workflow configuration, a gateway or a daemon. Sandboxing remains reusable by other processes. Each provider can expose a listener adapter independently. The runner can omit listening entirely. Message Delivery owns the shared mode rules. Agent Roles can resolve a project profile without running a model. At launch, the runner enforces its required instructions and tool availability. Skill Manager supplies versioned files. PR Evidence Check verifies required outcomes.

**Example**  Ask one model to have another reproduce a failed test. Read the saved answer even if the caller disconnects.

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to turn the goal into a bounded prompt and delegate it to the requested backend.
- **Code**  Launch once, enforce the requested limits, persist events and record process exit separately from verified task completion. Optional listener adapters translate capabilities, calls and receipts for each provider. When a role applies, check required tools and deliver the mandatory instructions for the active step before starting work. Record content hashes and the session that received them.
- **Proposed change**  Leave ticket leases to the caller. Enforce selected resource and spending limits even when there is no ticket.
- **Native alternative**  Use native delegation when it returns equivalent terminal evidence and honors the requested limits. Keep the cross-model adapter for uncovered pairs.
- **MCP**  Starting or cancelling work consumes resources. Give an authorized operator specific actions, limits and a run receipt. Read progress through Run Snapshots.
- **Risk**  A partial launch or retry can leave an orphan process.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/agent_runner.ex#L22-L41)**  The reviewed runner accepts an Issue and checks the ticket lease before entering its execution path.

**Review checks**

- On a clean machine with one provider, compare direct delegation through verified output. Check reconnect, cancellation and failure. No second provider, ticket or resident process may be required. For a Rust implementation, exercise the same request through Cargo and a typed Node package. Compare terminal records and errors with just one backend available. Verify that a listener can attach to an existing session without starting a run.
- Disconnect after a worker exits successfully without delivering its promised file. Recover the exit record and leave delivery unverified.
- First cut. Launch one supervised child with an explicit workspace, model, minimum effort, limits and isolation. Save a terminal marker, events and final output under one run ID. Kill the parent, recover by ID and compare with direct execution. Exclude ticket rules and the daemon.
- Save direct-agent and runner timings from the first representative task. Keep attempt, request, terminal marker and verified outcome distinct. Try the meta-improve instructions without a daemon.
- Install the native package alone. In clean Node projects run the same example through npm, pnpm and Yarn with no native compiler. Compare results, errors and events. Withhold one optional provider and then one required service. Verify exactly which operation becomes unavailable and why.
- Agent Roles. Run Agent Roles with a direct request and with a role inherited from an epic. On Claude and Codex, local and remote, verify actual instruction delivery before work. Exercise overlapping roles, one missing tool, a stale warm workspace, a one-byte overflow, a new role on resume and a changed skill under the same name. A role-free run must have no extra prerequisites. Compare setup time with direct delegation.
- Expose listener support as an optional provider interface. Register a read-only test provider without changing policy, CLI or UI. Report unknown session support explicitly.
- Accept an explicit sandbox and caps. Refuse unsupported isolation. Prove enforcement with Agent Sandbox before any unattended rollout.

[Agent Roles research and acceptance criteria](AGENT-ROLES.md)

### Agent Runner · `agent-runner`

Let one model run another with a prompt, a workspace and explicit limits.

Choose a supported provider, model, effort level, sandbox and resource limits. Start the run directly from a script with no ticket or daemon. Save events, the final message and an exit record so the caller can reconnect or inspect an interrupted attempt.

**Earlier evidence**  The current runner expects a ticket. The session package alone cannot run this example.

**Example**  Have one agent ask another model to reproduce a failing test in a clean checkout.

**Check**  Start with the same failing test. Compare direct delegation with one bounded run. Require a reproducible failure, final answer and terminal evidence. Charge both paths for setup and cleanup.

**Skill guidance**  Run one model with supplied limits and report its durable outcome without requiring a ticket.

C5 Run Supervisor · Run supervisor · Registry [agent-runner](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/agent-runner.json)

[Source](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/aiur-research-brief-v2.md) · [first machine evidence](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/nuc-findings/codex-driver-runs.md#L6-L40)

### Provider Adapters · `provider-adapters`

Translate the requested session or listener operation into the provider’s native call. Check the [provider comparison](implementation/launch/PROVIDERS.md) for the specific route. Keep [aiur-claude](implementation/launch/AIUR-CLAUDE.md) independently usable by any app-server client. BO-01 binds its session to one attempt. Khala can reach an existing agent without BO-01.

Expose listener support as an optional part of each provider adapter. Report actual session capabilities. Translate a delivery request into a native hook, turn, wake or pull operation and return normalized evidence. Keep provider-specific hooks, versions, event parsing and error handling inside the adapter. Message Delivery owns listening policy and selects the effective mode. A listener for an existing session can work without launching a worker.

**Earlier evidence**  Khala has a common HarnessAdapter interface and provider implementations. Aiur derives support from registered callbacks. Reusing a common listener interface independently of either product remains a design goal.

**Example**  One session can read messages on demand. Another can receive a verified wake signal. Both report the same result fields.

**Check**  Run the same listener contract against Claude, Codex and a read-only test double. Add the test double through registration alone. No model-name branch in shared policy. Verify that launching still works with the listener omitted.

**Skill guidance**  Inspect support on the actual session. Translate the same delivery fixture for each provider and preserve unknown outcomes.

C5 Run Supervisor · Harness adapters / runtime provider listener wrapper adapter hook wake model support · Registry [harness-adapters](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/harness-adapters.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/configuration.md) · [Khala adapter](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/packages/agent/src/harness/adapter.ts#L14-L42) · [Aiur provider capabilities](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur/harness/capabilities.ex#L36-L62) · [Requested and effective modes](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur/listener/effective.ex#L1-L39)

### Agent Roles · `agent-roles`

Give a worker the required instructions and tools for its role before it starts. Keep optional help available on demand.

Resolve a role from a direct request, ticket labels, lane, feature, epic and active workflow step. The project supplies the role definitions. Preview the combined requirements without launching anything. Keep every explicit role, deduplicate shared instructions and show why each item applies. Deliver the complete required subset into the active session. Check required tools on the target machine. Put suggestions in a separate list. If required content cannot fit, show the exact gap before dispatch and offer a smaller approved step or compatible provider. Never silently drop a role. Choose the framework alone or start with editable engineering profiles. The short instructions are the proposed defaults. Only the project can make a particular external skill mandatory.

**Earlier evidence**  OGM defines 16 roles with 34 distinct mandatory skills. Its router can skip an explicit role to fit a byte budget. Aiur already maps labels, features and epics, but the launch check skips remote workspaces and overflow can become an on-demand list. Resume tracking records mapped names. Those records alone cannot prove delivery or use.

**Example**  An approved screen needs design and UI. The two OGM roles share five skills. Load seven distinct instructions once, including gm-design-implement and gm-input. Where the project requires a parity check, verify the result against the approved design and the current build. A prose assurance is insufficient.

**Check**  Run Agent Roles with a direct request and with a role inherited from an epic. On Claude and Codex, local and remote, verify actual instruction delivery before work. Exercise overlapping roles, one missing tool, a stale warm workspace, a one-byte overflow, a new role on resume and a changed skill under the same name. A role-free run must have no extra prerequisites. Compare setup time with direct delegation.

**Skill guidance**  Preview the effective role, required skills, required tools and suggestions. Verify the exact content delivered on start and resume. Require a tool result or validated output only for actions the project marks mandatory.

C5 Run Supervisor · Role profiles, mandatory skill loading, tool requirements, epic inheritance, Product planning, Architecture, Product and UI design, Frontend implementation, Backend and data, QA and verification, Code review and simplification, Diagnosis and reliability, Release and documentation · Registry [agent-runner](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/agent-runner.json), [skills](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/skills.json)

[OGM roles and skills](https://github.com/its-everdred/open-game-maker/blob/80bc211e56cde7135f37841b0d3b1a535f275ddc/skills/gm-core/references/roles.md#L3-L55) · [Role selection](https://github.com/its-everdred/open-game-maker/blob/80bc211e56cde7135f37841b0d3b1a535f275ddc/services/builder/src/intake/feature-role-routing.ts#L47-L69) · [Design tools](https://github.com/its-everdred/open-game-maker/blob/80bc211e56cde7135f37841b0d3b1a535f275ddc/skills/gm-design-implement/SKILL.md#L26-L35) · [Aiur mappings](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur/agent_skills/preload.ex#L224-L280) · [Launch checks](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur/agent_runner/skill_gate.ex#L25-L72) · [Resume tracking](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur/agent_skills/delivered.ex#L11-L41) · [Required evidence](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur/agent_runner/required_evidence.ex#L12-L65) · [Research and trial design](https://github.com/aiur-team/aiur/blob/research/aiur-v1-component-review/docs/research/2026-12-15-aiur-v1-component-review/AGENT-ROLES.md)

[Back to build order](README.md#build-order)

---

## BO-20

**Capability Routing** · `capability-routing` · `/aiur-tools route` · Wave 1 · Impact rank 4

Use the provider’s own tools first and bridge only the missing capability.

**Integration prerequisites**  —
**Direct dependents**  [BO-50](area-02.md#bo-50), [BO-63](area-12.md#bo-63)

Prefer an equivalent native feature. Use a compatible bridge only when the requested model or account cannot do the job directly.

Ask whether this session can reach the intended target with the right permissions, guarantees and return path. Prefer the quickest suitable native operation. If no equivalent exists, choose an authorized open alternative. A timeout after submission needs reconciliation. Never repeat a side effect on a second route just because the first reply is late.

**Earlier evidence**  Providers advertise different operations. Aiur already distinguishes uncertain from failed message delivery. A common, optional routing rule for skills and programmatic callers is proposed.

**Example**  Compatible sessions use native messaging. A recipient on a different provider can use a shared Khala channel when authorized.

**Skill guidance**  Explain the available native route, target and constraints. Choose the smallest equivalent alternative only if necessary.

C5 Run Supervisor · native first graceful degradation fallback cross model interoperability silo · No direct registry match

[Cross-session messaging](https://code.claude.com/docs/en/cross-session-messaging) · [Receipt handling](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/listener.ex#L18-L60) · [Workflow research](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/docs/research/2026-11-29-native-workflow-interoperability.md#L47-L65)

**Judgment and code** · 2/5 · Skill-led

- **Agent**  Use /aiur-tools route to judge whether a native action reaches the intended audience with the required result and evidence.
- **Code**  Check declared capabilities and permissions, preserve the request ID and prohibit switching routes while a prior submission remains unresolved.
- **Proposed change**  Use a small shared eligibility check and existing delivery receipts instead of adding a routing service to every native call.
- **Native alternative**  Reuse native tool discovery when it reports the actual session and permissions. Remove capability guesses when direct checks are available.
- **MCP**  Choose a connected native feature, an existing MCP tool or another available route. Avoid a tool call merely to choose a tool.
- **Risk**  A partial launch or retry can leave an orphan process.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/listener.ex#L55-L60)**  The listener contract distinguished an unknown send outcome from a timeout where the message was never queued.

**Review checks**

- Compare a direct native call with routed delivery to the same eligible peer. Then remove native support and compare against a normal authorized handoff. Include discovery time. Require no double sends or permission changes.
- Delay a native message receipt and verify the skill checks delivery before suggesting any resend through Shared Chat.
- Probe each account and session for native messaging, launch, result reads, cancellation and wake separately. Treat a turn-only route as unavailable for unattended work. Explain the fallback and prevent duplicate sends.

[Back to build order](README.md#build-order)

---

## BO-13

**Agent Sandbox** · `agent-sandbox` · `/aiur-agent-run sandbox` · Wave 1 · Impact rank 27

Run a whole worker under enforceable isolation and resource limits.

**Integration prerequisites**  —
**Direct dependents**  [BO-37](area-09.md#bo-37)

Let any process run with enforceable resource and workspace limits. Reject unsupported isolation and prove the boundary before enabling unattended work.

Apply one launch policy to local, SSH and interactive workers. Select the host’s supported isolation level, limit memory and runtime, allow only the selected provider’s access and keep shared caches read-only with private writes. Refuse to start when required isolation is unavailable. Keep policy independent from the runner, tracker and gateway.

**Earlier evidence**  Aiur has in-app resource controls and a command sandbox. PR #8454 merged the plan for AS-001 through AS-016. Epic #8047 is parked and a standalone whole-worker release is unverified. The plan names Linux bubblewrap and macOS Seatbelt, with an optional VM tier later. Use Rust with TypeScript bindings for the proposed rewrite.

**Example**  Run a memory-intensive build under a cap that leaves room for neighboring workers.

**Skill guidance**  Apply the requested limits to a harmless test command and report which limits were enforced.

C5 Run Supervisor · agent-sandbox-core AS-001 AS-016 8047 jail isolation limits worker sandbox bubblewrap macOS AS-008 · Registry [agent-sandbox](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/agent-sandbox.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/concepts/operating-aiur.md) · [November proposal](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/aiur-worker-sandboxing.md#L111-L130) · [Requirements](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/docs/plans/2026-12-01-agent-sandbox/requirements.md#L23-L56) · [Status of #8047](https://github.com/aiur-team/aiur/issues/8047#issuecomment-7345459839) · [Module boundaries](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/docs/research/2026-11-29-module-boundaries.md#L118-L123)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to request an approved isolation profile, explain required resources and report unsupported combinations.
- **Code**  Enforce isolation and limits for the whole process tree, reject unavailable protections before launch and verify cleanup.
- **Proposed change**  Keep the launcher reusable outside Aiur and prevent any agent from relaxing the approved profile.
- **Native alternative**  Use the provider’s sandbox directly when its actual isolation and enforced limits meet the request. Decline unsupported execution.
- **MCP**  Agent Runner asks the sandbox to enforce the chosen limits. A remote caller cannot relax those limits.
- **Risk**  A partial launch or retry can leave an orphan process.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/agent_resource_guard.ex#L291-L306)**  The reviewed resource guard trims selected load-generating descendants, which alone cannot establish whole-worker isolation.

**Review checks**

- Verify identical isolation, termination, cleanup, warm-start behavior and resource caps on both paths. Include startup cost. A faster run with weaker isolation fails the comparison.
- Request identical isolation on local and remote hosts and verify that any unsupported host refuses before launching a worker.

[Back to build order](README.md#build-order)

---

## BO-26

**Workspace Manager** · `workspace-manager` · `/aiur-agent-run workspace` · Wave 1 · Impact rank 28

Give each worker an isolated checkout at the exact revision it requested.

**Integration prerequisites**  —
**Direct dependents**  [BO-37](area-09.md#bo-37), [BO-27](area-04.md#bo-27)

Give concurrent agents isolated working copies at the intended revision. Let a worker keep using a workspace supplied by its caller.

Choose a repository and revision, then create a private working directory from a prepared snapshot or a fresh checkout. Verify the actual commit and run any setup specific to this worker. When the job finishes, follow the caller’s cleanup policy.

**Earlier evidence**  Workspace creation can copy a local prewarmed checkout or use cold setup. The snapshot lifecycle is a separate responsibility.

**Example**  Run two experiments from the same commit without letting either overwrite the other’s files.

**Skill guidance**  Prepare a checkout, verify the requested revision and demonstrate safe cleanup.

C5 Run Supervisor · Workspace · Registry [workspace](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/workspace.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/workspace/provisioner/bootstrap.ex#L297-L344)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to request a revision, select a cleanup policy and report the resulting workspace path.
- **Code**  Verify the actual commit and isolate worker writes whether the checkout came from a snapshot or a fresh clone.
- **Proposed change**  Keep checkout mechanics here and let Workspace Prewarming build snapshots independently so a cache miss never requires another agent.
- **Native alternative**  Use native worktrees or isolated provider checkouts when each has the requested revision, independent edits and reliable cleanup.
- **MCP**  Checkout creation, cleaning and replacement need a target machine and ownership. Use current worker status for inspection.
- **Risk**  A partial launch or retry can leave an orphan process.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/workspace/provisioner/bootstrap.ex#L297-L325)**  The provisioner records a failed attempt to copy the warm base and falls back to creating the workspace.

**Review checks**

- Verify the requested output and exit evidence under the same isolation and resource limits. Count cleanup and leaked work.
- Corrupt a warm copy, then confirm the fresh checkout uses the requested revision and leaves a neighboring worker untouched.
- Check out the intended revision into a separate worktree for each active writer. Verify that pausing or deleting one workspace cannot interrupt another project.

[Back to build order](README.md#build-order)

---

## BO-27

**Workspace Prewarming** · `workspace-prewarming` · `/aiur-agent-run prewarm` · Wave 2 · Impact rank 34

Build a reusable repository snapshot once so parallel workers can start faster.

**Integration prerequisites**  [BO-26](area-04.md#bo-26)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Build the current main snapshot once. Compare cold and warm starts and reject stale caches before scaling up concurrent clones.

Supply a repository, branch and setup recipe. The tool prepares the selected commit with dependencies and reusable build outputs, then publishes the snapshot only when it is ready. Workspace Manager can copy it into isolated directories while a newer revision builds in the background.

**Earlier evidence**  RepoBase refreshes the base and uses the tracker for its URL. The workspace code copies the tree and removes path-sensitive outputs. Both live under workspace.

**Example**  Start sixteen workers on one revision with a single dependency installation.

**Skill guidance**  Prepare, refresh or inspect a snapshot. Report the commit, toolchain, recipe, copy method and fallback reason. Limit concurrent rebuilds.

C5 Run Supervisor · Workspace · Registry [workspace](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/workspace.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/repo_base.ex#L1-L13) · [16-worker measurement](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/docs/measurements/2026-06-22-prewarm-run-findings.md#L41-L76) · [RepoBase and materialization](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/workspace/materialize.ex#L24-L80)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to supply the repository, revision and setup recipe and inspect snapshot readiness.
- **Code**  Publish a completed snapshot only for its matching revision, dependency inputs, build recipe and toolchain.
- **Proposed change**  Make cache identity explicit so two environments at the same commit cannot silently exchange incompatible outputs.
- **Native alternative**  Skip prewarming on hosts whose own caches match cold and parallel startup goals without stale output or CPU spikes.
- **MCP**  The workspace owner uses prepared snapshots when available. A reading agent does not need a separate installation or refresh tool.
- **Risk**  A partial launch or retry can leave an orphan process.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/repo_base.ex#L160-L175)**  RepoBase runs its build check after preparing the base and emits ready only when the refresh succeeds.

**Review checks**

- Start 16 isolated workers from the same revision. Compare cold and warm time until all can run tests. Include preparing and refreshing the cache. Reject leaked writes or stale builds.
- Start sixteen workers at one revision, change the toolchain for one, and verify only compatible workers share the build.

[Back to build order](README.md#build-order)

---

## BO-64

**Host Actions** · `host-actions` · `/aiur-gateway action` · Wave 4 · Impact rank 65

Ask a machine to carry out a named task and send back the result.

**Integration prerequisites**  [BO-38](area-09.md#bo-38)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Return a receipt for one permitted machine action. A repeated request should recover that receipt rather than repeat the side effect.

A project defines which jobs a machine can perform and what inputs each accepts. A caller picks a job by name, supplies its inputs and gets a result, any files produced and an explanation if the job failed.

**Earlier evidence**  Proposed extension point. Each project supplies its own actions.

**Example**  Ask the second machine to capture a preview of a particular build.

**Skill guidance**  Resolve an allowed operation on the intended host and verify the result.

C5 Run Supervisor · No direct registry match

[Source](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/aiur-research-brief-v2.md)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to select a registered machine action and provide the inputs and expected output.
- **Code**  Validate the action and target, enforce resource limits and return the original receipt when a request is repeated.
- **Proposed change**  Keep project-specific jobs in project code and share only named dispatch, execution limits and receipt handling.
- **Native alternative**  Use approved native machine actions when they enforce the same target, allowed operation and single receipt after a retry.
- **MCP**  Only named actions on an authorized target qualify. No general-purpose machine command belongs in the pilot.
- **Risk**  Disconnected machines can report stale ownership or capacity.

**[Audit finding](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/exhibits/mock-broker.py#L276-L295)**  OGM’s broker scans workspace requests, renames each claimed file and dispatches work through a bounded thread pool.

**Review checks**

- Verify the requested output and exit evidence under the same isolation and resource limits. Count cleanup and leaked work.
- Replay a screenshot request after losing its receipt and verify one job ran and both callers receive the same result.

[Back to build order](README.md#build-order)

---

## BO-65

**Session Launcher** · `session-launcher` · `/aiur-run session` · Wave 1 · Impact rank 66

Start a terminal session for a project and reconnect to it later.

**Integration prerequisites**  —
**Direct dependents**  [BO-77](area-14.md#bo-77)

Start and reattach a project shell without requiring an agent, worker service or the wider factory.

Choose a project and whether to start in the background or with an interactive terminal. Find an existing compatible session before starting another one. Return its identity and attachment options so a caller can disconnect while work continues.

**Earlier evidence**  The launcher currently starts Aiur and manages its terminal session.

**Example**  Close a terminal for lunch and rejoin the same running session afterward.

**Skill guidance**  Start or reattach to the intended session. Report its actual state.

C11 Surfaces · Control CLI, launcher, init · Registry [launcher](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/launcher.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/cli-development.md) · [aiur-run](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/.claude/skills/aiur-run/SKILL.md)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to list matching project sessions and explain how to attach or start an independent terminal.
- **Code**  Match project, workspace and launch mode, serialize concurrent starts and preserve the session identity after detaching.
- **Proposed change**  Keep terminal lifetime separate from agent health so opening a shell never waits for a factory daemon.
- **Native alternative**  Prefer native session creation and reattachment when reconnecting finds the same process in the intended workspace.
- **MCP**  Creating a session or reattaching to one changes access to a workspace. Preserve the local host boundary.
- **Risk**  A partial launch or retry can leave an orphan process.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packaging/npm/aiur-cli/libexec/engine/session.sh#L72-L117)**  The launcher checks tmux session survival separately from the optional control process readiness probe.

**Review checks**

- Verify the requested output and exit evidence under the same isolation and resource limits. Count cleanup and leaked work.
- Start the same project twice concurrently without a daemon, detach both clients and verify one reusable terminal remains.

[Back to build order](README.md#build-order)
