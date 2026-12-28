# Commands contributed by components

**V1 design review, 22 December 2026.** Agents should be able to inspect active work, coordinate a handoff and recover the result without loading a long list of guides. A CLI binding translates arguments into a call to an existing owner. Each component still works through its direct API without the shell. These are design candidates. No agent, service or ticket was activated.

For the current implementation, [try the installed CLI](https://github.com/aiur-team/aiur/blob/v1/components/cli/examples/OPERATIONS.md). Its help lists the operations selected by the host. The examples below describe the wider plan.

## From declaration to call

1. The trusted installer supplies the selected components and their operation contracts. Each owner opts in a qualified operation, major version, command words, typed fields, input sources, required capabilities, scope, grant, effect, result, redaction and failure shapes. The handler reference is an opaque key in the trusted installation. Text from a project, ticket, message or tool cannot supply an executable, module path or permission.
2. Compose only selected descriptors. Reject duplicate paths or owner operation majors, ambiguous shortcuts and shadowed global flags. Keep the last valid installation. A broken optional package cannot break unrelated help. Listing or looking up a command reads metadata offline with zero handler imports, input reads, network calls or model tokens.
3. Expose local help by namespace and operation. `aiur --help --json` lists available paths, purpose, effect and owner. `aiur message send --help --json` describes inputs, result, permissions and examples. Explain a missing binding or unsupported route and the permitted alternatives. Keep registry-only information separate from commands available in this installation.
4. Check arguments against the declared codecs before reading an input stream. Resolve the selected version again, bind the current project, origin, actor, attempt and grant, and import only its trusted adapter. Pass typed input and context directly to the component function. A native SDK caller and the CLI use the same operation, validation, receipts and restrictions. The owner enforces authorization and version checks at the point of effect.
5. Return readable output or one typed JSON result on stdout. Keep diagnostics on stderr. Exit 0 on success, 1 on a runtime or owner failure and 2 on invalid invocation. Bound reads by cursor and limit. A live stream would require explicit framing. A missing acknowledgement leads to a lookup under the original key. A denied action ends there.

The [manifest projection](cli-manifest.mts) joins the planned surfaces in [component declarations](interfaces.json) and [compositions](groups.json) for the docs. The operation ID binds to the owner even when the words differ, as with `event.publish` and `aiur event emit`. Help copy, flags and command words have one source. The projection imports no handlers. It excludes research candidates by default. A reviewer can include them with the explicit proposals option. A runtime would require published descriptors, a compatible installer and integration evidence for each operation. **Never use this research inventory as authorization or as an executable plugin registry.**

For a [repeated operation](HANDOFFS.md#before-writing-a-helper), link the owner's example and supply new arguments. Where an approved project entry already works, keep it. A missing binding is a discoverable gap. A one-line [wait example](HANDOFFS.md#a-wait-that-outlives-its-caller) adds no shell interpreter or command to this inventory.

## Handoff test

A worker depends on a change in a peer's branch. Each line illustrates a distinct job. Values below are example handles from the current session. Bodies and private content travel through a validated input stream. The event input contains a digest and scoped reference. Real commands must bind to the authenticated caller and impose the project’s access, data and cost limits.

| Need | Candidate invocation | Authority and outcome |
| --- | --- | --- |
| Find peers and open work | `aiur fleet show --view agents --state active` or `--view work` | [Fleet](../components/BO-39.md) returns authorized handles, status, progress age, blockers and gaps. Include work without a current worker. Show stale or unavailable capacity explicitly. |
| Inspect capacity | `aiur fleet show --view hosts` | Filter by project or host. [Gateway](../components/BO-38.md) identifies the machine. Host Capacity retains final admission. A read reserves nothing. |
| Report progress | `aiur agent progress --percent 60 --step testing --key p7` | [Runner](../components/BO-01.md) accepts the current attempt's report. Allow 0–100 or unknown. Reject a replaced worker. Replayed input produces one observation. Reporting 100% cannot close a ticket. |
| Ask a peer | `aiur message send --to worker-b --key m7 --stdin` | [Listeners](../components/BO-50.md) asks the approved route to deliver a message. The recipient is an opaque handle. Support a reply reference. Preserve the original message ID across recovery. |
| Confirm delivery | `aiur message show --key m7` | Distinguish held, queued, delivered, consumed and unknown. Delivery alone cannot establish consumption or agreement. |
| Read replies | `aiur message read --after c4 --limit 20` | Read permitted replies from their source even if wakeups are muted. Reading does not acknowledge, approve or resume work. |
| Inspect watches | `aiur subscription list` | [Events](../components/BO-16.md) reports reasons, scope, cursor generation and gaps. Preserve automatic ticket, PR, comment, review, CI and upstream watches. |
| Subscribe to a branch | `aiur subscription add --source repo --topic branch --ref refs/heads/controls --key s7` | Bind an authorized optional reason. Reconcile changes arriving during registration. One shared source ingests provider events. |
| Inspect attention | `aiur listener show --watch w7` | Return requested and effective mode, locks, backlog and revision. |
| Raise attention | `aiur listener set --watch w7 --attention immediate --expected-revision 4 --key l7` | Support event off, queued or immediate. Chat uses channel and mode instead with steer, sync, async or mute. Reject mixed scopes, stale edits and attempts to override locks. Delivery can notify. [Workflow](../components/BO-19.md) alone verifies a wait and permits resumption. |
| Read missing events | `aiur event read --topic branch --after c4 --limit 20` | Check the consumer scope, source and generation. Return facts in order or report a gap, a live-only stream or corruption. Reconcile upstream before continuing. |
| Publish a fact | `aiur event emit --topic build.ready --key e7 --stdin` | Publish only an allowed project topic. The owner supplies the origin. Block spoofed GitHub, merge, approval and system facts. A fact never executes a command by itself. |
| Remove extra attention | `aiur subscription remove --id w7 --expected-revision 5 --key s8` | Remove only the optional reason after verification. Preserve every required watch and pending receipt. Restore earlier attention if the watch remains. |

A single scope may require native messaging, an approved bridge or Khala. [Routing](../launch/CLOUD.md) verifies both directions, history access, review and human control. A refusal cannot trigger a route change. If delivery may already have occurred, reconcile before retrying. Reuse automatic watchers and progress requests. Agents need no polling loops. Keep the configurable [five-minute progress reminder](../launch/PROGRESS.md#local-progress) independent of chat attention.

## Coverage by component

The 47 visible components have distinct responsibilities. The catalog projects 51 planned rows and 11 additional candidates. Only Runner, Events and Listeners need new command paths for this coordination test. Fleet can reuse one read. Other components can already contribute, reuse an existing operation or stay behind a narrower boundary.

| Components | Agent-facing decision |
| --- | --- |
| Aiur, CLI | Reuse one offline help surface. A project can load only selected, trusted bindings. |
| Intake, Research, Executor | Use skills for context, decomposition and judgment. Reuse typed reads and existing tracker operations. Do not introduce a generic command to perform unsupervised work. |
| Tickets, Priorities, Workflows, Scheduler | Keep ticket controls, work claims, saved-graph reads and queue, workflow and placement previews. Distinguish priority edits from graph analysis. Separate permission is needed to save an edit. |
| Runner, Events, Listeners | Add the scoped operations above. Native adapters and delivery policy remain in their components. |
| Chat, Request | Use controlled direct messaging for coordination. Keep shared room membership in Chat. Retain explicit Request creation, list, response and inbox for decisions. A message cannot approve a request. |
| Gateway, Fleet, History | Extend fleet reads. Keep project inspection, gateway capabilities, telemetry import and scoped run and transcript reads. No mutable host control in a fleet query. |
| Sandbox, Workspaces | Keep workspace preparation, cleanup and retention preview. Isolation and warming are enforced by their owners. No direct bypass. |
| Models, Usage, Budget | Keep provider selection, allowances, usage and spend estimates. The owner holds credentials, reserves and settlement. |
| Review, CI, Tests, Merge, Release | Keep PR evidence checks, review explanation, branch health, test assessments, code checks and queue admission. Use provider receipts for CI and authorized release actions. Evaluate a read-only merge receipt lookup when a caller needs one. |
| Analytics, Experiments, Optimize, Updates | Keep recorded observations, trial plans and update checks. Optimization recommends changes. A trial, installation or merge needs its own authorization. |
| Contracts, Setup, Skills, Docs | Reuse schemas, configuration explanation, approved skill installation and public guides. Let `--help` find available operations without a skill search. |
| Voice, Alerts, Devices | Keep input, notification and device adapters scoped to approved sessions. None needs a generic remote broadcast command. |
| Terminal, SDK, MCP, API, Dashboard, UI | Parallel clients of the same owners. Do not add shell commands to drive the internals of other views. |
| GitHub, Artifacts | Prefer authorized native operations and narrow source-backed readers. No shell command takes arbitrary credentials or imports remote code. |
| Donate | Keep the existing local helper distinct from future CLI declarations. A shell command cannot expand donor consent. |

## Proof required before enabling a binding

- A test component contributes a new command without editing the CLI or the docs renderer. Removing the component removes only its contribution. Direct calls still work without the CLI.
- Run the same request through the direct owner and the CLI. Compare sanitized data, failures and exactly one side effect with retries. Test a duplicate key with different input and an expired grant.
- A stale descriptor, unknown parameter, duplicate short name, unexpected input source or reserved flag fails before dispatch. A metadata-only help invocation must work offline with a broken optional handler.
- After a gateway loss, preserve required watches and prevent duplicate wakeups, sends and consumption claims. Test changed permissions, stale settings, a lost reply and an unrelated push.
- Keep V0 references limited to behavior. It already provided [listen and send commands](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packaging/npm/aiur-cli/libexec/aiur-engine.sh#L151-L181). Its routing and event formats cannot establish V1 authority.
