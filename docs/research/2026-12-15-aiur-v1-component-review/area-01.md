# Interfaces & APIs

[Review instructions](README.md) · [Common checks](DESIGN.md#common-checks) · [Registry map](REGISTRY.md)

These are draft boundaries. Evidence describes the cited revision. The checks are proposals for future verification.

- [BO-53 · MCP Server](area-01.md#bo-53)
- [BO-44 · Aiur SDK](area-01.md#bo-44)
- [BO-45 · CLI](area-01.md#bo-45)
- [BO-48 · Dashboard](area-01.md#bo-48)
- [BO-46 · Web API Host](area-01.md#bo-46)
- [BO-52 · TUI](area-01.md#bo-52)

## BO-53

**MCP Server** · `mcp-server` · `/aiur-mcp serve` · Wave 2 · Impact rank 36

Connect agents to selected tools locally or remotely, even when they cannot install the Aiur CLI.

**Integration prerequisites**  [BO-04](area-14.md#bo-04)
**Direct dependents**  [BO-77](area-14.md#bo-77)

**Suggested sequence**  Follow [BO-22](area-07.md#bo-22), [BO-23](area-07.md#bo-23) when practical.

Serve selected component reads to an agent that cannot install a CLI. Try quota windows and ticket usage first. Keep the worker endpoint separate.

The owning component chooses which operations make sense for an agent. It supplies a short tool description, a binding to the same handler used by other clients and a tested, limited result. Reuse existing types and effects. A component can contribute nothing. MCP Server combines selected bindings, handles the protocol, enforces access and routes calls. It can run by itself with one provider. A remote client needs a configured connection and a reachable service with access to the data. The agent needs no local Aiur installation. List only tools enabled here, permitted for this caller and supported by the target. Check again at execution, including project, account and requested fields. A stale tool list grants nothing. Reject ambiguous names. Stable ordering makes a short list easier to cache.

**Earlier evidence**  The current MCP server serves a local worker session. Its baseline catalog covers 18 coordination tools, with a conditional publication tool. The general host and the usage tools are proposals.

**Example**  A cloud agent reads a project’s ticket usage over a configured HTTP connection. It can see the cost breakdown without the ability to start work.

**Skill guidance**  Check the actual client for an authorized connection. Verify the required operation and target. Keep worker-only actions bound to their run. Avoid installing a CLI just to read data.

C11 Surfaces · MCP model context protocol remote connector CLI-free no install usage quota tokens tool access stdio streamable HTTP · No direct registry match

[18 baseline tools](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/test/aiur/agent_tools/catalog_test.exs#L7-L33) · [15 handlers](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/agent_tools/dispatch.ex#L19-L42) · [Optional publishing](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/agent_tools/publish.ex#L12-L21) · [Bound execution](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/agent_tools/mcp.ex#L25-L46) · [Tool discovery](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/agent_tools/mcp/router.ex#L49-L61) · [MCP discovery](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) · [Transports](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports) · [HTTP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) · [Local and remote modes](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/packages/agent/README.md#L138-L147)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to select the smallest permitted tool set for a named project and task.
- **Code**  Expose selected declarations, check each call against the active scope and delegate execution to the operation owner.
- **Proposed change**  Start with component-owned quota and ticket usage reads, on local stdio or authenticated remote HTTP. Preserve the current run-bound endpoint separately.
- **Native alternative**  Prefer a direct authorized feature, established endpoint or native connector when it gets an equally reliable result at least as fast. Use MCP where it makes access possible or materially simpler.
- **MCP**  Compose permitted tools and route calls. It has no need to publish another management tool on its own endpoint.
- **Risk**  A client may duplicate policy or show unconfirmed success.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/agent_tools/mcp.ex#L25-L46)**  The existing MCP endpoint validates the session binding before invoking the tool through its execution ledger.

**Review checks**

- Connect a client with no local Aiur or Khala executable. Read one permitted result, add a second owner and remove the first. Verify permissions at call time after access changes. Compare both transports to the same direct operation on the same snapshot. Keep the worker endpoint isolated.
- Expose a saved graph reader alone and confirm an unlisted worker launch is refused even when requested by name.
- Check a host with one component, a mixed selection and the full enabled set. Disable or break one integration. Keep unrelated operations available, preserve existing names and reject ambiguous or incompatible calls. Compare startup and time to verified completion with direct use.
- Consume quota.windows and usage.ticket through their owner contributions. Test one at a time, both and one missing. Keep the host free of feature-specific imports or accounting rules. Start with recorded inputs.
- Use explicit component exports. Replay known and unavailable examples. Reject a name collision without replacing the working binding. Change access after discovery and confirm each call is rechecked. Compare cold and repeated reads to the strongest direct route.

[Back to build order](README.md#build-order)

---

## BO-44

**Aiur SDK** · `aiur-sdk` · `/aiur-sdk` · Wave 2 · Impact rank 46

Use typed component functions from TypeScript applications and scripts.

**Integration prerequisites**  [BO-04](area-14.md#bo-04)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Give TypeScript callers typed access to individual operations. Preserve the Rust interface and keep all business logic with its owner.

Import only the operations you need. A small client maps typed inputs to a local component or a remote endpoint and returns results, errors and events. The component owns validation and behavior. Rust callers can use its public crate directly. Generate bindings per component from its declaration. Composing two clients should neither start unrelated services nor install a dashboard. A Rust-backed package should be usable by Node callers with no Cargo install. Support the package managers with one npm artifact per public binding and check each claimed combination.

**Earlier evidence**  Aiur has client libraries for individual tools. OGM implements its own bridge. A common SDK surface remains a proposal.

**Example**  OGM could request rework by ticket ID and reason without composing an Elixir expression.

**Skill guidance**  Use the narrowest import and verify that the same operation behaves identically in the CLI and your application.

C11 Surfaces · No direct registry match

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/packages/aiur-ticket-detail/README.md#L1-L25) · [OGM rework code](https://github.com/its-everdred/open-game-maker/blob/f95eea7beb6947613df485895b0691c7da965efb/packages/aiur-client/src/client.ts#L317-L355) · [Shared contracts](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/packages/aiur-contracts/README.md)

**Judgment and code** · 5/5 · Code

- **Agent**  /aiur-sdk shows the smallest Node import and an example using the selected local operation or remote endpoint.
- **Code**  Generate typed bindings per component, preserve operation identity and errors, and publish working Node packages without a Cargo prerequisite.
- **Proposed change**  Keep Node a direct client of each operation and remove the need for callers to assemble implementation-specific commands.
- **Native alternative**  Remove a handwritten wrapper when a generated or upstream client exposes the same typed operation and error behavior with a small install.
- **MCP**  A typed caller can be used inside a binding. Expose component operations directly.
- **Risk**  A client may duplicate policy or show unconfirmed success.

**[Audit finding](https://github.com/its-everdred/open-game-maker/blob/f95eea7beb6947613df485895b0691c7da965efb/packages/aiur-client/src/client.ts#L317-L355)**  The OGM TypeScript client constructs an Elixir rework expression and checks a text marker for completion.

**Review checks**

- Require the same correct response or state change for the chosen scope, including permission errors and stale data.
- From a clean Node project without Cargo, submit one keyed rework request and compare its receipt with the CLI result.
- Check a host with one component, a mixed selection and the full enabled set. Disable or break one integration. Keep unrelated operations available, preserve existing names and reject ambiguous or incompatible calls. Compare startup and time to verified completion with direct use.
- Install the native package alone. In clean Node projects run the same example through npm, pnpm and Yarn with no native compiler. Compare results, errors and events. Withhold one optional provider and then one required service. Verify exactly which operation becomes unavailable and why.
- Consume quota.windows and usage.ticket through their owner contributions. Test one at a time, both and one missing. Keep the host free of feature-specific imports or accounting rules. Start with recorded inputs.

[Back to build order](README.md#build-order)

---

## BO-45

**CLI** · `cli` · `/aiur-tools cli` · Wave 2 · Impact rank 48

Use one tool, a chosen set or the entire factory from a shell. Get readable answers or stable output for scripts.

**Integration prerequisites**  [BO-04](area-14.md#bo-04)
**Direct dependents**  [BO-77](area-14.md#bo-77)

**Suggested sequence**  Follow [BO-44](area-01.md#bo-44) when practical.

Generate help and commands for exactly the selected components. Keep the first script stable as more tools are added.

Build commands, flags, examples and help from each selected component’s declarations. A feature may ship shortcuts. Keep scripts on stable operation names. Return structured output, separate diagnostics and predictable exit codes. Defer loading unrelated tools and never start a daemon just to show help. A standalone command can expose a portable JSON interface to callers in other languages. Keep Node callers on a typed public API.

**Earlier evidence**  Some commands share core operations. Build Order is still called through a CLI module, and the V0 Commands CLI uses a web provider to list decisions.

**Example**  Open a saved build order offline. Add Request to list pending questions. Remove it and verify that the original command still works.

**Skill guidance**  List the selected commands for this project, inspect their source and run the exact operation. Preserve machine-readable output and exit behavior.

C11 Surfaces · Control CLI, launcher, init · Registry [control-cli](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/control-cli.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/cli.md) · [Build Order web endpoint](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur_web/controllers/build_order_api_controller.ex#L20-L28) · [Command list](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/commands_cli.ex#L114-L125) · [aiur-about](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/.claude/skills/aiur-about/SKILL.md)

**Judgment and code** · 5/5 · Code

- **Agent**  /aiur-tools cli identifies the exact command for an installed operation and shows its flags and machine-readable output.
- **Code**  Generate commands from selected declarations, load only the requested handler and preserve structured output, diagnostics and exit codes.
- **Proposed change**  Give the CLI and Node separate bindings to the same handlers so scripts never depend on screen formatting.
- **Native alternative**  Use a component’s own command directly if it supports the selected operation, stable structured output and expected exit codes.
- **MCP**  The terminal parses and presents. A remote agent needs specific operations, never an arbitrary CLI pass-through.
- **Risk**  A client may duplicate policy or show unconfirmed success.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/commands_cli.ex#L1-L18)**  The CLI imports a web decision provider and formats successful results as JSON or readable output.

**Review checks**

- With only a saved graph reader, inspect a plan offline. Add a second operation with a conflicting alias. Verify that help explains the collision and the original script returns byte-compatible structured output. Check failure and exit status.
- Install a second component with the same shortcut and verify the original qualified command still returns identical JSON without a daemon.
- Check a host with one component, a mixed selection and the full enabled set. Disable or break one integration. Keep unrelated operations available, preserve existing names and reject ambiguous or incompatible calls. Compare startup and time to verified completion with direct use.
- Consume quota.windows and usage.ticket through their owner contributions. Test one at a time, both and one missing. Keep the host free of feature-specific imports or accounting rules. Start with recorded inputs.

[Back to build order](README.md#build-order)

---

## BO-48

**Dashboard** · `dashboard` · `/aiur-monitor dashboard` · Wave 3 · Impact rank 50

A lightweight host that assembles the views and actions shipped by installed components.

**Integration prerequisites**  [BO-47](area-10.md#bo-47)
**Direct dependents**  [BO-77](area-14.md#bo-77)

**Suggested sequence**  Follow [BO-40](area-03.md#bo-40), [BO-15](area-02.md#bo-15) when practical.

Compose slots for pages, panels, widgets and actions. Prove that the dependency tree and Request Widget can mount independently and survive a missing or failed neighbor. Use fixtures until the packages ship.

Give components slots for pages, panels, widgets and actions. The dashboard connects them to navigation, project context, permissions and a common theme. Each feature supplies its own optional UI and works without the dashboard. Start Build with projects and features. Keep Gateways and Workflows as collapsed filters when available. A failed panel leaves the rest of the page usable. For every change visible in Dashboard, route the design through Dashboard. Update the existing Claude Design canvas, link the exact board and revision, and surface a visual Request for the reviewer. Keep the shipped view and approved design in sync. Headless work can proceed independently.

**Earlier evidence**  The dashboard currently depends on the Aiur web app. Keep the UI and adapt its inputs. The documented shared canvas has a partial offline export. Verify the live revision before editing.

**Example**  Open a dependency tree beside a design Request. Request Widget shows the choices. Request Service records the reviewer’s Command and returns its receipt.

**Skill guidance**  Load only the selected views. Check the project, revision and action scope before submitting. Show stale data, unavailable actions and unconfirmed answers in place.

C11 Surfaces · Dashboard (web shell, web kit, dashboard UI) MPG-601 #7601 MPG-603 #7655 #7630 Claude Design canvas visual comparison review Request card artifact · Registry [dashboard-ui](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/dashboard-ui.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/guide/gui.md) · [aiur-monitor](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/skills.md#executor-skills) · [Build decisions](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/docs/research/product-decisions.md#L199-L206) · [Dashboard design reference](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/docs/design/aiur-dashboard-prototype/README.md#L3-L55) · [Design process](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/docs/design/README.md#L1-L20) · [Product decisions](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/docs/research/product-decisions.md#L268-L285)

**Judgment and code** · 5/5 · Code

- **Agent**  /aiur-monitor dashboard lists available contributions and opens the relevant page, panel or action in the selected project.
- **Code**  Mount selected views on demand, isolate failures and route each confirmed action to the component that owns it.
- **Proposed change**  Keep navigation and layout in the shell and reuse the same component declarations that drive the CLI and TUI.
- **Native alternative**  Use an Artifact, Site or native panel for a short task. Keep the dashboard for persistent views, shared layout and multi-project work.
- **MCP**  Render calls and results from their owners. Keep a dashboard session optional.
- **Risk**  A client may duplicate policy or show unconfirmed success.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/priv/static/build-home/build-order.js#L133-L158)**  The dashboard mounts a Build Order element on demand and listens separately for load and error events.

**Review checks**

- Mount a saved graph by itself, then add a Request Widget. Use the same components in a themed embed. Disconnect after an answer and recover its receipt. Verify the graph survives removal or failure of the widget. Reconcile shipped views with the canvas. Verify each visible change links to a pinned comparison and a Command for its revision.
- Open a saved graph alone, add an incompatible Request Widget and confirm the graph remains interactive without a decision backend.
- Update the dashboard Allocation canvas through BO-48.1. Show machine time and weekly account budgets separately. Compare before and after on desktop and phone. Open a visual Request for sign-off before shipping.
- Show a scoped Analytics panel, draft a study and inspect a follow-up finding in the existing canvas. Compare mobile and desktop via visual Requests before shipping.
- For every change visible in Dashboard, route the design through Dashboard. Update the existing Claude Design canvas, link the exact board and revision, and surface a visual Request for the reviewer. Keep the shipped view and approved design in sync. Headless work can proceed independently.
- Update desktop and phone boards and link the revision and export to this ticket. Send the reviewer a design Request with matching before and proposed states. After approval, link a runnable comparison and actual screenshots to the same review history. Refresh the Build Order docs and example before closing. Include the Allocation comparison and a two-initiative example in the same review.
- Check a host with one component, a mixed selection and the full enabled set. Disable or break one integration. Keep unrelated operations available, preserve existing names and reject ambiguous or incompatible calls. Compare startup and time to verified completion with direct use.
- Consume quota.windows and usage.ticket through their owner contributions. Test one at a time, both and one missing. Keep the host free of feature-specific imports or accounting rules. Start with recorded inputs.
- Mount a page, panel, widget and action. Remove a contribution, then fail another. Check the rest still work and a themed host can embed one view directly.

### BO-48.1 · Update the Aiur dashboard canvas for Build Order drill-down

Keep the full factory in reach while making one feature or epic easy to inspect. Update Build in the existing dashboard canvas before implementing its new behavior. Preserve the other views and the current Build Queue boards.

Update desktop and phone boards and link the revision and export to this ticket. Send the reviewer a design Request with matching before and proposed states. After approval, link a runnable comparison and actual screenshots to the same review history. Refresh the Build Order docs and example before closing. Include the Allocation comparison and a two-initiative example in the same review.

Open all work, choose an epic, narrow to a feature and inspect a ticket blocked outside it. Change a filter, follow the blocker, return and reset. Repeat on a phone and by keyboard. Verify that shared tickets appear once and that hidden work never looks complete or reveals a restricted title.

[Shipped fifth view](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/website/docs-app/guide/gui.md#L129-L135) · [Canvas view list](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/docs/design/aiur-dashboard-prototype/vendored/project/Main.dc.html#L1904-L1905) · [Focus controls](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/docs/design/aiur-dashboard-prototype/vendored/project/Main.dc.html#L136-L149) · [Outside blockers](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/docs/design/aiur-dashboard-prototype/vendored/project/Main.dc.html#L898-L913) · [Epic and feature hierarchy](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/website/docs-app/concepts/build-orders.md#L11-L24) · [Dependency chains](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur/build_order/dependency_chain.ex#L1-L28) · [Activity filters](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/packages/aiur-build-activity/src/contract.mts#L44-L53) · [Graph branch](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/packages/aiur-build-activity/src/index.mts#L99-L108) · [Scoped graph](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/website/docs-app/apis/build-activity.md#L24-L39)

[Back to build order](README.md#build-order)

---

## BO-46

**Web API Host** · `web-api-host` · `/aiur-embed http` · Wave 2 · Impact rank 53

Expose selected component operations and live updates to web clients.

**Integration prerequisites**  [BO-04](area-14.md#bo-04)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Serve a chosen set of operations and events. Let other dashboards and apps use the same backend without the Aiur site.

Choose which operations a web application can call and supply the host’s access rules. The server forwards requests to the appropriate component and returns structured results, errors or event streams. The same underlying operation can also serve local callers directly. Derive the available routes from permitted declarations. An unselected component contributes no endpoints.

**Earlier evidence**  Web routes and shared helpers currently live in the Aiur app.

**Example**  Serve a read-only activity feed to an internal project page.

**Skill guidance**  Expose installed operations with the same input validation and access checks as local callers.

C11 Surfaces · Dashboard (web shell, web kit, dashboard UI) · Registry [web-shell](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/web-shell.json), [web-kit](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/web-kit.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/web-shell.json)

**Judgment and code** · 5/5 · Code

- **Agent**  /aiur-embed http lists the routes a selected application can use and shows a request for a permitted operation.
- **Code**  Mount only selected operations, validate caller scope on each request and preserve the owning component’s result and event IDs.
- **Proposed change**  Derive routes from component declarations and keep workflow rules, CLI parsing and dashboard sessions out of the host.
- **Native alternative**  Skip the API host for direct calls. Prefer a native remote endpoint if it preserves authorization, revisions and operation receipts.
- **MCP**  Use authorized HTTP reads as existing sources. Do not generate a second public endpoint for every route.
- **Risk**  A client may duplicate policy or show unconfirmed success.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur_web/router.ex#L270-L292)**  The router explicitly lists usage and conversation endpoints in separate blocks using the same read pipeline.

**Review checks**

- Require the same correct response or state change for the chosen scope, including permission errors and stale data.
- Expose usage alone and verify a client cannot reach transcript routes even if transcripts are installed.
- Check a host with one component, a mixed selection and the full enabled set. Disable or break one integration. Keep unrelated operations available, preserve existing names and reject ambiguous or incompatible calls. Compare startup and time to verified completion with direct use.
- Consume quota.windows and usage.ticket through their owner contributions. Test one at a time, both and one missing. Keep the host free of feature-specific imports or accounting rules. Start with recorded inputs.

[Back to build order](README.md#build-order)

---

## BO-52

**TUI** · `tui` · `/aiur-run tui` · Wave 2 · Impact rank 54

Use one component or a whole factory through keyboard-driven menus, panels and actions.

**Integration prerequisites**  [BO-04](area-14.md#bo-04)
**Direct dependents**  [BO-77](area-14.md#bo-77)

**Suggested sequence**  Follow [BO-32](area-09.md#bo-32), [BO-51](area-02.md#bo-51) when practical.

Browse one saved graph in a terminal, then compose views and commands from any enabled set. Live worker tools can add panels later.

Compose the terminal from selected operations. Offer a generic list, detail view, input form and action menu. Load a richer panel only when a component contributes one. A saved result works offline. If run tools are enabled, inspect status, attach to a session and detach without ending it.

**Earlier evidence**  Aiur can attach to an interactive run. A headless run started with aiur --bg cannot add the TUI later.

**Example**  Browse an offline dependency tree with just the graph reader. Add a decision panel. Reconnect after an answer, then remove the panel without losing the selected ticket.

**Skill guidance**  Open the selected tools and check available actions before connecting. Keep focus on the same item after a refresh. Leave live work running on detach.

C11 Surfaces · TUI · Registry [tui](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/tui.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/guide/tui.md) · [aiur-run](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/.claude/skills/aiur-run/SKILL.md)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the terminal skill to open a saved result or select the intended project and permitted actions.
- **Code**  Build keyboard menus and forms from selected operations, isolate broken panels and detach without stopping workers.
- **Proposed change**  Treat live worker panels and transcripts as optional contributions so the TUI can start with a single offline reader.
- **Native alternative**  Use native terminal sessions when they expose the needed controls. Keep the composed TUI for mixed tools and remote terminal use.
- **MCP**  Use the same operations from a terminal view. Agents do not need to drive the TUI.
- **Risk**  A client may duplicate policy or show unconfirmed success.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/pane_manager.ex#L237-L254)**  Aiur’s pane manager refocuses a visible conversation by identifier instead of opening a second attachment.

**Review checks**

- Open the TUI on a saved graph without a running project, worker, transcript service or dashboard. Exercise keyboard navigation, a failed panel, a reconnect and a change of target. Keep unrelated views usable.
- Open one saved graph offline, attach a session panel, disconnect it and retain the selected ticket.
- Check a host with one component, a mixed selection and the full enabled set. Disable or break one integration. Keep unrelated operations available, preserve existing names and reject ambiguous or incompatible calls. Compare startup and time to verified completion with direct use.
- Consume quota.windows and usage.ticket through their owner contributions. Test one at a time, both and one missing. Keep the host free of feature-specific imports or accounting rules. Start with recorded inputs.

[Back to build order](README.md#build-order)
