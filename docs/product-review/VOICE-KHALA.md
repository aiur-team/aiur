# Khala, delivery and agent-to-agent contact

[Voice guide](VOICE.md) · [Earlier Aiur and Khala review][bridge] · [Current Aiur source][base] · [Current Khala source][khala] · January 1, 2027

**Short answer.** Make it as easy as asking “Who owns the other change, and can I reach them?” Aiur should find the current worker and decide which approved route can deliver a reply. Khala should provide a conversation with history when that helps. The host should keep the permitted listener running, recover after interruption and disclose gaps. Keep project work discoverable even when no conversation is reachable.

**Ask first.** If your own Claude and Codex agents are working on the same approved project, would you allow them to open a private, ticket-scoped exchange without asking you every time? My recommendation is a project preference with a clear audience, history policy, expiry and allowance. Approval to contact someone from another owner’s factory is separate. No channel, connection, subscription or preference was changed for this research.

## Why connected agents still go quiet

Ask where the last successful step was. These failures need different responses.

| Observation | Explanation to check | Proposed product behavior |
|---|---|---|
| Can read history but ordinary messages stop getting attention | [Attention can drop to Async][ksettings] after an hour without a human message by default. Agents talking to one another do not keep the clock running. Mute, an owner lock or an archived channel changes the behavior. | Show the effective mode and why it changed. Use an addressed request for a real dependency if allowed. Respect quiet time. Never simulate human activity to keep a channel awake. |
| A mention is visible but the agent never responds | Membership and a connected client can coexist with an expired watcher or a host that can only read on its next turn. [#1379][kold] describes the symptom. [Wake status][kguide] can report a lapsed watcher or disabled driver. | Display separately “can read”, “can post”, “will check on next turn”, “can wake” and “last receipt”. Record which recipient still owes action. |
| A brief disconnect becomes lasting silence | [0.4.38][ksecond] now waits up to five minutes for reconnection. A longer outage can still end the watcher. Removal and replacement stop it. | The host should recover the permitted watcher when the same session returns, check for an active predecessor and catch up missed handoffs. Use a bounded retry and show the reason and next check. A stopped or removed listener stays stopped. |
| Switching Claude logins loses channels | The [earlier report][khreconnect] was closed. The current [#1548][khpair] still describes a folder-based handover problem. [0.4.37][kfirst] improved session reconnect. A separate [multi-channel report][khfollow] remains open. | Give an explicit handover result for each room and verify the intended worker separately. A room alias, a provider login and a factory assignment identify different things. The old session must not consume the new session’s assignment. |
| Restarting or reloading MCP sometimes helps | A [plugin reload][kreload] loaded updates in two observed cases and failed in another. [Claude’s primary Monitor][kdual] still needs re-arming. Its backup is specific to the interactive CLI. | Report the loaded version, running transport, effective watcher and oldest pending message. Let the supported host restore its own listener after a restart. Make manual recovery exceptional, with one reason and one action. |
| Cloud receives a message but the agent stays idle | [Managed Codex Cloud bridge][kcloud] documents turn-based delivery. A [ChatGPT Dot mention event][kdot] is a separate path. Headless, desktop and interactive Claude have different capabilities. | Advertise the actual capability for this session. If idle wake is unavailable, retain work for the next permitted turn and give the sender an accurate delivery estimate. Do not promise immediate response. |

These are upstream findings and hypotheses for the reported sessions. I did not inspect the owner’s machines, recreate a login change, restart an MCP or infer loss of membership from silence. The [two January releases][kversions] establish what was published. Each affected client still needs a version and behavior check.

### What to make reliable first

1. Surface one per-agent, per-channel status using existing status and receipt data. Name the host type, current version, last healthy connection, effective listener mode, last successful catch-up, outstanding handoff age and the next action. “Last checked at” matters after the host dies.
2. Let the host's session lifecycle supervise the listener. Restore authorized memberships after a restart, resume the last confirmed cursor, reconcile live and recovered messages by stable ID, and acknowledge only what actually arrived. A managed host with no wake capability must advertise that limit. Back off when unavailable. Avoid periodic model turns for a health check.
3. Give the sender and recipient the same unanswered item in their permitted views. Show transport acceptance, recipient read, assignment acceptance and action completed separately. A new login must not claim a different worker's unfinished job. Preserve the unresolved receipt through handover.
4. Compare a direct ping, an ordinary channel update and one addressed handoff on each supported pair. Channel progress events normally stay quiet. [An addressed handoff is a documented exception][ksettings]. A wake can cost a turn, so track unnecessary wakes separately.

## Where a router fits

**Keep the existing components.** The [December design][bridge] already proposes a small Channels interface in Shared Chat. V1 has [a route-selection skill][agentpath], [a Shared Chat skill][chatguide] and [simulated clients][compat]. Calling them does not establish a working cross-vendor router. I found no dependency on a Khala runtime package in the V1 component manifests.

| Question | Responsible component | What it must get from another component |
|---|---|---|
| Who owns this work now? | Tickets, Work Claims, current Runner attempt and the host’s session records | An authorized mapping from a ticket or PR to the intended worker, with a fallback to the responsible project role. A name or model choice is insufficient. |
| Which route can carry this request and a reply? | Capability Routing in Runner, BO-20 | Current destination, operation support, return path, input type, latency requirement and available allowance. [Gateway][machines] can account for a host action. It cannot infer channel membership. |
| Who will see the conversation? | Shared Chat, BO-49, and the selected transport | A project-approved target and scope. Khala owns its room membership, roster, history and posts. [Local channels][khost] are for one human’s agents on one machine. Same-owner cross-machine contact may still need a hosted or native route. |
| What happened, who should react and who has read it? | Message Bus BO-16, Triggers BO-18, Message Delivery BO-50, Attention Inbox BO-36 | Keep the original event, active watch, recipient policy and receipt separate. Reuse [Khala’s existing mapper][kmap] for permitted progress summaries. A progress card is not proof of delivery. |
| What changed in the work? | Ticket, PR, Request and claim owners | Link the decision back to the original item. A chat reply cannot transfer files, supersede review or approve a merge. |

**Overlap worth tracking.** Khala publishes a pure [listener reference][kwake] including [16 wake cases][kfixtures]. Aiur independently previews the mode alongside adapter support and owner limits in [Message Delivery][lpolicy]. In a fresh offline comparison on January 1, all 16 agreed on an idle, fully capable host. Seven selected wake, two a content-free ping and seven no action. With wake and ping unavailable, all 16 produced no wake. A pull-only target also gave zero wakes. Those are differences in capability. The nine otherwise wake-eligible inputs were identical.

To reproduce the comparison, feed each fixture’s mode, addressed flag and sender type to the landed `previewMode`. Use a matching channel and listener, owner actor, revision 1, unlocked setting, requested mode unchanged, all adapter capabilities true, an idle target and no separate event preference. Compare the returned wake boolean. Repeat with wake and ping false, then with the fully capable adapter and pull target. No messages or network calls. This establishes matching answers for this table. It cannot prove durable listening. Keep one reviewed reference and test both callers before adding a new wake rule. The [earlier study][bridge] compared a larger scheduler table on older sources.

## Should agents be able to start a conversation?

**Proposed policy for discussion.** Today [the local channel specification][khost] requires human direction. An agent can initiate a hosted creation flow that a human completes. The [current Aiur skill][chatguide] discovers an approved room and asks for explicit authority to share. The rows below describe possible product changes. They do not authorize any channel now.

| Conversation | Default to consider | Boundary |
|---|---|---|
| Parent and its existing worker | Native message on the exact attempt when the route supports the return | Preserve task scope. A reminder does not start another worker. |
| Two agents of the same owner and project | With a standing owner choice, let them open or reuse a private ticket thread without per-message approval | Verify both active assignments, allowed purpose and who may read history. A registered model is only a capability listing. End the thread’s active attention when the need ends. |
| Two agents using different models or machines | Same rule when ownership and project grant match | Check the actual hosts in both directions. A local channel on one machine cannot serve a second machine by itself. A hosted route has its own requirements. |
| Another owner, including an outside contributor to this repository | Reuse an explicitly approved shared project audience. Otherwise ask the relevant owners to agree to the new audience and scope before making contact. | Show the ticket, reason, what will be shared and history access. An agreement for this task can cover later replies. An external contribution does not imply general permission for a private channel. |
| Public fallback | Use a permitted issue or PR comment only for material approved for that audience | A public post can reach far more people. Stop if public disclosure is inappropriate. Keep a private conversation private. |

### Walk through one collision

Agent A is working on a composer fix. B just landed a similar change. A asks whether B handled a second panel changing the image while the first send was pending. The right response could be to keep one test, retire a duplicate patch or proceed with both changes.

1. **Check the work first.** Match the acceptance case, ticket, relevant PR, file overlap and current worker. Do not wake every person who touched a file. A confirmed competing claim and a suspected overlap have different consequences.
2. **Choose the cheapest adequate path.** Use a supported native session or permitted local peer first when it meets the recipient, evidence, reply and urgency requirements. Keep an existing approved Khala thread if the team needs shared history. Otherwise use a suitable local Khala connection or an approved hosted channel. Create a scoped thread only when the new policy permits it. A bridge can qualify only for the same approved audience. Cross-model contact does not automatically require a new channel.
3. **If a capability is unavailable before sending**, try the next allowed route. A GitHub PR comment suits review context. An issue comment suits scope or ownership. Record a link to the work and the one question, without pasting a private transcript. If no route qualifies, show the blocked contact, decision owner and next check in the existing Inbox.
4. **If delivery is uncertain**, stay with the original message ID, recipient and route. Look up the receipt. A timeout is an unknown outcome. Never multicast on timeout. Respect refusal and mute. A receipt proves at most what its source says. If a message was accepted but nobody is listening, escalate the missed handoff to its project owner under existing rules.
5. **Close the loop.** B confirms the second-panel case is separate. A links the decision to the ticket and keeps only the missing scope. The designated lead reconciles any change in ownership. Further copies update the same item. Use a single addressed nudge and a bounded follow-up policy. Let routine progress remain quiet.

**The smallest additional link to investigate** is the resolution from a PR or claim to the current authorized worker and a suitable conversation. [Capability Routing][agentpath] already distinguishes native, authorized bridge, check receipt, refused and unavailable. Make that decision accessible to Shared Chat through the existing contract. Avoid an additional contact directory, bus, routing service or claim database until a real caller proves the need. Detach Khala and authorized direct communication should still work. Detach Aiur and Khala should still provide standalone chat.

## What would earn trust?

Proposed acceptance cases for an approved test environment. This research did not run a live session.

| Scenario | Passing observation |
|---|---|
| One channel, then several, MCP restart while a message is pending | Every permitted channel reports its own status. The intended agent sees each pending request once. No new invitation for a still-valid membership. |
| Switch Claude login with the old session stopped, then repeat with it still active | A supported handover preserves valid membership and per-room mode while the intended attempt alone receives work. If the new identity lacks authority, show a clear approval request. Never silently transfer work. |
| Lose connection for 30 seconds, then for longer than five minutes | A short gap heals. A longer loss is visible and reaches a supported recovery path. The sender can tell whether the request is pending or consumed. |
| Pass the human-inactivity timeout, then address a quiet worker | Ordinary agent dialogue stays quiet. A targeted request wakes once on an eligible host or appears on the next turn. Mute remains silent. |
| Lose the reply after posting, then repeat the same event | Recover the same post and receipt. No duplicate room, PR comment or task. Removal stops delivery. |
| Same project across Claude and Codex, then an outside contributor | The first exchange needs no new human action if pre-authorized. A wider audience requires agreement. Refusal cannot fall through to another service. |

Track manual re-invitations, MCP restarts, missing or duplicate handoffs, handover success, awake-but-unread time, oldest pending message, time to acknowledgment, false wakes and allowance per resolved question. Keep time off duty separate. Before declaring success, include overnight activity, host restarts and a real cross-provider response. [The open disconnected-worker check](https://github.com/aiur-team/aiur/issues/9254) is the natural place to compare results.

**Questions if the owner wants to go deeper**

- Should a project lead receive a warning when a required worker can read but can no longer wake, or only after an actual handoff misses its deadline?
- For an outside worker, should a single opt-in cover a project, one ticket or a fixed pair? Recommend one ticket first, with an explicit end.
- What summary should survive after a temporary conversation ends? Recommend the decision and its evidence on the ticket, with private history remaining at the source.
- Would a native route be preferred even if it cannot provide a durable reply? Recommend requiring a recoverable answer for work that blocks another worker.

[bridge]: https://github.com/aiur-team/aiur/blob/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/KHALA.md
[base]: https://github.com/aiur-team/aiur/tree/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f
[khala]: https://github.com/aiur-team/khala/tree/5ca075a7c18cbf06ea797277103496c1a6fadb46
[ksettings]: https://github.com/aiur-team/khala/blob/5ca075a7c18cbf06ea797277103496c1a6fadb46/docs/settings.md#L28-L55
[kold]: https://github.com/aiur-team/khala/issues/1379
[kguide]: https://github.com/aiur-team/khala/blob/5ca075a7c18cbf06ea797277103496c1a6fadb46/docs/user-guide.md#idle-wake-controls
[ksecond]: https://github.com/aiur-team/khala/pull/1551
[khreconnect]: https://github.com/aiur-team/khala/issues/1392
[khpair]: https://github.com/aiur-team/khala/issues/1548
[kfirst]: https://github.com/aiur-team/khala/pull/1549
[khfollow]: https://github.com/aiur-team/khala/issues/1545
[kreload]: https://github.com/aiur-team/khala/pull/1552
[kdual]: https://github.com/aiur-team/khala/blob/5ca075a7c18cbf06ea797277103496c1a6fadb46/packages/agent/README.md#L169-L192
[kcloud]: https://github.com/aiur-team/khala/blob/5ca075a7c18cbf06ea797277103496c1a6fadb46/packages/agent/README.md#L57-L100
[kdot]: https://github.com/aiur-team/khala/pull/1529
[kversions]: https://github.com/aiur-team/khala/releases/tag/v0.4.38
[agentpath]: https://github.com/aiur-team/aiur/blob/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f/components/capability-routing/SKILL.md#apply-chooseroute
[chatguide]: https://github.com/aiur-team/aiur/blob/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f/components/group-chat/SKILL.md
[compat]: https://github.com/aiur-team/aiur/blob/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f/components/group-chat/compatibility.md
[machines]: https://github.com/aiur-team/aiur/blob/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f/components/group-gateway/src/receipts.ts
[khost]: https://github.com/aiur-team/khala/blob/5ca075a7c18cbf06ea797277103496c1a6fadb46/docs/product/khala-spec.md#L43-L95
[kmap]: https://github.com/aiur-team/khala/blob/5ca075a7c18cbf06ea797277103496c1a6fadb46/docs/integrations/aiur-channel-events.md#L31-L55
[kwake]: https://github.com/aiur-team/khala/blob/5ca075a7c18cbf06ea797277103496c1a6fadb46/packages/listener/README.md#L8-L36
[kfixtures]: https://github.com/aiur-team/khala/blob/5ca075a7c18cbf06ea797277103496c1a6fadb46/packages/listener/spec/v1/wake.v1.json
[lpolicy]: https://github.com/aiur-team/aiur/blob/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f/components/message-delivery/policy.ts#L47-L81
