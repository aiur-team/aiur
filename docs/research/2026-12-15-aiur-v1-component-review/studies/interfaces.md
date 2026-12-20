[Study index](README.md) · [BO-04](round-1-surface.md#bo-04) · [BO-21](round-1-surface.md#bo-21) · 15 December 2026

# Interfaces, distribution and configuration

**Draft contracts.** The tests below describe the proposed V1 interface. Current packaging, client support and rollout remain unverified. A consumer should be able to answer three questions. What is installed? What can this operation actually do here? What happened to my last request?

## One tool, several or the whole factory

Every host can compose any selection. Each component owns its operations, settings, results and optional views. Keep the same facts and permissions when changing interfaces. Offer a clear handoff when a device cannot complete the action.

Give each callable operation a stable, namespaced ID and publish the smallest useful description of its inputs, results, actions and errors. Reuse the component’s types, examples and package metadata. Declare only the additional permissions, external needs and optional views that a host must know.

A host reads declarations for the selected project and target. It supplies navigation, input, formatting and help. Load the selected operation on demand. A generic form or text result is enough for basic use. Feature owners may supply richer commands, terminal panels, widgets and shortcuts.

Try these three scenarios with the same graph and revision.

### Open a saved build order

- **CLI** · Read a graph file and return the blocked tickets as JSON. Load only the graph reader.
- **TUI** · Browse upstream and downstream tickets with the keyboard. Restore the selected ticket on reopen.
- **Dashboard** · Render the same graph in a page or panel. Keep it available offline.
- **Check** · No network, ticket service, worker, planner or daemon. Compare the same graph revision in all three clients.

### Add one decision

- **CLI** · Read one pending Request beside the saved graph. Confirm the target and revision.
- **TUI** · Submit a Command, then disconnect before receiving its receipt. Keep delivery unconfirmed.
- **Dashboard** · Look up the original Request by ID. Show its receipt or an unresolved state.
- **Check** · Exactly one Command. Remove Request and reopen the graph without changing the selected ticket.

### Connect the full factory

- **CLI** · Discover the full enabled set. Running the original graph command must still work offline with unchanged output.
- **TUI** · Add worker and session panels when available. Keep the graph responsive if a gateway disconnects.
- **Dashboard** · Mount panels on demand. Disable an incompatible view and retain the other operations and layout.
- **Check** · Measure startup and completion against the one-tool case. Verify a new external operation appears without changing the host.

### Who owns each part?

Shared Contracts defines the format and test examples. Hosts can read local declarations directly. The Skill Directory indexes them for discovery. Configuration combines settings. Capability Routing selects an available path. None of these requires a central registry process.

Resolve each operation against the chosen project, gateway, account and permissions. Distinguish discovery from activation. Show which target will receive a change. Keep its original request ID and revision through a handoff or reconnect. Check its receipt before any retry.

59 of 78 entries share 18 skill routes. For example, /aiur-usage can lead to Provider Selection, Usage Ledger, Quota Monitor or Spend Limits. Keep the skill for discovery. A script calls one stable operation. Reject ambiguous shortcuts.

### How each interface adapts

- **Agent of my choice** · Use the fastest available native tools. If the client cannot render an interactive view, provide the same result and next actions in text.
- **Claude Artifact** · Use the artifact’s approved tools when available. Keep the source revision visible when using a saved result.
- **Codex Site** · Check the visitor’s connected tools. A static Site can present a captured result with its date.
- **Claude chat** · Use the available native skill. Present the same choices in the conversation, with any receipt attached.
- **Codex chat** · Use the available native skill. Summarize the evidence and offer the same permitted actions in text.
- **Aiur dashboard** · Mount the selected components’ own views in dashboard slots. Show a failed view locally and keep the rest usable.
- **Embedded app** · Use the host’s theme and authorized data source. Preserve component behavior, keyboard access and status labels.
- **CLI** · Discover names and help from the selected declarations. Keep output for scripts stable, with structured results on stdout, diagnostics on stderr and predictable exit codes.
- **TUI** · Build a keyboard-driven menu, detail views and contextual actions for the selected tools. Provide a readable text view when no custom panel is available.
- **TypeScript SDK** · Import only the selected operations. Preserve typed input, result and error contracts without an SDK-wide runtime.
- **Web API** · Expose only the chosen operations to the authorized caller. Preserve request identity and return the owner’s result or a clear availability reason.
- **MCP** · Check for an already connected, authorized tool first. A remote client can use Streamable HTTP without installing the Aiur CLI. Local stdio requires a process on the client host. If this session cannot register a connection, report the gap. Never switch accounts or widen access to get around it.
- **Phone** · Offer a summary and actions for the selected project. Keep the original target, revision and receipt through a reconnect.
- **Watch** · Use glances and short choices. Hand off longer reviews with their project, revision and pending state intact.
- **Stream Deck** · Bind a supported status or action to a key. Show an unavailable target and require a suitable review surface for actions that need context.
- **Voice** · Read the target and summarized choice back before submitting. Hand off tasks that require visual evidence. Do not replay an uncertain action.

### What to test

Check a host with one component, a mixed selection and the full enabled set. Disable or break one integration. Keep unrelated operations available, preserve existing names and reject ambiguous or incompatible calls. Compare startup and time to verified completion with direct use.

A component can release without updating a host that already understands its declaration. Verify the smallest supported install in isolation. Verify compatible combinations separately from the component’s required runtime dependencies.

### Cases for a clean consumer

| Case | Request | Evidence |
| --- | --- | --- |
| Build order | Show the dependencies in my saved build order. Make it clear which tasks are blocked and why. Leave the plan unchanged. | The same plan revision, dependency edges and blocked reasons appear without a planner or ticket connection. |
| Usage & limits | Show what my agents used and when each account’s limits reset. Keep missing readings visible and tell me when each reading was taken. | Switch between two providers. Match each account, window, observation time and unknown value. A missing reading stays unknown. |
| PR review | Show the evidence for my PR and the pending Request. Only submit a Command I explicitly confirm. Leave merging out of scope. | Open the Request in both interfaces. A changed PR head invalidates the old choice. One confirmed Command yields one receipt even after a retry. |
| Tree and Request | Show my saved dependency tree beside the pending Request. Keep the tree usable if the panel fails. Confirm my Command and show its receipt. | The tree opens on its own. A disconnected panel explains why answering is unavailable. A confirmed answer is recorded once even after a lost response. |
| No CLI | Use an existing authorized connection to show my five-hour and weekly usage windows and what one selected ticket consumed. No installs, account changes or job starts. Ask which ticket if the target is unclear. | Read the original observation time, reset time and scope. Keep observed quota separate from projected capacity. Compare ticket totals to the authorized ledger once. Never treat unavailable data as zero. |

Test with a new session for each client. Exercise Claude and Codex separately. Record supported operations by release and environment as live, snapshot, agent handoff or unavailable. A dated snapshot is evidence for the state observed at capture only.

Trace existing commands, routes, screens, tools and scripts to their handlers. Map each behavior to one owner, retain presentation locally and justify exclusions. Prove reusable operations directly and through each promised interface on the same example.

An MCP binding is an optional export. Use the owning operation directly or serve it alongside other selected exports. Keep local worker capabilities separate from remote clients.

## Which choices need a setting?

The agent recommends a policy. Configuration resolves and explains it. The owning component enforces it and reports what it applied.

Add a setting when two valid workflows need different, repeatable behavior. Give it one owner, a default, a scope and a test. Use a one-run option for an exception. A missing capability or broken guarantee needs an implementation fix.

[Reference tables](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/website/docs-app/reference/configuration.md#L5-L13) · [Existing precedence](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/config/provenance.ex#L3-L10)

### Proposed precedence

Every component ships its own versioned settings declaration, defaults, documentation and validator. A component with no settings declares none. Run one tool with direct options and no shared loader, daemon or unrelated packages.

The optional Configuration component discovers selected declarations, resolves precedence, calls each owner’s validator and returns a bundle with the source of each value. Preserve uninstalled sections without activating them. Reject duplicate keys in the same namespace and report invalid active values at their source.

Proposed order for ordinary settings, lowest to highest, is component defaults → shared profile → project → run. Machine-specific values apply only to declared machine settings. A temporary override cannot relax enforced permissions or spending caps. Bundle references to secrets and redact their values.

In the proposed example, Provider Selection defaults to a 48-hour Smart promotion window. A project can set 24 hours and one run can request 12. Inspecting that run shows 12 and its source. The next run returns to 24. Installing Quota Monitor never resets those choices.

- **Agent judgment** · Suggest a profile, interpret a slowdown, choose one experiment and explain the tradeoff. Keep prompt wording in a skill.
- **Team policy** · Save stable choices like a review threshold or a retention window with the component that uses them. Let a temporary override expire.
- **Enforced rules** · Code validates input, computes precedence, protects scope, budgets and minimum effort, and records what happened. A prompt cannot waive a hard limit.
- **Runtime facts** · Read quota, available capacity, job status and receipts from their owners. Keep observations out of configuration.

### What operators had to work around

The review counted 443 distinct documented names in the first column of 41 generated configuration tables, including section names and templated paths. The count describes reference size. It includes names an operator may never set. The incidents below describe historical deployments. Later fixes are identified separately.

#### Missing policy · workspace cleanup

OGM lost about 49 ignored files after a workspace was removed, costing about two hours of renders. Operators described hooks for shared paths and a copy-and-purge routine. The merged retention change later provided bounded trash, warnings and persistent paths.

Keep the recovery policy with Workspace Manager. A user can choose a retention budget. The tool owns safe cleanup and warnings.

[#7481 · Lost outputs](https://github.com/aiur-team/aiur/issues/7481) · [#8346 · Retention](https://github.com/aiur-team/aiur/pull/8346) · [Workspace settings](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/config/schema/workspace.ex#L32-L57)

#### Missing access setting · assets

The NUC notes describe workers building substitutes because a sandbox could not reach shared assets. The reviewed revision now supports declared paths for the OpenAI-compatible command runner.

Check the installed backend and its actual access before work starts. Report unavailable assets. A worker cannot choose to expand its own access.

[NUC report](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/nuc-findings/operational-lessons.md#L79) · [Backend settings](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/config/schema/command_sandbox.ex#L9-L15) · [Command runner](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/open_ai_compat/command_runner.ex#L121-L142)

#### Repeated workaround · CPU priority

The NUC brief counted eight copies of a priority workaround. The reviewed code declares agent.nice and agent.build_nice. This does not establish that the older deployment had them.

Discover and verify the live setting before writing a script. Process priority and an enforced resource ceiling are different controls.

[NUC scripts](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/aiur-research-brief-v2.md#L203-L207) · [#8713 · Dispatch stall](https://github.com/aiur-team/aiur/issues/8713) · [Priority settings](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/config/schema/agent.ex#L62-L66)

#### Existing setting · timeout

The operator survey counted 74 scripts setting an existing RPC timeout and 45 using a retry wrapper. The counts can overlap.

Measure call latency and fix slow or unreliable operations. More timeout flags would leave the underlying wait in place.

[NUC brief](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/aiur-research-brief-v2.md#L206)

#### Propagation failure · resumed threads

Three Codex workers resumed with old model and effort values after a change. A merged fix passed the selected routing into continued work.

Save the requested change once, then verify actual application on each target. Treat an unconfirmed worker as pending.

[#7947 · Resumed workers](https://github.com/aiur-team/aiur/issues/7947) · [#8379 · Routing fix](https://github.com/aiur-team/aiur/pull/8379)

#### Missing operation · cross-repository work

An Executor hand-shipped a 61-file Khala patch and manually completed two reviews because the checkout, branch and review paths assumed one repository.

Carry the chosen target through the entire operation. A target_repo setting alone cannot fix branching, handoff and event matching.

[#6645 · Cross-repository handoff](https://github.com/aiur-team/aiur/issues/6645)

#### Team policy · draining work

The NUC brief describes an operator holding about 20 build queues by hand and using a drain script. The desired rule depended on main health, open PRs and conflicts.

Let the team choose thresholds in a small workflow recipe. Reuse existing observations, queue holds and ordered release. Avoid embedding OGM’s numbers as global defaults.

[Operator report](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/aiur-research-brief-v2.md#L222-L224)

#### Misleading name · time limits

One turn setting named “cap” sends a reminder. The worker schema separately defines real timeouts. The existing CLI can already explain a setting’s source.

Show advisory guidance separately from enforced limits. Reuse config explain and extend it with the observed effect and responsible operation.

[Turn reminder](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/config/schema.ex#L102-L105) · [Worker timeouts](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/config/schema/agent.ex#L212-L224) · [Config explain](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/website/docs-app/reference/cli-operations.md#L76-L78)

#### Documentation drift · capacity

The reference says dispatch does not yet read the reserve policy. The reviewed capacity gate reads the effective policy and passes it into a reservation claim. This is evidence for that path only.

Generate examples from behavior tests. Report which operation and revision enforced the setting instead of inferring coverage from the docs.

[Reference](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/website/docs-app/reference/configuration.md#L174-L177) · [Effective policy](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/coding_agent/capacity_gate.ex#L263-L280) · [Claim path](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/coding_agent/capacity_gate.ex#L114-L126)

### Before adding a setting

Inspect the installed version and ask for the effective value. Check its scope, precedence and live owner. Verify that the operation can do the job. If it can, preview the smallest change. If it cannot, distinguish a missing operation from a defect before adding any control.

Preview the effective change with its source and affected targets. Label a change immediate, next turn, next run or restart required. Show requested, resolved and applied revisions separately. Preserve the last valid state on a bad reload and surface the error. Never mark an offline worker updated.

The reviewed loader chooses a project file in preference to the user file. Combining those files can activate previously ignored settings. Compare the old and proposed effective values before migration, explain newly active values and offer a rollback.

Save a project preference and a one-run override. Resume a worker on another machine, disconnect it mid-update and then reconnect. Verify its applied settings, caps, effort floor and the expiry of the temporary override.

## Native packages and first-class Node access

Publish each reusable library in its own ecosystem. A Rust library gets a Cargo crate. A TypeScript library gets an npm package with types. Keep retained implementations available through their native packaging where applicable. An application, UI or skill can keep its natural distribution format.

Give programmatic components a first-class Node interface. For a Rust tool, publish a typed npm entry point to the same implementation. Use prebuilt artifacts on supported targets. Test npm, pnpm and Yarn in clean projects without Cargo, a compiler or the rest of Aiur. Report unsupported targets before starting work.

Prefer the simplest useful boundary. A command can accept structured input and emit JSON, a native library can expose bindings, and a hosted operation can offer a typed client. Do not start a server for a local call. Add another binding when a real consumer needs one.

[CLI registry](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/components/control-cli.json) · [TUI registry](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/components/tui.json) · [CLI platform packages](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packaging/npm/aiur-cli/package.json) · [Renderer package](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/aiur-build-order/package.json) · [Nightly targets](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/.github/nightly-release.json)

### Where dependencies belong

The native package manifest owns install dependencies, optional features and version ranges. Leave resolution to that ecosystem. Consumers pin working combinations with their usual lockfiles. A build-order edge, a test partner or an available skill is never evidence of an install dependency.

Only add facts the native package cannot express. Identify which operation needs a tool, service or host feature, when it is needed, and what still works without it. Omit this metadata entirely when the package and its example are sufficient.

Generate a short support summary from the packages and clean-consumer checks. Show the install route, required dependencies, optional features, external prerequisites and tested versions or platforms. Link to the owning source. Mark missing evidence unknown. Keep generated data read-only.

#### Example · Agent Runner support summary

- **Installed by the package manager** · Read the actual package and lockfile for its required libraries, supported versions and optional features.
- **Needed for this operation** · A saved run needs a readable record. Starting a run needs one reachable backend. Name the selected backend and any missing requirement.
- **Optional integrations** · A ticket, gateway, dashboard or second model provider can extend the workflow. A missing integration does not prevent reading the result.
- **Verified support** · Report the tested artifact, platform, client, example and date. Until a clean install passes, mark the combination unverified.

#### How nightlies and clean installs work

Track changes per release unit, including skills and bindings. If a Rust core changes, rebuild any npm artifact that embeds it. Retest affected integrations. Republish a consumer only if its own deliverable or declared requirements changed. Keep stable promotion configurable per target.

Install the native package alone. In clean Node projects run the same example through npm, pnpm and Yarn with no native compiler. Compare results, errors and events. Withhold one optional provider and then one required service. Verify exactly which operation becomes unavailable and why.

#### What the current registry tells us

In the reviewed revision the control CLI lists 22 required and 27 optional entries. It puts executor-attention in both lists. The TUI lists seven required entries. These architecture records still need clean-install checks.

The npm CLI package already selects platform artifacts through optional dependencies. The Build Order renderer marks its theme as an optional peer. Reuse package metadata and verify real behavior from an empty consumer.

## Decisions before the component designs

These are recommendations for review. The highest-leverage choices are how much each interface must do, what gets activated and which environments a release supports.

### When should we retire custom automation?

Require the native route to pass the same behavior tests, then prefer it when it is at least as fast.

Run the comparison again when model capabilities change. Remove only the path that lost its purpose. Keep working fallbacks for other accounts, providers and environments.

### Which preferences can an agent change?

Let agents propose a change or use permitted temporary overrides. Require explicit policy for permanent edits.

Separate prompts, team preferences, enforced limits and observed state. Preview the actual change and the effective scope. A run cannot relax an enforced limit.

### What counts as support on a small screen?

Guarantee the same result and authority. Offer a safe handoff when a host cannot show essential evidence.

A watch can acknowledge an alert. A review that depends on reading a diff opens on the phone with the same project and revision. A handoff is still pending.

### What does a fresh checkout turn on?

Start with the tools a project selects. Offer the full factory as an explicit preset.

Reading a repository can show available tools. Running repository code, waking agents, spending money or enabling remote writes needs a trusted project choice. Keep manual use available.

### How open should extensions be?

Prove an external component can plug in before committing to a plugin marketplace.

Use Shared Chat from its own repository as the publisher and OGM as the independently themed consumer. Test both through public interfaces, with no shared source imports or private exceptions. OGM changes still require sign-off.

### Which target owns a change?

Bind writes to a project, authority, actor, operation, request ID and revision. Never silently switch the target.

If a gateway disappears after submission, reconcile with the original authority. A new path is safe only when it can verify the same outcome. Existing permissions and human approvals still apply.

### Which environments must ship together?

Treat the native implementation and Node entry point as one tested capability. Report each distribution separately.

Choose the launch OS, CPU and runtime matrix before promising support. For a Rust tool, test a crate and a typed npm package on the same fixtures. A pure TypeScript tool needs only its npm distribution.

### What can update automatically?

Publish nightlies independently. Keep adoption opt-in and pin a tested set for the factory.

Decide who can promote major, minor and patch releases and how long older interface versions remain supported. A failed binding must leave the most recent working combination available.

### What earns a V1 release?

Ship useful standalone tools first. Require a verified request-to-merge path for the factory milestone.

Measure elapsed time, stalls, duplicate work and result quality against direct agent work. Agree on the benchmark tasks and acceptable measurement noise before development. Keep the full-library review separate.

### Decisions that can wait

The plugin marketplace, a hosted database vendor, specialized bindings beyond demonstrated needs and bespoke views for every component can wait for a real consumer. Decide the ownership rules and test cases now.
