[Study index](README.md) · Round 2 · 9 briefs · Research draft, 15 December 2026

# Which messages need a wakeup?

**BO-50 Message Delivery leads this study.** A provider delivers a message but loses the acknowledgement during an account change. Should Khala resend it?

**Return one shared result.** A receipt timeline from event to inbox, notification and acknowledgement. Separate unknown delivery, unread status and an unresolved human decision.

**Compare** · [Gas Town](alternatives.md#town) · [Agent Orchestrator](alternatives.md#ao) · [OpenInspect](alternatives.md#inspect)

The first method is primary. Other methods are checks. Peers share a question. Only the integration plan sets build prerequisites. The observations below describe the cited snapshots. The checks are proposed, and availability and performance remain unverified.

| Brief | Component | Lead method |
| --- | --- | --- |
| [BO-16](#bo-16) | Message Bus | Compare Gas City & Beads |
| [BO-17](#bo-17) | Repository Events | Trace existing behavior |
| [BO-18](#bo-18) | Triggers | Compare Gas City & Beads |
| [BO-35](#bo-35) | Incident Alerts | Trace existing behavior |
| [BO-36](#bo-36) | Attention Inbox | Define fresh scope |
| [BO-49](#bo-49) | Shared Chat | Trace existing behavior |
| [BO-50](#bo-50) | Message Delivery | Settle interfaces |
| [BO-51](#bo-51) | Agent Transcripts | Trace existing behavior |
| [BO-66](#bo-66) | Notification Rules | Define fresh scope |

## BO-16

**Message Bus** · Compare Gas City & Beads · Settle interfaces

Which facts need replay and which may expire? Trace one subscription through a restart without inventing a second chat history.

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/events.ex#L13-L31) · The event facade delegated publication to Publisher and subscription and removal to Exchange.

**Failure to test** · Reconnect to a retained stream and a live topic and verify only the retained events replay without waking a worker.

**Direct alternative** · Use native event streams where ordering and replay survive disconnects. Retain a common adapter only for cross-provider consumption.

**Peers** · [BO-17](round-2-deliver.md#bo-17), [BO-18](round-2-deliver.md#bo-18), [BO-49](round-2-deliver.md#bo-49), [BO-50](round-2-deliver.md#bo-50)

**Compare** · [Gas City](alternatives.md#city) · [Superplane](alternatives.md#superplane)

## BO-17

**Repository Events** · Trace existing behavior · Settle interfaces

Feed a comment by webhook and catch-up read in reverse order. Can an old comment avoid a duplicate wake while a new edit gets through?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/events/github_webhook/triples.ex#L73-L83) · The webhook handler converted an issue comment into the poller format and computed a versioned deduplication key.

**Failure to test** · Deliver a comment through both paths and then edit it once, expecting two distinct events and zero agent calls.

**Direct alternative** · Prefer a provider’s subscription and catch-up feed when reconnect tests show neither missed changes nor repeated actions.

**Peers** · [BO-02](round-1-claim.md#bo-02), [BO-16](round-2-deliver.md#bo-16), [BO-18](round-2-deliver.md#bo-18)

**Compare** · [Agent Orchestrator](alternatives.md#ao) · [Superplane](alternatives.md#superplane)

**Prior skills** · [pr-monitor](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/pr-monitor/SKILL.md)

## BO-18

**Triggers** · Compare Gas City & Beads · Settle interfaces

Two machines observe the same timer and event. Which component elects a single action, and where is retry exhaustion recorded?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/agent_triggers.ex#L61-L76) · The trigger service checked leadership before handling scheduled work and selected events only from its configured topics.

**Failure to test** · Deliver one event twice while a timer requests the same job and verify only one worker acquires it.

**Direct alternative** · Let a native trigger launch a permitted action if redelivery produces no duplicate. Keep a fallback for unsupported event sources.

**Peers** · [BO-16](round-2-deliver.md#bo-16), [BO-17](round-2-deliver.md#bo-17), [BO-09](round-2-work.md#bo-09), [BO-19](round-2-work.md#bo-19)

**Compare** · [Gas City](alternatives.md#city) · [Superplane](alternatives.md#superplane)

**Prior skills** · [pr-monitor](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/pr-monitor/SKILL.md)

## BO-35

**Incident Alerts** · Trace existing behavior · Compare Gas City & Beads

Replay a burst of failed wakes followed by recovery. How many distinct incidents, notifications and actions should remain?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/alert_ledger.ex#L293-L304) · AlertLedger retains the latest active entry by attention key and removes it on a matching resolution.

**Failure to test** · Replay identical failures across two repositories, then recover just one. Keep two incident histories and issue only one recovery notice.

**Direct alternative** · Delegate grouping to the alert provider when a replay produces one incident and one recovery, including across disconnected listeners.

**Peers** · [BO-16](round-2-deliver.md#bo-16), [BO-18](round-2-deliver.md#bo-18), [BO-36](round-2-deliver.md#bo-36)

**Compare** · [Superplane](alternatives.md#superplane) · [Gas City](alternatives.md#city)

## BO-36

**Attention Inbox** · Define fresh scope · Settle interfaces

Can an unread chat, an unresolved decision and a cleared incident share a view without sharing their source of truth?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/executor_wake_inbox.ex#L33-L49) · The wake inbox projects an attention event and only enqueues it when the receiving server is running.

**Failure to test** · Stop the Executor before a case arrives. A human must still see it, and restarting the agent must not duplicate it.

**Direct alternative** · Use a native inbox if a human and a replacement agent can recover the same unresolved cases, ownership and prior answers.

**Peers** · [BO-15](round-3-embed.md#bo-15), [BO-35](round-2-deliver.md#bo-35), [BO-49](round-2-deliver.md#bo-49), [BO-66](round-2-deliver.md#bo-66)

**Compare** · [OpenInspect](alternatives.md#inspect) · [Gas Town](alternatives.md#town)

**Prior skills** · [status-report](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/status-report/SKILL.md) · [standup](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/standup/SKILL.md) · [todo](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/todo/SKILL.md)

## BO-49

**Shared Chat** · Trace existing behavior · Settle interfaces

Install Khala service and client separately. Which channel history and membership behavior must stay in Khala when attached to another host?

**Starting evidence** · [Code or test](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/apps/web/src/features/channel/ports.ts#L35-L48) · Khala’s channel UI defines an interface for agent snapshots, subscriptions and installation commands.

**Failure to test** · Reconnect an embedded client to an existing channel and verify one message appears without claiming that an agent read it.

**Direct alternative** · Prefer direct messaging for reachable peers. Keep Shared Chat for mixed logins, mixed providers and channels requiring common history.

**Peers** · [BO-16](round-2-deliver.md#bo-16), [BO-36](round-2-deliver.md#bo-36), [BO-50](round-2-deliver.md#bo-50), [BO-60](round-3-embed.md#bo-60)

**Compare** · [OpenInspect](alternatives.md#inspect)

## BO-50

**Message Delivery** · Settle interfaces · Measure against native

Reproduce a listener disconnect during a login switch. Can a native receipt and a Khala fallback target the correct live session exactly once?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/listener/receipt.ex#L32-L42) · Aiur’s receipt function distinguishes a consumed message with a read timestamp from one queued by the provider.

**Failure to test** · Lose the native acknowledgement during restart and verify the agent sees an unknown result without a second send via Shared Chat.

**Direct alternative** · Use native send and acknowledgement when they distinguish delivery from agent consumption. Retain translation only for unmatched receipt semantics.

**Peers** · [BO-01](round-1-run.md#bo-01), [BO-20](round-1-run.md#bo-20), [BO-49](round-2-deliver.md#bo-49), [BO-66](round-2-deliver.md#bo-66)

**Compare** · [OpenInspect](alternatives.md#inspect) · [Agent Orchestrator](alternatives.md#ao)

**Prior skills** · [pr-monitor](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/pr-monitor/SKILL.md) · [new](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/new/SKILL.md) · [move-chat](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/move-chat/SKILL.md) · [switch-login](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/switch-login/SKILL.md)

## BO-51

**Agent Transcripts** · Trace existing behavior · Settle interfaces

A transcript exists but its session is gone. What can a reader reopen, and how should it display missing context or ambiguous message order?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/conversation/anchor_resolver.ex#L154-L173) · The conversation resolver tries exact, causal and positional matches and leaves events without an exact match pending.

**Failure to test** · When the exact message is missing, return nearby context marked approximate and prevent the summary from presenting it as an exact citation.

**Direct alternative** · Use the native session history or resume link when it resolves the exact run. Keep indexing for references across tools.

**Peers** · [BO-31](round-1-learn.md#bo-31), [BO-32](round-1-learn.md#bo-32), [BO-49](round-2-deliver.md#bo-49), [BO-65](round-1-run.md#bo-65)

**Compare** · [OpenInspect](alternatives.md#inspect)

## BO-66

**Notification Rules** · Define fresh scope · Settle interfaces

Distinguish agent wake, human notification and inbox-only delivery. Can one subscription rule handle quiet hours and later retraction across devices?

**Starting evidence** · [Research or plan](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/docs/research/aiur-mobile-and-platform/bucket-3-mobile-watch/MP-N5/tickets/MP-N5-C2-T02.md#L24-L37) · The mobile plan specifies one alert per eligible device and a retraction referencing earlier notices when a decision closes.

**Failure to test** · Replay a decision after a restart, then resolve it and verify one alert and a matching retraction for eligible devices.

**Direct alternative** · Prefer native notification preferences when they support the same quiet periods, audiences and priorities. Keep cross-channel routing only where needed.

**Peers** · [BO-16](round-2-deliver.md#bo-16), [BO-36](round-2-deliver.md#bo-36), [BO-50](round-2-deliver.md#bo-50), [BO-69](round-3-edge.md#bo-69)

**Compare** · [Superplane](alternatives.md#superplane)
