# UI components

[Review instructions](README.md) · [Common checks](DESIGN.md#common-checks) · [Registry map](REGISTRY.md)

These are draft boundaries. Evidence describes the cited revision. The checks are proposals for future verification.

- [BO-47 · UI Kit](area-10.md#bo-47)
- [BO-58 · Build Activity Board](area-10.md#bo-58)
- [BO-59 · Ticket Details](area-10.md#bo-59)
- [BO-60 · Conversation Widget](area-10.md#bo-60)

## BO-47

**UI Kit** · `ui-kit` · `/aiur-embed kit` · Wave 2 · Impact rank 49

Build a consistent interface from shared controls, cards, dialogs and styles.

**Integration prerequisites**  [BO-04](area-14.md#bo-04)
**Direct dependents**  [BO-48](area-01.md#bo-48), [BO-56](area-12.md#bo-56)

Share accessible controls and theme tokens. Keep feature logic and view implementations in their own components.

Import only the controls a view needs. Share theme tokens, keyboard behavior, focus handling and accessible loading and error states. A host can change colors, spacing and typography. Feature owners ship the finished views and actions separately, so importing one control never loads the dashboard or other features.

**Earlier evidence**  The shared styles and controls have a package.

**Example**  Use the same confirmation dialog in a dark dashboard and a light editor.

**Skill guidance**  Test the smallest themed control with keyboard and touch input in an unrelated app.

C11 Surfaces · UI packages · Registry [aiur-style](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/aiur-style.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/aiur-style.json)

**Judgment and code** · 5/5 · Code

- **Agent**  /aiur-embed kit shows how to import and theme an individual control and check its keyboard behavior in another app.
- **Code**  Provide reusable controls and accessible states with scoped styling, predictable focus and optional theme persistence.
- **Proposed change**  Keep page-wide theme changes in the host and let embedded components inherit or override tokens locally.
- **Native alternative**  Use the host’s native controls where they satisfy accessibility and theme requirements. Keep only reusable interaction patterns missing from those controls.
- **MCP**  Ship reusable interface assets and examples. They have no independent remote action.
- **Risk**  A client may duplicate policy or show unconfirmed success.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/aiur-style/src/js/theme.ts#L13-L22)**  The theme setter updates the document root, optionally saves the choice and emits a document event on change.

**Review checks**

- Give each path the same user task and data. Include integration time, keyboard access, correctness and time to task completion.
- Mount light and dark widgets together and verify that changing one theme leaves the other widget and host preferences untouched.

[Back to build order](README.md#build-order)

---

## BO-58

**Build Activity Board** · `build-activity-board` · `/aiur-embed activity` · Wave 4 · Impact rank 55

Show a project’s work as a list, a Kanban board, a timeline or a dependency graph.

**Integration prerequisites**  [BO-40](area-03.md#bo-40), [BO-32](area-09.md#bo-32)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Keep list, board, timeline and tree views on the same evidence. Changing views must preserve the user’s selection and filters.

Offer a page or panel for a project’s tasks and progress. Keep filters and selection when changing views. Use Build Order Renderer for a saved dependency tree. Emit selection events and route changes to the operation owner. Carry epic, feature and ticket scope between the list and graph. A lane is an independent filter. Retain the previous scope and zoom for Back.

**Earlier evidence**  The published dashboard offers a fifth Build Order view. The documented Main canvas lists Timeline, Gantt, List and Kanban. Its feature controls already distinguish Focus from Compact. Build Activity accepts a feature filter but lacks an epic filter, and its graph path uses the supplied graph directly.

**Example**  Switch from a release timeline to a board filtered to stalled tickets.

**Skill guidance**  Render the host’s activity feed with source and freshness. Emit selection events.

C11 Surfaces · UI packages · Registry [aiur-build-activity](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/aiur-build-activity.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/apis/build-activity.md) · [Activity filters](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/packages/aiur-build-activity/src/contract.mts#L44-L53) · [Graph branch](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/packages/aiur-build-activity/src/index.mts#L99-L108) · [Scoped graph](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/website/docs-app/apis/build-activity.md#L24-L39)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the embedding skill to choose the board view, project and filters that answer the user’s question.
- **Code**  Preserve selection across views, reject stale updates and pass mutations to the owning operation.
- **Proposed change**  Publish reusable board code independently so the package no longer copies dashboard files or bundles an unrelated renderer.
- **Native alternative**  Use an existing board when it can show the same tasks and dependency evidence. Retain custom views for cross-tool gaps.
- **MCP**  Render queue and run records. A tool should return the underlying facts.
- **Risk**  A client may duplicate policy or show unconfirmed success.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/aiur-build-activity/scripts/build.mjs#L4-L32)**  The package build copies both the dashboard’s build view directory and the Build Order renderer into its distribution.

**Review checks**

- Give each path the same user task and data. Include integration time, keyboard access, correctness and time to task completion.
- Load the list alone, add the graph view and remove it again without losing the selected ticket.
- Filter the graph and list together. Preserve scope when switching views. Reuse the Build Order selection and existing renderer.

[Back to build order](README.md#build-order)

---

## BO-59

**Ticket Details** · `ticket-details` · `/aiur-embed ticket` · Wave 3 · Impact rank 56

Open a ticket’s history, current owner and evidence without leaving the current page.

**Integration prerequisites**  [BO-07](area-13.md#bo-07)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Embed ticket history and evidence in any host using the tracker contract. Keep the user’s place when the panel closes.

Pass a ticket identifier and a way to load its details into a themed dialog. Readers can follow the original request through revisions, linked work and recent activity. Closing the dialog returns them to their place in the host application. Mount the same view as a dashboard panel or a standalone dialog.

**Earlier evidence**  The dialog has a package. Aiur supplies the ticket context today.

**Example**  Open a blocked ticket from a timeline and read the latest review comment.

**Skill guidance**  Render supplied tracker evidence and emit an action request to the host.

C11 Surfaces · UI packages
Dashboard (web shell, web kit, dashboard UI) · Registry [aiur-ticket-detail](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/aiur-ticket-detail.json), [ticket-context](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/ticket-context.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/apis/ticket-detail.md)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to open the relevant ticket and direct attention to the evidence behind its current status.
- **Code**  Load details through the supplied reader, ignore obsolete responses, show the revision and restore focus on close.
- **Proposed change**  Keep the dialog independent of the tracker so any authorized reader can supply the same evidence.
- **Native alternative**  Open native ticket details when the full evidence is accessible in place. Keep the compact embed when leaving the host breaks the workflow.
- **MCP**  Render the same ticket, evidence and usage operations as other clients.
- **Risk**  A client may duplicate policy or show unconfirmed success.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/aiur-ticket-detail/src/controller.mjs#L36-L49)**  The controller aborts the previous request and ignores a response if a newer request has replaced it.

**Review checks**

- Give each path the same user task and data. Include integration time, keyboard access, correctness and time to task completion.
- Switch from ticket A to B while A loads slowly and verify B never displays A’s history.

[Back to build order](README.md#build-order)

---

## BO-60

**Conversation Widget** · `conversation-widget` · `/aiur-embed chat` · Wave 3 · Impact rank 57

Add a chat input with attachments, dictation and optional voice controls.

**Integration prerequisites**  [BO-15](area-02.md#bo-15)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Offer a reusable composer with embedded decisions. Keep sending a message separate from approving an action.

Embed a composer in an existing conversation and connect the host’s send, upload and speech functions. The widget holds a draft while the user edits or dictates, then returns the message and attachments. The application decides where the message goes. Embed Request Widget for inline decisions so a chat reply cannot silently approve a request.

**Earlier evidence**  The registry lists a conversation UI package.

**Example**  Dictate a bug report and attach a screenshot from the game editor.

**Skill guidance**  Open a thread and embed the requested controls. Route answers and delivery through their owning operations.

C11 Surfaces · UI packages · Registry [aiur-conversation](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/aiur-conversation.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/guide/conversation-components.md)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the embedding skill to connect the composer to the intended conversation and available input methods.
- **Code**  Manage the draft, attachments and send events while keeping decision submission behind the explicit Command confirmation.
- **Proposed change**  Keep message interpretation outside the composer and require no Request Widget for an ordinary conversation.
- **Native alternative**  Use the host composer when it supports the required attachments and decision controls. Keep a specialized embed only for missing interactions.
- **MCP**  Use the selected conversation provider. The visual control adds no separate callable behavior.
- **Risk**  A client may duplicate policy or show unconfirmed success.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/aiur-conversation/src/composer.mjs#L93-L117)**  The composer forwards send, state and error events from its controller and handles the Enter key.

**Review checks**

- Give each path the same user task and data. Include integration time, keyboard access, correctness and time to task completion.
- Send a message containing “approved” beside a pending decision and verify the decision remains unanswered.

[Back to build order](README.md#build-order)
