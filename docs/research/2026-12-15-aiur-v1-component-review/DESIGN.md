# How the pieces fit

[Review instructions](README.md) · [Build order](README.md#build-order) · [Shared contracts](contracts.json) · [Fleet and OGM](INTEGRATIONS.md)

## What would justify a component

Start with a direct request to an agent. Keep the machinery when it gets to a verified result faster, or when it matches that speed and adds a useful guarantee. Test the same task, permissions, model, effort and success criteria. Include setup, waiting, failed attempts, recovery and verification. Recheck after native tools improve. Retire a bridge when the native route covers the job.

Make each component discoverable from any supported agent. Require only the dependencies for the selected operation. A skill alone can be enough. Use code where a result must hold across retries, machines or models. Revisit that balance whenever native tools improve.

| Level | Balance | Decision |
|---|---|---|
| 1 | Skill only | Use the skill with existing tools. A new runtime would add little value. |
| 2 | Skill-led | An agent does the work. Code handles a narrow check, lookup or repeatable action. |
| 3 | Shared | A model makes an essential judgment and software independently checks the result or controls side effects. |
| 4 | Code-led | A deterministic operation can finish on its own. An agent can interpret an exception, add context or propose a change. |
| 5 | Code | Ordinary execution needs no model judgment. A skill explains when and how to use it. A provider can still return variable output. |

## A small first path

Sharing a skill or subskill does not require installing the components together. Apply the [removal test](implementation/integration/INTERFACES.md#sharing-guidance) before drawing a dependency. Keep general advice optional. Pin mandatory instructions separately. Name the operation, result or guarantee behind each integration prerequisite.

1. [BO-01 Agent Runner](area-04.md#bo-01) takes a workspace, prompt, backend, model, effort, caps and sandbox. A caller can wait or reconnect to a durable run record. The record distinguishes events, final message, process exit and verification. No ticket, label, daemon or scheduling service is required.
2. [BO-05 Experiments](area-08.md#bo-05) can compare a saved direct attempt with that run immediately. Preserve source evidence and uncertainty. Start the independent install checks in [BO-77 Component Tests](area-14.md#bo-77) here. Its final integration verdict comes last.
3. For tracked work, add [BO-02 GitHub Access](area-13.md#bo-02) to coalesce GitHub reads and expose freshness. [BO-08 Request Intake](area-03.md#bo-08) searches for prior requests and overlapping active work. [BO-03 Work Claims](area-03.md#bo-03) grants the right to act. A stale worker must lose the right to publish.
4. [BO-09 Ticket Handling](area-03.md#bo-09) can use those facts to reconcile a ticket. [BO-10 PR Evidence Check](area-06.md#bo-10) checks the change, [BO-11 Merge Queue](area-06.md#bo-11) records the merge, and [BO-06 Main Branch Health](area-06.md#bo-06) watches the resulting main branch. Try the path against existing data before adding any new gate.

## Shared provider capabilities

[Provider routes](implementation/launch/PROVIDERS.md) separate the execution host, harness, transport, account and model. A provider wrapper can be an installable component and supply shared behavior. Reuse [aiur-claude](implementation/launch/AIUR-CLAUDE.md) as the first example. Move it into its own monorepo package after parity review. Keep its executable stable.

Keep the existing provider-adapters capability in BO-01 for binding a selected worker to an attempt. Let the executable own its wire protocol. Ranking, access checks, billing and delivery consume the relevant facts. A new model reachable through OpenRouter needs no additional component. A Khala connector belongs with Khala.

[Khala and Aiur](implementation/integration/KHALA.md) separates facts, authorized audiences, agent wake and human notifications. Start with the existing listener fixtures and a Channels interface inside Shared Chat. Keep Khala history, accounts, device keys and deployment independent.

## Where state lives

- GitHub stays the visible record of tracked work. A local run owns its own evidence. Keep the existing optional shared store under consideration for short-lived machine coordination. Ask what becomes impossible with GitHub claims and replayable records alone before introducing another database. Use Gas City and Beads as references for recoverable ownership, handoffs and dependencies.
- A machine gateway advertises capacity across project runtimes. Queue order, selection, ownership and work execution are distinct decisions. Local work can continue offline where it has authority. Revalidate shared claims before publishing. Test with two machines and two repositories.
- Repository Events observes changes. Message Bus routes events. Triggers starts eligible work. Shared Chat owns conversations and ships its backend and frontend separately. Message Delivery tracks consumption through provider adapters. Notification Rules checks a person’s subscription and the current Request before sending. The device controls interruptions. Attention Inbox gives one view across sources. An optional Executor can coordinate exceptions and steer work. Normal progress should survive its absence.
- Components own defaults and validation. Configuration composes the installed pieces and explains where each setting came from. Usage Ledger records consumption. Quota Monitor observes windows. Provider Selection may raise effort to use quota likely to expire, while respecting the configured floor and spending limits.

## One operation, several interfaces

Give every component an independently installable [Aiur package wrapper](implementation/requirements.md#component-packages). Compare direct implementation and maintained dependencies under the same product contract. Leave the choice open for each component. Put validation, state changes and errors in the component that owns the operation. CLI, TUI, SDK, MCP, Web API and Dashboard load only the chosen contributions. The host owns composition. Components ship their own optional panels and settings. Use normal package dependencies for installation and a small declaration for discoverable operations. Test a single contribution, several together and removal of one optional dependency.

Use `quota.windows` and `usage.ticket` in [the plan](plan.json) as worked examples. Compare an offline result, a CLI response, an MCP tool and the dashboard on the same fixture. A native provider can replace an adapter when it preserves required authority and receipts.

The existing dashboard design remains the visual reference. BO-48.1 proposes a full view with epic and feature slices, a one-third list and two-thirds visualization, and a phone layout. Open a review Request and record the resulting Command with comparable views and the approved revision. Preserve reusable views and let consumers supply their theme. The single-page homepage, docs and agent discovery guide should draw from verified release records.

## Measurement and improvement

Producers define versioned measures and stable identities. [BO-33 Analytics](area-08.md#bo-33) reduces them once for all callers. [BO-05 Experiments](area-08.md#bo-05) records the baseline, cohort, build, exposure, window and decision. Compare before and after, multiple variants or a canary. [BO-61 Experiment Statistics](area-08.md#bo-61) can assess uncertainty. BO-19.1 packages a repeatable review of failures and wasted time in the Workflow Engine. One finding gets one owner, one follow-up and a later check against the same outcome. Use it during Aiur development.

## Guardrails for a selective rewrite

After scope approval, start in a clean workspace with the approved contracts, fixtures and explicit paths. Keep the old implementation available as read-only evidence. Bring over specific tested assets when reuse wins. Choose [Bash, Rust or TypeScript](studies/shell/selection.md) per operation with independent Aiur packages and Node distribution. Derive decisions from explicit inputs where practical. Separate effects, keep one owner for each durable fact and reconstruct views from that evidence. Keep a release unit per independently useful artifact. Run changed-package nightlies and configure major, minor and patch policy per consumer.

Before parallel assignments, resolve shared ownership and freeze the small contracts needed by the first slice. Compare each proposed change against the registry, existing skills and callers. Check dependency direction, cycles, repeated logic, clean installs, code growth and direct-agent completion time. Track any exception with a reason and removal test. Treat large code reduction as a hypothesis. Measure equivalent behavior and code before claiming savings.

## Common checks

All 78 entries share these acceptance checks. Per-component checks appear on the linked pages and under `tickets[].acceptance` in [the plan](plan.json).

- Trace existing commands, routes, screens, tools and scripts to their handlers. Map each behavior to one owner, retain presentation locally and justify exclusions. Prove reusable operations directly and through each promised interface on the same example.
- Verify a clean install on each supported agent client, using only the requested operations. Compare verified completion against a direct agent using the same task and constraints. Record skipped checks as unverified.
- Choose a distinct component icon. Check its name and outline against the directory, and verify its accessible name and rendering in the smallest supported view. Review the division of judgment and code against current native tools.
- Identify the useful outcome and reuse its source. Supply a versioned measure, reference one, or explain why none is needed. Prove that disabling measurement leaves the component usable. At a meaningful change, compare against the baseline and follow up any regression.
- For changes visible in Dashboard, follow the canvas and visual review Request in the plan. Link the approved board, revision and comparison. Headless work can proceed separately.

## Decision owners

Each of the 43 decisions has one proposed owner. Consumers can display or request a decision. Keep its implementation and audit history with its owner.

| Question | Proposed owner | Rule |
|---|---|---|
| Who can start this ticket? | [BO-03 Work Claims](area-03.md#bo-03) | Require a fresh repository and ticket claim. An assignment, a chat or a dashboard row cannot grant one. |
| Is the scope already in progress? | [BO-08 Request Intake](area-03.md#bo-08) | Find existing work across tickets, branches and recent runs. An overlap is evidence for a person or an intake rule. |
| Which Command answered this Request? | [BO-15 Request](area-02.md#bo-15) | Request Service owns the question and its authorized Command for each revision. Chat, dashboard, review cards and search refer to the same Request ID and receipt. |
| What may happen next on a ticket? | [BO-09 Ticket Handling](area-03.md#bo-09) | Read the current tracker facts and return one reason and permitted action. Recovery and dispatch ask the same rule. |
| Where does work status live? | [BO-07 Issue Tracker](area-13.md#bo-07) | GitHub holds ticket and PR facts for this project. The tracker adapter applies authorized writes and returns the observed revision. |
| What should wake up? | [BO-18 Triggers](area-05.md#bo-18) | An event, a schedule and a replay invoke the same named action. Delegate its result and retry rules to that action. |
| Is another step attempt allowed? | [BO-19 Workflow Engine](area-05.md#bo-19) | Only the workflow step spends its retry budget or releases a dependent step. A native workflow can own the whole step instead. |
| Did this agent finish? | [BO-01 Agent Runner](area-04.md#bo-01) | Keep one run ID, final result and terminal marker. A snapshot, chat or measurement never changes that result. |
| Which eligible work gets the next slot? | [BO-30 Scheduler](area-05.md#bo-30) | Use the host’s capacity limit and the queue’s order. Placement selects a candidate and still needs a claim. |
| Which order did the operator request? | [BO-29 Build Queue](area-03.md#bo-29) | Own the desired order, holds, fleet-wide compute targets and weekly provider shares. Version edits and distinguish requested from applied on each peer. |
| Which machine received a command? | [BO-38 Machine Gateway](area-09.md#bo-38) | Resolve the project and daemon on the verified gateway. A fleet view shows observations only. |
| Can we reuse a GitHub response? | [BO-02 GitHub Access](area-13.md#bo-02) | Own transport budgets, cache keys, freshness and invalidation. Do not decide ticket policy in the wrapper. |
| Did repository state change? | [BO-17 Repository Events](area-06.md#bo-17) | Normalize webhooks and polling against the same observed revision. Ask GitHub Access for the underlying read. |
| Who receives an event? | [BO-16 Message Bus](area-09.md#bo-16) | Fan out matching facts to subscribers. A subscription never grants permission to run a job. |
| Which supported route should we use? | [BO-20 Capability Routing](area-04.md#bo-20) | Prefer an authorized equivalent native feature. Resolve availability before selecting a bridge. |
| Who belongs to a Khala conversation? | [BO-49 Shared Chat](area-02.md#bo-49) | Khala owns membership, messages and transport receipts. The host renders a view and requests delivery. |
| Did the target agent consume the update? | [BO-50 Message Delivery](area-02.md#bo-50) | Use Listener Settings to evaluate the mode once per source and recipient. Track a ping, delivery and consumption separately. Keep an uncertain result visible. |
| Does a finding require a person? | [BO-14 Review Policy](area-06.md#bo-14) | Apply one project rule to a revision and evidence. A review widget presents that result. |
| Did the change land? | [BO-11 Merge Queue](area-06.md#bo-11) | Only the landing operation requests a merge and verifies the target revision. Evidence checks and diagnosis can run read-only. |
| What was published? | [BO-43 Release Automation](area-06.md#bo-43) | Compute affected versions and identify released artifacts by digest. A published package alone proves no deployment. |
| Which version is live? | [BO-57 Release Manager](area-06.md#bo-57) | Verify the running build on the target. Feed the observation to views and research without inferring it from a PR. |
| What was consumed? | [BO-22 Usage Ledger](area-07.md#bo-22) | Count each provider usage observation once. Reports and spending controls read ledger totals. Quota windows come from a separate provider reading. |
| What did the investigation find? | [BO-55 Research Spike](area-12.md#bo-55) | Cite the primary record in versioned Markdown. A graph, a search result or a report cannot quietly approve a new answer. |
| Where can an agent find a capability? | [BO-42 Skill Directory](area-12.md#bo-42) | Read the repository manifests. Generate discovery routes and documentation from the same operations. |
| Who enforces ownership? | [BO-12 Code Health](area-14.md#bo-12) | Reuse repository boundary checks. Require one owner for a declared operation and route every supported client to it. |
| Which model and account should do this job? | [BO-24 Provider Selection](area-07.md#bo-24) | Rank eligible accounts and decide effort in Provider Selection. The configured effort for each task is a hard minimum. Smart mode may raise effort when the extra work fits within subscription quota forecast to expire unused. |
| Which settings take effect? | [BO-21 Configuration](area-13.md#bo-21) | Each component owns its keys, defaults and validation. Configuration alone applies the cascade and assembles the selected bundle. A standalone component still accepts direct options. |
| Who turns an operator’s goal into delegated actions? | [BO-78 Executor](area-09.md#bo-78) | The optional Executor coordinates through the same claims, operations and approvals as listeners. It reconstructs state from the owners. |
| Which exceptions are waiting for attention? | [BO-36 Attention Inbox](area-02.md#bo-36) | Keep one case per unresolved action and link to its evidence. A person or Executor can take the case. |
| Who defines how hosts discover operations? | [BO-04 Shared Contracts](area-14.md#bo-04) | Define one declaration format. Each component owns its own stable IDs and declarations. Hosts read them and discovery indexes them. A skill or display name may refer to several operations. |
| What must be installed for the selected operation? | [BO-54 Project Setup](area-13.md#bo-54) | Read requirements from the selected native package. Show extra service needs only for the operation being used. Project Setup delegates installation to standard tools and owns no resolver. |
| Which tools can a connected agent discover and invoke? | [BO-53 MCP Server](area-01.md#bo-53) | MCP Server intersects selected bindings with current grants and target support. The operation owner checks the request and owns every effect. An installed package, a skill and a cached tool list grant no access. |
| How can this session receive the update? | [BO-01 Agent Runner](area-04.md#bo-01) | Report the session’s supported operations and carry out the selected request. Keep model-specific hooks inside the adapter and mode choices in Message Delivery. |
| Which devices may receive a Request? | [BO-66 Notification Rules](implementation/components/BO-66.md) | Check access and freshness in the sender. Leave quiet hours to the device and agent wakeups to Message Delivery. |
| What is waiting across sources? | [BO-36 Attention Inbox](area-02.md#bo-36) | Proposed Unread view. Combine permitted references. Keep each source authoritative for its content and receipts. Reading and resolving are separate actions. |
| Which quota windows are visible and when do they reset? | [BO-23 Quota Monitor](area-07.md#bo-23) | Quota Monitor owns window meaning and freshness. Do not infer a reset from a cost ledger or infer permission to schedule from quota alone. |
| Which design applies to a dashboard change? | [BO-48 Dashboard](area-01.md#bo-48) | Use the approved board revision on the existing Claude Design canvas. Dashboard coordinates visual review, Request records the reviewer’s Command, and the feature owns its implementation. |
| Who answers a measurement query? | [BO-33 Analytics](area-08.md#bo-33) | Analytics applies the selected definitions and returns scoped results and coverage. The owner of each fact supplies its meaning. Clients never recalculate a metric. |
| Which comparison did we run? | [BO-05 Experiments](area-08.md#bo-05) | Experiments records the plan, evidence revisions, assignment and exposure references. Statistics calculates the comparison. Release Manager owns the live version. |
| How certain is a comparison? | [BO-61 Experiment Statistics](area-08.md#bo-61) | Compute uncertainty from pinned observations with a declared method. Reject unsupported comparisons and expose incomplete evidence. |
| Who follows up a repeated problem? | [BO-19 Workflow Engine](area-05.md#bo-19) | The meta-improve recipe links a checkpoint to existing evidence, a canonical owner and a verification window. The tracker owns work status and Request records Commands. |
| Which instructions must reach this worker? | [BO-01 Agent Runner](area-04.md#bo-01) | Resolve the project’s role and active step. Record the version delivered to this session and the required tools available on the target. Proof of a required action stays with its evidence check. |
| Can this initiative reserve provider capacity for another run? | [BO-25 Spend Limits](area-07.md#bo-25) | Use the current policy, account window, usage and outstanding reservations. Commit once by dispatch key, settle once by run and hold disputed spend. Compute share cannot grant provider capacity. |
