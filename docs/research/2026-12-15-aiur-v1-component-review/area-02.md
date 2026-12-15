# Communication

[Review instructions](README.md) · [Common checks](DESIGN.md#common-checks) · [Registry map](REGISTRY.md)

These are draft boundaries. Evidence describes the cited revision. The checks are proposals for future verification.

- [BO-15 · Command Requests](area-02.md#bo-15)
- [BO-36 · Attention Inbox](area-02.md#bo-36)
- [BO-49 · Shared Chat](area-02.md#bo-49)
- [BO-50 · Message Delivery](area-02.md#bo-50)
- [BO-51 · Agent Transcripts](area-02.md#bo-51)
- [BO-66 · Notification Rules](area-02.md#bo-66)

## BO-15

**Command Requests** · `group-commands` · `/aiur-command` · Wave 2 · Impact rank 15

Ask for a decision and retrieve the answer. Use the operation directly or embed its optional widget.

**Integration prerequisites**  [BO-04](area-14.md#bo-04)
**Direct dependents**  [BO-78](area-09.md#bo-78), [BO-36](area-02.md#bo-36), [BO-60](area-10.md#bo-60)

Keep a decision and its revision in one place across chat, CLI and any embedded review. A retry must never apply the same answer twice.

**Why group these capabilities**  The widget presents a decision owned by Command Requests. It cannot keep a second copy of the answer or approval rules.

Ship the operation and Command Widget separately. Answer from a terminal without UI code. A standalone widget can show a snapshot or connect to an existing service. It submits through the authorized operation and waits for its receipt.

**Example**  A designer answers in a review panel. After reconnecting, a CLI reads the same decision and revision.

**Release independently**  `command-requests`, `command-widget`

**Judgment and code** · 4/5 · Code-led

- **Agent**  Use /aiur-command to frame a specific choice, recommend an option and show the evidence a responder needs.
- **Code**  Verify the responder and revision, save the answer once and return the same receipt when a client retries.
- **Proposed change**  Keep one decision journal behind the separately released widget and terminal command so neither client needs its own approval logic.
- **Native alternative**  Reuse a native approval system when it preserves the same authorized responder, revision, supersession and single receipt across clients.
- **MCP**  List pending decisions visible to the caller. Treat answering as a separate operation bound to the decision revision.
- **Risk**  Two clients may act on different revisions of the same request.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/decision_store.ex#L3-L14)**  The decision service documented saving the audit record and replacing its current view before sending notifications.

**Review checks**

- Install each package alone. Disconnect after submitting an answer and check that retry yields one receipt. Verify that the widget disables actions on snapshots and compare with a direct request. Verify that a note requesting changes cannot approve a candidate, a stale revision cannot advance and a replay produces one action.
- Disconnect after a confirmed widget answer, retry in the CLI and verify one recorded choice even if the recommendation changes.
- Tie a release decision to the study revision, exposure and evidence hashes. A chart or agent recommendation cannot authorize a deployment.
- Verify a duplicate notification, a missed event, an offline reviewer, a newer candidate arriving during review and a lost response after approval. Each revision has one answer history. A replay never starts duplicate work. A new candidate cannot inherit approval.
- Release each half independently. Test the service or tool without a browser, the view without the local backend, and a supported combination. Verify that either package can update alone.

### Command Requests · `command-requests`

Send a decision to the right person or agent and retrieve the answer later.

Route a scoped decision to an authorized responder. Keep its answer, revision and any superseding decision together. Chat cards, the CLI and embedded views refer to the same record. A project decision inventory can link back to the answer. Offer Command Widget as the optional view. The same request works in plain text.

**Earlier evidence**  Aiur’s DecisionStore persists a journal before notifying consumers. The current view can be rebuilt from it. The CLI still reaches into the web layer for some queries.

**Example**  Ask the designer whether to keep both versions of a sprite or replace the original.

**Check**  Confirm the intended recipient or decision, timing and content. Count omissions, duplicates and unwanted interruptions.

**Skill guidance**  Route a request to an allowed responder and retrieve the answer once.

C8 Commands & Decisions · Commands & decisions · Registry [commands](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/commands.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/concepts/commands.md) · [Shared answering logic](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/commands/host_api.ex#L197-L211) · [aiur-command](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/skills.md#agent-workspace-skills) · [Decision journal](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/src/lib/aiur/decision_store.ex#L3-L16) · [Changed premises](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/src/lib/aiur/orchestrator/premise_changes.ex#L1-L17)

### Command Widget · `command-widget`

Put a question and its choices inside another app and return the selected answer.

Publish a separate widget for Command Requests for a dashboard panel, chat or embedded app. Show the current revision, choices, recommendation and deadline. Send confirmed choices through the authorized Command Requests connection. Disable answers on snapshots. Keep an uncertain submission pending until its receipt arrives. For visual reviews, show matching revisions, test links, notes and approval controls through the same Command.

**Earlier evidence**  A package renders the Command contract. Routing belongs to Command Requests.

**Example**  Ask a designer to choose a color palette beneath two live previews.

**Check**  Give each path the same user task and data. Include integration time, keyboard access, correctness and time to task completion.

**Skill guidance**  Show the current question revision and send the response through Command Requests.

C11 Surfaces · UI packages · Registry [aiur-commands](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/aiur-commands.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/guide/conversation-components.md)

[Back to build order](README.md#build-order)

---

## BO-36

**Attention Inbox** · `attention-inbox` · `/aiur-monitor` · Wave 4 · Impact rank 37

See unresolved cases and, in a proposed Unread view, messages waiting across connected sources.

**Integration prerequisites**  [BO-15](area-02.md#bo-15), [BO-35](area-09.md#bo-35)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Route unresolved cases to one handler. Prototype an optional Unread view over authorized source references. Keep case resolution separate from reading.

Keep Needs action for cases requiring a decision or intervention, with an owner, waiting time and link to the original record. Add an optional Unread view for authorized Khala channels, held messages and selected Message Bus subscriptions. A person or agent can inspect it without an Executor. Each source retains its messages and read position. Previewing a row never consumes a message, wakes an agent or answers a Command.

**Earlier evidence**  The Executor has a durable inbox for selected events. Aiur tracks held messages per ticket. Khala can group channel activity. The review found no general inbox spanning those sources. The December handoff describes restarting a separate Khala watcher.

**Example**  A failed check appears on the bus and in Khala. Show one update when both carry the same origin. The related decision stays open until its owner answers it.

**Skill guidance**  Review authorized unread counts and cases separately. Follow the source link for an explicit read, acknowledgement or answer. A disconnected source has unknown coverage.

C8 Commands & Decisions · Executor attention MPG-502 #7638 #7600 consolidated inbox unified inbox unread read later Khala message bus alerts · Registry [executor-attention](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/executor-attention.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/concepts/executor.md) · [aiur-monitor](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/skills.md#executor-skills) · [Executor inbox](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/website/docs-app/concepts/executor.md#L49-L65) · [Aiur listener control](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/website/docs-app/concepts/message-bus.md#L354-L419) · [Khala read effects](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/packages/agent/src/client-impl.ts#L733-L769) · [Watcher workaround](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/docs/research/2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L56-L61)

**Judgment and code** · 4/5 · Code-led

- **Agent**  Summarize unread updates separately from unresolved cases. Suggest a responder and leave approvals to Command Requests.
- **Code**  Persist each case before notifying a handler, allow one valid claim and link resolution to its authoritative incident or decision.
- **Proposed change**  Keep the Executor optional. Include a separate read-only view across selected sources for review. Never infer resolution from a read.
- **Native alternative**  Use a native inbox if a human and a replacement agent can recover the same unresolved cases, ownership and prior answers.
- **MCP**  Preview allowed counts, source links and cases without consuming a read. Show a gap when the source cannot provide a safe preview.
- **Risk**  Replay can repeat a side effect or wake the wrong agent.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/executor_wake_inbox.ex#L33-L49)**  The wake inbox projects an attention event and only enqueues it when the receiving server is running.

**Review checks**

- Compare one-source and combined use. Forward a bus item to chat, reconnect, then revoke channel access. Verify one permitted row per origin, no copied private body and unchanged source receipts after preview.
- Stop the Executor before a case arrives. A human must still see it, and restarting the agent must not duplicate it.
- For the proposed Unread view, use a single source and then two fixtures. Preview without a consuming read, acknowledgement or wake. Remove access and confirm hidden content disappears.

[Back to build order](README.md#build-order)

---

## BO-49

**Shared Chat** · `group-chat` · `/khala` · Wave 1 · Impact rank 50

Bring people and agents into a shared Khala channel, across accounts or models. Install the service or embed the client independently.

**Integration prerequisites**  —
**Direct dependents**  [BO-50](area-02.md#bo-50)

Keep Khala useful across models and accounts. Ship the service independently from the themed channel client. Test one shared channel from two different hosts.

**Why group these capabilities**  Both halves of Khala use the same channel, membership rules and message receipts. Review them together under one feature.

Keep both packages in the Khala repository. Publish and version the backend and frontend separately. A CLI can use the service without a browser. A themed client can use an existing service without installing its server. Message Delivery owns interruption and acknowledgement by a worker. Reuse Khala’s listener specification. Show controls in the roster through the same settings operations as other clients.

**Example**  A Claude session and a Codex agent coordinate in one channel. Open the same thread in a themed game editor using just the frontend.

**Release independently**  `khala-backend`, `khala-frontend`

**Judgment and code** · 5/5 · Code

- **Agent**  /khala identifies the intended channel, participants and connection mode and retrieves the receipt for an explicitly requested message.
- **Code**  Enforce channel membership and message identity, restore history on reconnect and expose presence through a versioned client interface.
- **Proposed change**  Ship the service and themed client independently, leaving worker interruption and proof of consumption to Message Delivery.
- **Native alternative**  Prefer direct messaging for reachable peers. Keep Shared Chat for mixed logins, mixed providers and channels requiring common history.
- **MCP**  Connect to Khala directly where supported. Khala owns membership, identity, approvals and delivery receipts. Verify compatibility per client.
- **Risk**  A client may duplicate policy or show unconfirmed success.

**[Audit finding](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/apps/web/src/features/channel/ports.ts#L35-L48)**  Khala’s channel UI defines an interface for agent snapshots, subscriptions and installation commands.

**Review checks**

- Test a backend-only exchange from two clients and a frontend-only install against a compatible remote channel. Reconnect and verify one message, one receipt and an unchanged audience. Compare with direct messaging when available.
- Reconnect an embedded client to an existing channel and verify one message appears without claiming that an agent read it.
- Use Khala’s versioned listener cases and existing adapter interface. Check channel scope, a locked mode, a quieter self-change and the backlog rule when restoring a mode.
- Test a supported client without a local CLI against Khala directly. Check channel approval, revocation and delivery. Record remote client support separately from background wake and local stdio.
- Release each half independently. Test the service or tool without a browser, the view without the local backend, and a supported combination. Verify that either package can update alone.

### Khala Backend · `khala-backend`

Connect people and their existing agents in local or hosted channels.

Manage channels, membership and message transport on a computer or an encrypted hosted service. Report the channel receipt. Let Message Delivery decide when to interrupt an agent and track whether a turn consumed the message.

**Earlier evidence**  Khala’s source includes local stdio and a remote HTTP server. Its remote authorization currently accepts the ChatGPT client. Native packaging, live acceptance and compatibility with other remote hosts still need verification.

**Example**  Have two agents share a test result in a local channel without signing in.

**Check**  Confirm the intended recipient or decision, timing and content. Count omissions, duplicates and unwanted interruptions.

**Skill guidance**  Choose local or hosted explicitly. Connect an existing agent. Verify receipt without launching a new worker.

C8 Commands & Decisions · channel listener settings agent self mode · No direct registry match

[Source](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/README.md#repository-layout) · [Khala control layer](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/apps/control/package.json) · [Khala agent](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/packages/agent/README.md) · [Khala CLI and agent guide](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/docs/user-guide.md#local-channels) · [Aiur event mapping](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/packages/agent/src/events/emit.ts#L10-L29) · [Forwarding today](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/docs/integrations/aiur-channel-events.md#L70-L82) · [Automatic forwarding proposal](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/docs/integrations/aiur-channel-events.md#L125-L148) · [Managed Codex limitation](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/packages/agent/README.md#L29-L46) · [Local and remote modes](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/packages/agent/README.md#L138-L147) · [Remote tool set](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/packages/agent/src/mcp/tools.ts#L46-L54) · [Client restriction](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/packages/agent/src/mcp/oauth/routes.ts#L76-L85) · [Membership and keys](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/packages/agent/docs/install-chatgpt.md#L139-L177) · [Khala settings](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/docs/settings.md#L24-L43) · [Khala adapter](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/packages/agent/src/harness/adapter.ts#L14-L42)

### Khala Frontend · `khala-frontend`

Embed a Khala channel in another app with its own colors and layout.

Supply a compatible channel client and choose how to display message history, the composer, members and agent presence. The host can place a conversation beside its own tools. Reopening the channel should restore the thread and avoid showing the same message twice. Register the same view as a page or panel in Aiur, or import it directly into a themed app.

**Earlier evidence**  Khala exports screens and controllers inside its private web package. A standalone UI install for another app has yet to be verified.

**Example**  Show an agent’s actual listening mode and owner lock in the channel roster. Preview the effect of a change through Listener Settings before requesting it.

**Check**  Confirm the intended recipient or decision, timing and content. Count omissions, duplicates and unwanted interruptions.

**Skill guidance**  Supply a compatible client and host theme. Check the same channel in two hosts and verify reconnect without duplicate messages.

C11 Surfaces · listener settings roster · No direct registry match

[Source](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/apps/web/package.json#L1-L36) · [Theme integration](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/apps/web/src/brand/tokens.css#L1-L9) · [Channel UI and data interface](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/apps/web/src/features/channel/ports.ts#L35-L51) · [Khala settings](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/docs/settings.md#L24-L43)

[Back to build order](README.md#build-order)

---

## BO-50

**Message Delivery** · `message-delivery` · `/agent-messages` · Wave 2 · Impact rank 51

Set how an agent listens and track whether a message reached the intended session.

**Integration prerequisites**  [BO-01](area-04.md#bo-01), [BO-49](area-02.md#bo-49), [BO-20](area-04.md#bo-20)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Use one listener policy across providers. Verify each adapter on an existing session and compare native delivery with authorized Shared Chat. Keep the settings usable without a runner or chat service.

Listener Settings is the reusable part of Message Delivery. Inspect, preview or change a mode for one agent in one channel or subscription. Reuse Khala’s Steer, Sync, Async and Mute rules. Allow an agent to lower its own attention within owner limits. Show the requested mode, effective mode, reason and backlog behavior. Provider Adapters implement delivery for each session. Use an equivalent native route first. Follow a single message ID through receipt. Use an authorized bridge only if the original cannot still arrive. A task handoff needs explicit acceptance.

**Earlier evidence**  Aiur and Khala share all 16 wake cases. Aiur lets humans and the Executor set modes. Khala also supports agent adjustments and owner locks. Its remote MCP tool list omits set_mode. Aiur’s held messages live in memory for the current run. A consuming read can acknowledge them before the caller sees the result.

**Example**  Let an agent switch one chat to Async. A direct mention sends a short ping, routine updates wait, and a second channel keeps its own mode.

**Skill guidance**  Inspect the exact session and source. Preview who wakes and what stays unread. Check authority before applying a change. Report the effective mode and last confirmed receipt.

C8 Commands & Decisions · Khala native delivery routing receipt listen listener mode steer sync async mute acknowledgment listener settings per agent channel owner lock wake quiet inbox · Registry [listener-modes](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/listener-modes.json), [listener-spec](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/listener-spec.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/concepts/conversations.md) · [aiur-agent](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/skills.md#agent-workspace-skills) · [first machine evidence](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/meta-improve-synthesis.md#L185-L200) · [Native messaging](https://code.claude.com/docs/en/cross-session-messaging) · [Aiur receipts](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/listener/receipt.ex#L1-L42) · [Khala acknowledgments](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/apps/web/src/features/receipt-evidence/README.md#L7-L21) · [Pinned spec](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/listener/spec.ex#L1-L12) · [Khala wake rules](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/packages/listener/README.md#L1-L21) · [Delivery limits](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/cli-operations.md#L178-L191) · [Khala settings](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/docs/settings.md#L24-L43) · [Aiur listener control](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/website/docs-app/concepts/message-bus.md#L354-L419) · [Aiur conformance](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/test/aiur/listener/conformance_test.exs#L10-L35) · [Requested and effective modes](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur/listener/effective.ex#L1-L39) · [Remote tool limits](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/packages/agent/src/mcp/tools.ts#L36-L49)

**Judgment and code** · 5/5 · Code

- **Agent**  Choose an authorized scope and explain why a quieter mode would help. Check owner instructions and report the effective behavior.
- **Code**  Enforce scope, owner locks and permitted changes. Evaluate the shared rule once. Record receipts and prevent duplicate routes when delivery is uncertain.
- **Proposed change**  Keep provider-specific hooks inside Provider Adapters. Use the native route whenever it can honor the requested behavior.
- **Native alternative**  Use native send and acknowledgement when they distinguish delivery from agent consumption. Retain translation only for unmatched receipt semantics.
- **MCP**  Keep mode changes and consuming reads explicit and scoped. Reading settings never wakes an agent. Only offer actions the current connection can perform.
- **Risk**  Replay can repeat a side effect or wake the wrong agent.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/listener/receipt.ex#L32-L42)**  Aiur’s receipt function distinguishes a consumed message with a read timestamp from one queued by the provider.

**Review checks**

- Replay the shared wake cases with each adapter. Verify owner locks, independent channels, less capable sessions and delayed receipts. Compare time to explicit acceptance against direct delivery. Count duplicate sends and unwanted interruptions.
- Lose the native acknowledgement during restart and verify the agent sees an unknown result without a second send via Shared Chat.
- Run the same wake fixtures through Claude and Codex adapters and a pull-only provider. Inspect, preview and apply a change. Preserve mute, show requested and effective modes with reasons and reject stale edits. Reconnect without repeating a wake or claiming an unconfirmed read.

[Back to build order](README.md#build-order)

---

## BO-51

**Agent Transcripts** · `conversations` · `/agent-messages` · Wave 3 · Impact rank 52

Trace a run back to the instructions and replies that shaped it. Rejoin the original agent session if it is still available.

**Integration prerequisites**  [BO-31](area-09.md#bo-31)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Trace a run back to its instructions, replies and live session ID without treating historical transcripts as shared channels.

Start with a run, message or event and retrieve the surrounding transcript. The reader can inspect what the agent was told and how it responded. If the original session is still available, offer a way to rejoin it. This is a view into a past or active agent session. Shared Chat owns group channels and messages between participants.

**Earlier evidence**  Conversation history and event links exist in the app.

**Example**  Open the exchange where an agent decided to skip a migration.

**Skill guidance**  Follow a run or message reference to the right thread. Preserve access scope.

C8 Commands & Decisions · Conversations · Registry [conversations](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/conversations.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/concepts/conversations.md) · [aiur-agent](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/skills.md#agent-workspace-skills)

**Judgment and code** · 4/5 · Code-led

- **Agent**  /agent-messages can summarize the exchange behind a run decision and cite the original messages for inspection.
- **Code**  Resolve event references to authorized transcript entries, label approximate matches and check the original session before offering reattachment.
- **Proposed change**  Keep transcript lookup usable without a summarizer and clearly separate inferred explanations from recorded messages and live session controls.
- **Native alternative**  Use the native session history or resume link when it resolves the exact run. Keep indexing for references across tools.
- **MCP**  Agent Transcripts can contain private instructions. Restrict any excerpt to a selected session with explicit access.
- **Risk**  A client may duplicate policy or show unconfirmed success.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/conversation/anchor_resolver.ex#L154-L173)**  The conversation resolver tries exact, causal and positional matches and leaves events without an exact match pending.

**Review checks**

- Confirm the intended recipient or decision, timing and content. Count omissions, duplicates and unwanted interruptions.
- When the exact message is missing, return nearby context marked approximate and prevent the summary from presenting it as an exact citation.

[Back to build order](README.md#build-order)

---

## BO-66

**Notification Rules** · `notification-rules` · `/devices` · Wave 3 · Impact rank 67

Choose which events reach each device and which ones stay quiet.

**Integration prerequisites**  [BO-16](area-09.md#bo-16)
**Direct dependents**  [BO-69](area-11.md#bo-69)

Decide which facts deserve an interruption before routing them to phones, desktops or other devices.

Evaluate project subscriptions, device preferences and quiet hours. Preview the eligible devices and the reason for each decision without sending anything. Agent listening modes belong to Message Delivery. Silencing phone alerts leaves the agent’s mode and unread messages unchanged.

**Earlier evidence**  Aiur’s notification-policy registry entry covers device alerts. It is marked planned and lists no implementation paths.

**Example**  Silence phone alerts for routine builds overnight while an agent still receives direct mentions.

**Skill guidance**  Evaluate recipients and suppression rules against a sample event.

C8 Commands & Decisions · device notification rules push phone watch · Registry [notification-policy](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/notification-policy.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/notification-policy.json) · [Device policy](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/components/notification-policy.json#L26-L39)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to preview which devices would be notified and explain each suppression using the recorded preferences.
- **Code**  Evaluate event, recipient, project, time and prior notifications consistently and return reasons without sending a message.
- **Proposed change**  Keep delivery with Push Relay and make any exception to quiet hours an explicit user setting.
- **Native alternative**  Prefer native notification preferences when they support the same quiet periods, audiences and priorities. Keep cross-channel routing only where needed.
- **MCP**  Changing who receives future information requires explicit audience and policy controls.
- **Risk**  Replay can repeat a side effect or wake the wrong agent.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/docs/research/aiur-mobile-and-platform/bucket-3-mobile-watch/MP-N5/tickets/MP-N5-C2-T02.md#L24-L37)**  The mobile plan specifies one alert per eligible device and a retraction referencing earlier notices when a decision closes.

**Review checks**

- Change phone quiet hours and confirm the intended device choices. Keep the agent’s listener settings and unread counts unchanged.
- Replay a decision after a restart, then resolve it and verify one alert and a matching retraction for eligible devices.

[Back to build order](README.md#build-order)
