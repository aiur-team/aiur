# Khala and Aiur

[Shared Chat](../components/BO-49.md) · [Message Delivery](../components/BO-50.md) · [Message Bus](../components/BO-16.md) · [Provider routes](../launch/PROVIDERS.md) · [Offline comparison](#reproduce-the-review)

<!-- #region public -->
**Keep Khala a separate product. Give Aiur a small Channels interface inside Shared Chat.** A team can save a group of people and agents, send a selected event to that group and control when each member is notified. The same group can be useful in a terminal, the dashboard or an embedded game editor.

**Design review · 18 December 2026** · [Khala source](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/README.md) and [Aiur baseline](https://github.com/aiur-team/aiur/blob/83c57df892107d8b22378671377f2c8f98a80121/V1.md). Existing behavior is labeled below. New interfaces, package moves and self-host support are proposals. No extra top-level component or mandatory service is needed for the first experiment.

## One event, three decisions

A game creator wants the build engineer and two agents to see when a preview is ready. Only the reviewer needs to act. The creator selects the existing *Preview review* channel once. A later CI result can produce one quiet status card. A separate, authorized handoff can ask the reviewer to test the controls.

| Question | Decision | What it prevents |
| --- | --- | --- |
| What happened? | Message Bus publishes the build fact. Triggers matches the approved project and event kind. | A GitHub event cannot automatically become a chat post or worker launch. |
| Who may see it? | Channels resolves the saved target and permitted fields. The destination enforces access. | A broad room cannot become a private group by mentioning only two members. |
| Who needs attention? | Message Delivery checks the specific agent's listener. Notification Rules checks whether a Request may still reach a person’s device. The OS controls interruptions. | A build update can reach the timeline without spending tokens on every agent. |

An **event** can update a view. A **message** can invite a reply. A **handoff** asks a particular worker to take responsibility. The worker has to accept it. A chat verdict cannot approve a merge, claim a ticket or answer a Request without the corresponding authority.

## Where the pieces belong

| Existing piece | Proposed owner or consumer | What moves |
| --- | --- | --- |
| [Channel IDs, roster and history](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/contracts/src/messaging/channels.ts#L11-L93) | Shared Chat · BO-49 | Give Aiur a small Channels interface. Khala stays authoritative for its rooms, identities, grants, membership and history. |
| [Aiur event mapper](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/contracts/src/m1/from-aiur.ts#L53-L164) | Message Bus · BO-16 and Triggers · BO-18 | Keep selection and disclosure policy in Aiur. Reuse Khala's existing mapper and receiving client at the boundary. |
| [Modes and scheduling fixtures](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/listener/README.md) | Message Delivery · BO-50 | Consume the existing rules in Aiur. Let Khala test Aiur's optional preview and receipt behavior against the same fixtures. |
| [Provider setup and wake hooks](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/agent/README.md#L5-L39) | Capability Routing · BO-20 and Agent Runner · BO-01 | Compare supported operations per host and version. Khala owns joining an existing session. Runner owns execution. Neither needs to launch the other. |
| [Chat controls](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/apps/web/src/ui/conversation/index.ts) and [event card](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/apps/web/src/features/timeline/ChannelEventPill.tsx) | UI Kit · BO-47, Build UI · BO-58, Chat · BO-60 | Try one read-only card first. Share rendering and accessibility. Keep session and channel controllers separate. |
| [Mentions and personal settings](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/docs/settings.md#L19-L43) | Attention Inbox · BO-36 and Notification Rules · BO-66 | Link to unread items via source cursors. Preview device alerts independently of agent wake. Viewing an inbox must not mark a worker's message consumed. |
| [Requests](https://github.com/aiur-team/aiur/blob/83c57df892107d8b22378671377f2c8f98a80121/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-15.md), claims and review | Request · BO-15, Work Claims · BO-03, Review Policy · BO-14 | Keep the decision with its owner. A person may follow an authorized link from Khala. Chat text and event labels grant no authority. |
| [Encrypted messaging](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/messaging/src/channels/README.md) and hosting | Khala | Keep client keys, storage, signup, device recovery, permissions, moderation, operations and any paid service in Khala. |

The dependency test is simple. Remove Khala and an authorized local recipient group can still receive a bus summary through an existing direct transport. Remove Aiur and Khala must still chat, listen and recover history. Neither product installs the other to parse a message.

## Channels as a subcomponent

See the [cross-gateway example](GATEWAY-STUDY.md#discuss-work-across-gateways) for hosted creation limits, local rooms, a reviewer joining without a claim and an approved decision that survives loss of chat history.

**First design** · A separately importable `channels` entry in the proposed `group-chat` package. Use TypeScript for identity, validation and deterministic decisions. Keep configuration with the calling project. An agent can suggest a destination. Code enforces the chosen audience. No channel daemon, subscriber database or second directory of Khala members.

| Target | Saved by the project | Enforced at delivery |
| --- | --- | --- |
| A fixed group | Stable references to approved humans and agents, a revision and removal policy. | Resolve each identity in its correct account and host. Use a transport that enforces the allowed set or send individually. Never silently expand it. |
| A live Khala channel | Connection reference, stable room ID and an explicit grant to share with the room under its membership and history policy. | Khala checks membership and posting rights. New approved readers may gain access under that policy. Use only for content cleared for this audience. |

**A fixed group is useful without a chat server.** If a project already has authorized endpoints, the group can route one summary to those endpoints. Each endpoint owns its own history and receipt. This gives no common transcript. Use Khala when participants need shared discussion, history, membership changes or encrypted multi-device delivery.

**A room revision alone cannot freeze membership.** The [current contract](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/contracts/src/messaging/channels.ts#L70-L93) exposes a revision and a send operation. It does not establish an atomic send conditioned on an exact roster. If policy requires exactly three readers, refuse an ordinary room post unless that restriction can be enforced, including later history access.

### Minimal interface

Use the same resolver for a terminal preview, a dashboard and a consuming agent. This is a proposed interface, independent of any Khala SDK.

- `resolve(target, actor, project)` returns a fixed set of authorized recipient references or a live room binding with its history policy. An unavailable directory yields an unknown result. No guess from display names.
- `preview(event, binding, rule)` returns the permitted summary, intended route, attention effect and any omissions. It performs no writes. Use an allowlist for structured fields and their values.
- Keep the actual send on the existing transport. Check current authority again. Report each result as accepted with a receipt, denied with a reason, or uncertain with a lookup reference. Explicitly mark recipients omitted before submission. A successful preview is never a bearer credential.

For example, removing a contractor after preview invalidates the fixed group. A later retry must preserve any prior receipt for the remaining engineer. If a revoked recipient already received a copy, report that fact. No transport can make that copy disappear.

### Example rule

Illustrative input to an existing Trigger. The following is a proposal, with no new supported configuration keys. Default forwarding is off.

```yaml
source: games/arena
on: ci.failed
target: preview-review
audience: approved-room
fields: [status, ticket]
attention: quiet
```

Resolve the alias in the project to one authorized destination. Reject ambiguous names, wrong accounts, expired grants and unsupported fields before sending. The trigger references an existing source and destination. No invitation URLs, provider secrets, keys or message bodies belong in this rule.

1. **Preview without sending.** Show the source, destination, audience type, permitted fields, intended recipients where authorized and any blocked routes. A preview grants nothing.
2. **Recheck at submission.** Use the source identity, rule revision, target binding and current permissions. A changed fixed audience requires a fresh decision. An ordinary room post needs a grant valid for its actual history policy.
3. **Record only evidence.** Reuse a caller-owned receipt per destination or direct recipient. Distinguish known rejection, confirmed acceptance and unknown outcome. Reconcile uncertainty before retry. Preserve partial success and never resend to everyone after one failed delivery.
4. **Keep attention separate.** Use an explicit, separately authorized handoff for work. A group, mention, subscription or listener setting cannot grant access, approve a Command or start an agent.

## Sending Message Bus events

**Available now** · Khala's [event tool](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/agent/src/events/emit.ts#L10-L30) accepts either an Aiur record or a structured event. A joined agent can forward a permitted summary. The [integration guide](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/docs/integrations/aiur-channel-events.md#L70-L82) gives the input format. The [Cloud bridge](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/agent/README.md#L69-L82) also exposes `cloud event`. This does not establish a background subscription.

**Proposed first integration** · Allow a joined sender to post one preselected, redacted CI failure. Prefer that route over adding a bot or storing a second Matrix device. If nobody can send, leave the event pending at its source. Revisit an unattended Khala-owned sender only if measured missed deliveries justify operating it.

The [V0 bus](https://github.com/aiur-team/aiur/blob/83c57df892107d8b22378671377f2c8f98a80121/website/docs-app/concepts/message-bus.md#what-survives-a-restart) publishes live CI and PR events without replay. Reconcile from the source after a gap. For V1, use a retained BO-16 fact where replay is required. Scope cursors by source and topic. Never copy the entire journal or send every bus topic to chat.

### Two failures to catch

- **Duplicate identity.** Two repositories with ticket 42, the same head and failed CI produced the same key, `ci:42:failed:a123456`. One [in-memory filter](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/agent/src/events/receive.ts#L19-L27) suppressed the second result. A fresh filter allowed the first result again. This is a local counterexample, not a measurement of remote loss.
- **Disclosure.** The mapper omitted the fixture's failure excerpt and CI message but retained the first check name. A separate `agent.blocked` record carried its message text into the summary. Never treat a successful mapping as permission to publish those fields.

For a sanctioned bridge, pass only fields approved for the destination. Derive a bounded opaque key from stable origin, repository, topic, event identity, destination and logical forwarding action. Bind the permitted payload digest and audience revision to the receipt. A new configuration revision alone cannot authorize a repeat of an earlier send.

Use the existing structured event input when an unqualified mapper key would collide. Preserve the [4 KiB event and 200-byte key bounds](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/contracts/src/m1/channel-event.ts). Recheck redaction on the final encoded event, including source, URL and subject. Reject loops back to the originating channel. A retry must recover the accepted transaction or stay uncertain.

## One listener contract

[Check the actual host pair in both directions](../launch/CLOUD.md#who-can-message-whom). Prefer an eligible direct route for a private conversation. Use Khala for an approved channel or missing transport within the same authority. Subscription-only use needs neither a developer key nor a Khala host. [Event replay](../launch/CLOUD.md#event-delivery) must survive an unreachable chat service.


Start with [Khala's listener reference](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/listener/src/modes.ts#L1-L28) and Aiur's [existing conformance cases](https://github.com/aiur-team/aiur/blob/83c57df892107d8b22378671377f2c8f98a80121/src/test/aiur/listener/conformance_test.exs#L10-L77). Keep the reference and its language-neutral fixtures in Khala for now. Aiur owns the decision about a particular worker and its delivery evidence.

| Mode | Ordinary conversation | Idle wake eligibility on a capable host |
| --- | --- | --- |
| Steer | Deliver at the next supported point, including a tool boundary. Do not abort a tool to simulate delivery. | Eligible messages from either a human or an agent. |
| Sync · default | Wait for an appropriate turn boundary. | Human messages and agent messages naming this agent. |
| Async | Leave bodies for explicit read. | An addressed message can trigger a content-free nudge. |
| Mute | No automatic delivery. An authorized reader may still read. | Never, including direct mentions. |

**The rule computes eligibility.** A recipient also needs an available listener and supported host operation. A sleeping managed Codex Cloud thread cannot be woken by the Cloud bridge. Preserve the unread message. Acknowledging a post, reading it, consuming it in one turn and accepting a task are distinct observations.

### Who controls attention

- Keep per-channel, per-agent choices. Show requested and effective mode, reason, revision and backlog behavior. The owner can override. In hosted Khala the owner can lock the choice. An agent may lower its own attention within those rules. Never take an instruction inside a shared channel as authorization to raise attention.
- [Khala's settings](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/docs/settings.md#L39-L55) describe owner requests made in the agent's own conversation. Khala cannot authenticate that conversation. For Aiur-controlled increases require existing verified authority. Keep self-adjustment opt-in for Aiur. Preserve an explicit hold regardless of mode.
- [Archiving or delegating to another reader](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/agent/src/mode.ts#L17-L44) can quiet the parent listener. Restore the stored preference separately from deciding whether old messages are eligible. Show skipped items explicitly. Do not replay a burst on unmute.
- **Documentation conflict.** The settings page describes a one-hour listener timeout. [The implementation](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/contracts/src/m1/listening-mode.ts#L11-L15) defaults to Off and [the test](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/agent/src/client-impl.test.ts#L742-L767) checks that only human activity resets the opted-in inactivity timer. Read the effective setting. Keep timeout opt-in and correct Khala's guide before adopting the rule elsewhere.

### Provider and message exceptions

Ordinary progress events stay quiet even on Steer. A [handoff addressed to this agent](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/agent/src/events/receive.ts#L6-L48) can act like a direct mention. Another agent's `@agents` or `@channel` does not count as addressing every agent. Steer can still wake on an ordinary message. A human group mention can qualify on Async.

The current receiver can treat an unknown sender as human for group mentions and an unknown mode as Steer. For a new Aiur bridge, preserve unread data and decline automatic wakes until sender and mode are resolved. Keep those stricter decisions at the boundary and test them explicitly.

Reuse [Khala's provider integrations](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/agent/README.md#L5-L39) for join, read, message and wake. The [claude.ai connector and Claude Code on the web plugin](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/agent/docs/install-claude-ai.md) have different hosts. Check join, posting, consumption and idle wake individually. A running Claude app server supplies no such evidence.

**What can be shared across provider wrappers?** Start with per-operation evidence keyed by host, client version, account and session. A connector can report supported, unavailable or unknown along with the observation time. Invalidate evidence on reconnect, upgrade or account switch. Leave sign-in, hook installation, message polling and provider-specific prompts in their current owners.

| Host | Check before advertising automatic delivery |
| --- | --- |
| Codex CLI and interactive Claude Code | [Hook approval and plugin activation](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/docs/settings.md#L57-L59). Steer may effectively behave as Sync. |
| Antigravity CLI | [Per-session registration](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/agent/README.md#L15-L20). Recheck after restart. A model available through OpenRouter implies no chat hooks. |
| Managed Codex Cloud | [Cloud bridge](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/agent/README.md#L33-L40). Show the next active read opportunity. Installing the CLI inside an executor cannot wake its parent chat. |

### What matched

The [Aiur snapshot](https://github.com/aiur-team/aiur/blob/83c57df892107d8b22378671377f2c8f98a80121/src/priv/listener_spec/CHECKSUM) pins an earlier Khala commit. The offline review verified both manifests and compared rows by input. All 16 wake rows matched. All 1,024 shared scheduler cases matched. Current Khala has another 512 Qwen cases. Both manifests call themselves **1.0.0** despite different contents.

Pin a reviewed digest with the package version. On an upgrade, compare existing cases, classify new ones and require an explicit reason for product-specific exceptions. The comparison covers the tables and Khala reference functions. It does not establish live harness parity, delivery latency or the old Aiur runner's handling of every hook.

The [workspace manifest](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/listener/package.json) is private. A [packaging script](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/listener/scripts/pack.mjs) targets `khala-listener`. Public npm metadata returned 404 during this review. Start with the existing pinned fixtures. Do not require an unpublished package or a Node sidecar in other languages.

## A reusable chat view

**First reuse candidate** · A read-only event card that fits a chat timeline, an Aiur build row or a game editor. Start with [Khala's existing card](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/apps/web/src/features/timeline/ChannelEventPill.tsx). Its host supplies an authorized summary, status, verified sender label, time and optional approved link. Make the presentation portable before extracting a complete chat application.

| Layer | Keep or share | Smallest disproof |
| --- | --- | --- |
| Visual system · BO-47 | Khala [already pins Aiur CSS](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/apps/web/package.json#L55-L68). Compare the existing [Aiur Style](https://github.com/aiur-team/aiur/blob/83c57df892107d8b22378671377f2c8f98a80121/packages/aiur-style/README.md) on one control. Preserve local colors and scoped themes. | A changed focus order, lost contrast or leaked host styles blocks replacement. |
| Status card · BO-49 and BO-58 | Share the display inputs first. Compare the existing React card with an Aiur host rendering the same inputs. Keep a small renderer in each host if sharing forces a framework install. | A clean consumer should render without authentication, a network request or Matrix. Verify long names, text direction and keyboard navigation on a phone. |
| Timeline · BO-49 | Try a separate read-only Khala view package with an injected page source and disposer. Keep decrypt, verified attribution, receipts and revocation in Khala's [timeline owner](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/apps/web/src/features/timeline/README.md). | Change account mid-page. Old results, attachments and listeners must disappear. A forged approval remains plain text. |
| Chat composer · BO-60 | Compare [Aiur Conversation](https://github.com/aiur-team/aiur/blob/83c57df892107d8b22378671377f2c8f98a80121/packages/aiur-conversation/README.md) with [Khala controls](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/apps/web/src/ui/conversation/index.ts). Share draft and focus behavior only where both products agree. | Reject a stale acknowledgement after editing a draft. A channel composer cannot inherit worker controls or Command authority. |

Khala's private web exports are source entry points. Prove installation in an unrelated project before promising a published UI component. Preserve the [Apache license](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/LICENSE), [NOTICE](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/NOTICE) and any asset-specific terms for code that actually moves. Prefer the existing owner's artifact and avoid a copied second implementation.

## Hosting and encryption

**Recommendation** · Offer a documented self-hosted Khala stack alongside managed hosting. Reuse the existing Matrix encryption clients. Keep identities, room history, encrypted transport, key recovery and database operations with Khala. Aiur should only need a destination and an authorized sender.

| Deployment | What exists | Limits or next proof |
| --- | --- | --- |
| Local | One user on one computer. A [loopback helper and local log](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/docs/product/khala-spec.md#L43-L63) support the user's agents without hosted sign-in. | [Owner-only files](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/agent/src/local/store.ts#L172-L179) provide local access control. This mode does not provide encrypted multi-host messaging or at-rest encryption. |
| Managed | [Encrypted private Matrix rooms](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/apps/web/src/composition/human/matrix-browser.ts#L508-L519) and [agent-side client crypto](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/packages/agent/src/matrix/session.ts#L249-L265) are already present. | Devices and connectors that decrypt messages are trusted endpoints. A model provider sees content passed to its agent. Metadata such as membership and timing needs its own privacy review. |
| Operator hosted | [Synapse and PostgreSQL](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/infra/messaging/compose.yaml#L3-L45), [development stack](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/infra/local/README.md#L13-L22), browser, control and identity integration provide a starting point. | A standalone production distribution remains unverified. Prove a separate origin, sign-in, control storage, invitation, recovery, upgrade and rollback. A homeserver alone does not replace [Khala control storage](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/apps/control/src/runtime/control-store.ts#L1-L10). |

**History is a disclosure decision.** An approved device can [share earlier room history with a newly added agent](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/tests/integration/human/device-history.spec.ts#L42-L84). Revoking future access cannot erase copies already read. Before adding a worker, preview history exposure. Use a separate room with an appropriate policy or direct delivery when the existing room is too broad.

For a self-host trial, use two independent devices and a synthetic message. Verify intended recipients can decrypt, an unauthorized client cannot, the relay lacks message plaintext, and device loss and removal follow the stated policy. Test [database restoration and client recovery](https://github.com/aiur-team/khala/blob/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2/docs/operations/backend.md#L1-L16) separately. Do not infer a full-system security guarantee from a single marker check.

**Commercial option** · Charge for operating the service, including provisioning, upgrades, managed backups and support. Keep the interoperable client, export path and encryption available to self-hosters. This is a positioning suggestion. No pricing, entitlement or product launch is assumed.

## Upgrade sequence

One primary component at a time. Use Khala as an independent consumer when that component comes up. These are proposed checks for the existing scopes. A missing implementation or packaging change requires its own reviewed scope. No new dependency blocks the Runner or Request pilot.

1. **BO-50 · #9251–9254.** Compare the pinned listener reference. Feed the same settings into Aiur's preview and Khala's current decision in a test checkout. Classify supported, unavailable and unknown operations. Preserve owner locks, self-demotion and channel-specific backlog rules. A quiet channel must stay quiet after a retry.
2. **BO-49 · #9247–9250.** Try Channels with one fixed group and one Khala room. Show a dry run, duplicate names, revoked membership, changed history scope, lost acknowledgement and a late page after sign-out. Keep the current Khala client as the rollback. A second consumer without chat is required before a standalone package split.
3. **BO-16 and BO-18 · #9120–9123 and #9127–9129.** Replay two repositories with the same ticket number and SHA. Produce two correctly scoped cards. Retry one send after losing acknowledgement. Require no duplicate, no private marker and zero automatic agent wakes. A failed reconciliation must remain visible.
4. **BO-47, BO-58 and BO-60 · #9239–9242, #9279–9282 and #9286–9288.** Compare one read-only card in Khala and Aiur. Test the timeline separately. Keep the simpler implementation if a shared import increases bundle size or setup without improving verified delivery or removal of duplicate logic.
5. **Khala release owner.** Trial one operator-controlled deployment with the same clients. Test an old supported release against the candidate. Switch one optional integration at a time and retain a path back to the previous version without migrating rooms, keys or history.

**Component Tests · BO-77.** Keep the shared input fixtures with their owner. Run the candidate against the previous release offline. Use synthetic recipients and assertions for both denied and accepted routes. A passing fixture cannot certify a live provider.

**Stop conditions** · Any extra wake, unintended reader, duplicated effect, lost acknowledgement presented as success, or new mandatory Aiur dependency in Khala's core fails the trial. For equal correctness, measure time to verified receipt, manual actions, tokens per accepted handoff, bytes shipped and setup time. No speed or cost improvement has been measured here.
<!-- #endregion public -->

## Reproduce the review

[Offline probe](khala-probe.mts) · [Recorded results](khala-results.json) · [Pinned Khala source](https://github.com/aiur-team/khala/tree/e502a8486a52f4d90f9eeb36a721e0ad9515a9b2)

Optional historical reproduction from the [publication checkout](https://github.com/aiur-team/aiur/tree/b3200befeb4a3c602ab83b6c0fa8295334922ffe) with Node 24, installed website development tools (esbuild 0.25.12 here) and a trusted, clean checkout of the linked Khala revision. The probe runs the actual Khala mapping, receipt-filter and listener functions offline. No provider, channel, live delivery or hosted deployment is exercised.

```sh
I=docs/research/2026-12-15-aiur-v1-component-review/implementation
node "$I/integration/khala-probe.mts" /path/to/khala > /tmp/khala-observed.json
diff -u "$I/integration/khala-results.json" /tmp/khala-observed.json
```

The probe checked 63 manifest entries per snapshot, compared 16 wake cases and the scheduler intersections, and applied 15 upstream mapping fixtures. Fourteen produced silent events and one was skipped. It used two synthetic repositories for the collision and synthetic labels for the field-retention check. It compares behavior against a pinned version. Revisit expectations on upstream change.
