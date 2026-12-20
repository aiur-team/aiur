[Study index](README.md) · Round 3 · 7 briefs · Research draft, 15 December 2026

# What can OGM embed?

**BO-48 Dashboard leads this study.** A themed dashboard panel needs one operation and a visual decision. Can the panel run with the rest of Aiur absent?

**Return one shared result.** One approved dashboard reference, a standalone component view and an OGM comparison. Show loading, missing capabilities and a clean return to the old path.

**Compare** · [OpenHands](alternatives.md#hands) · [OpenInspect](alternatives.md#inspect) · [gstack](alternatives.md#gstack)

The first method is primary. Other methods are checks. Peers share a question. Only the integration plan sets build prerequisites. The observations below describe the cited snapshots. The checks are proposed, and availability and performance remain unverified.

| Brief | Component | Lead method |
| --- | --- | --- |
| [BO-15](#bo-15) | Request | Settle interfaces |
| [BO-39](#bo-39) | Fleet View | Trace existing behavior |
| [BO-47](#bo-47) | UI Kit | Trace existing behavior |
| [BO-48](#bo-48) | Dashboard | Settle interfaces |
| [BO-58](#bo-58) | Build Activity Board | Trace existing behavior |
| [BO-59](#bo-59) | Ticket Details | Settle interfaces |
| [BO-60](#bo-60) | Conversation Widget | Settle interfaces |

## BO-15

**Request** · Settle interfaces · Trace existing behavior

Can a user and an authorized Executor answer the same Request from chat and an embedded review? Replay competing Commands and accept only one per revision.

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/decision_store.ex#L3-L14) · The decision service documented saving the audit record and replacing its current view before sending notifications.

**Failure to test** · Issue a Command from the widget, lose the reply and retry in the CLI. Expect one recorded choice. A superseded Request cannot accept a Command.

**Direct alternative** · Reuse a native approval system when it preserves the same authorized responder, revision, supersession and single receipt across clients.

**Peers** · [BO-36](round-2-deliver.md#bo-36), [BO-48](round-3-embed.md#bo-48), [BO-60](round-3-embed.md#bo-60)

**Compare** · [OpenInspect](alternatives.md#inspect) · [GitHub Agentic Workflows](alternatives.md#ghaw)

**Prior skills** · [status-report](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/status-report/SKILL.md) · [standup](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/standup/SKILL.md) · [todo](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/todo/SKILL.md) · [artifact-bridge](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/artifact-bridge/SKILL.md) · [artifact-sync](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/artifact-sync/SKILL.md)

## BO-39

**Fleet View** · Trace existing behavior · Settle interfaces

When two observations disagree about ownership, can the view show age and uncertainty while still displaying healthy peers?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/gateway/reconcile_policy.rs#L55-L65) · The Rust reconciliation function returns no owner when observations disagree at the latest ownership epoch.

**Failure to test** · Two machines name different owners at the same revision, so every interface shows a conflict and grants no new claim.

**Direct alternative** · Use native fleet views where they cover every selected machine. Retain aggregation only for missing hosts or conflicting freshness information.

**Peers** · [BO-32](round-1-learn.md#bo-32), [BO-38](round-2-fleet.md#bo-38), [BO-48](round-3-embed.md#bo-48)

**Compare** · [Agent Orchestrator](alternatives.md#ao) · [Symphony](alternatives.md#sym)

## BO-47

**UI Kit** · Trace existing behavior · Settle interfaces

Render one existing control with Aiur and OGM styling on the same page. Can theme state stay local to each host?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/aiur-style/src/js/theme.ts#L13-L22) · The theme setter updates the document root, optionally saves the choice and emits a document event on change.

**Failure to test** · Mount light and dark widgets together and verify that changing one theme leaves the other widget and host preferences untouched.

**Direct alternative** · Use the host’s native controls where they satisfy accessibility and theme requirements. Keep only reusable interaction patterns missing from those controls.

**Peers** · [BO-48](round-3-embed.md#bo-48), [BO-58](round-3-embed.md#bo-58), [BO-60](round-3-embed.md#bo-60)

**Compare** · [Mastra Factory](alternatives.md#mastra) · [Impeccable](alternatives.md#impeccable)

## BO-48

**Dashboard** · Settle interfaces · Trace existing behavior

Embed only Build Order, switch feature slices, then remove it. How much of today’s dashboard can remain a shell with optional panels?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/priv/static/build-home/build-order.js#L133-L158) · The dashboard mounts a Build Order element on demand and listens separately for load and error events.

**Failure to test** · Open a saved graph alone, add an incompatible Request Widget and confirm the graph remains interactive without a decision backend.

**Direct alternative** · Use an Artifact, Site or native panel for a short task. Keep the dashboard for persistent views, shared layout and multi-project work.

**Peers** · [BO-40](round-2-skill.md#bo-40), [BO-47](round-3-embed.md#bo-47), [BO-58](round-3-embed.md#bo-58), [BO-15](round-3-embed.md#bo-15)

**Compare** · [Mastra Factory](alternatives.md#mastra) · [OpenHands](alternatives.md#hands)

## BO-58

**Build Activity Board** · Trace existing behavior · Settle interfaces

Extract the existing graph renderer into an OGM view. Can feature filtering change the picture without calculating a second build order?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/aiur-build-activity/scripts/build.mjs#L4-L32) · The package build copies both the dashboard’s build view directory and the Build Order renderer into its distribution.

**Failure to test** · Load the list alone, add the graph view and remove it again without losing the selected ticket.

**Direct alternative** · Use an existing board when it can show the same tasks and dependency evidence. Retain custom views for cross-tool gaps.

**Peers** · [BO-40](round-2-skill.md#bo-40), [BO-32](round-1-learn.md#bo-32), [BO-48](round-3-embed.md#bo-48)

**Compare** · [Mastra Factory](alternatives.md#mastra)

## BO-59

**Ticket Details** · Settle interfaces · Trace existing behavior

Show a work item with a stale claim and a newer revision. Can the panel explain each source and discard a late response on selection change?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/aiur-ticket-detail/src/controller.mjs#L36-L49) · The controller aborts the previous request and ignores a response if a newer request has replaced it.

**Failure to test** · Switch from ticket A to B while A loads slowly and verify B never displays A’s history.

**Direct alternative** · Open native ticket details when the full evidence is accessible in place. Keep the compact embed when leaving the host breaks the workflow.

**Peers** · [BO-07](round-1-claim.md#bo-07), [BO-03](round-1-claim.md#bo-03), [BO-10](round-2-work.md#bo-10), [BO-32](round-1-learn.md#bo-32)

**Compare** · [Mastra Factory](alternatives.md#mastra)

## BO-60

**Conversation Widget** · Settle interfaces · Trace existing behavior

Embed a composer with only text available, then add review and voice. Does a failed send leave the same draft across hosts?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/aiur-conversation/src/composer.mjs#L93-L117) · The composer forwards send, state and error events from its controller and handles the Enter key.

**Failure to test** · Send a message containing “approved” beside a pending decision and verify the decision remains unanswered.

**Direct alternative** · Use the host composer when it supports the required attachments and decision controls. Keep a specialized embed only for missing interactions.

**Peers** · [BO-15](round-3-embed.md#bo-15), [BO-49](round-2-deliver.md#bo-49), [BO-50](round-2-deliver.md#bo-50), [BO-75](round-3-edge.md#bo-75)

**Compare** · [OpenInspect](alternatives.md#inspect)
