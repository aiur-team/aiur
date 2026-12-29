# Build ticket details and agent chat

Load `@aiur/dashboard/build.css` and `@aiur/dashboard/build-ticket.css`. Use the same authorized host and current stamp as the [Build viewer](README.md). Ticket Details and Chat have independent browser imports. Omit Chat to keep a read-only transcript. Supply Request independently.

```ts
import { ticketPanel } from '@aiur/dashboard/build-ticket'
import { ticketChat } from '@aiur/dashboard/build-ticket-chat'
import { ticketRequest } from '@aiur/dashboard/build-ticket-request'
import { workflowReviews } from '@aiur/dashboard/build-workflow'

host.ticket = ticketPanel(reader, host.now, {
  context, chat: ticketChat(chatOwner), request: ticketRequest(requestOwner),
  workflow: workflowReviews(workflowHost, inspectRequest),
})
```

- **Build snapshot** · Open a ticket in any view to see its pauses, blockers and waiting steps together. The age reflects the oldest planning sample at load. Restricted dependencies stay unnamed. Refresh the board to replace these observations.
- **Reader** · Return authorized held detail, earlier pages and a subscription. Key by project, repository, ticket and incarnation. Raise the snapshot revision whenever any source, action permission or thread binding changes. Signal denied on access loss. A missing or disconnected stream leaves the view read only. Reconnect with a fresh read.
- **Context** · Optional synchronous description and native issue action for the exact key and revision. Revalidate any action in the host. Ticket text is plain text. The viewer never resolves an embedded URL or attachment.
- [**Chat**](CHAT.md) · Resolve the authorized thread for this viewer, ticket, revision and active attempt locally. Return null without permission. Keep drafts private. Honor the abort signal and recheck identity and authorization at the effect. An explicit retry first asks for the original receipt by draft ID and version. An uncertain result cannot authorize another send.
- **Request** · Mount an independently authorized Request card in the supplied root. Recheck revision, evidence and permissions before submitting. Dispose on the slot signal. Only that owner may submit a Command. Chat words never answer a Request.

## See what ran

The optional **Activity** line shows the observed calls and acceptance result. Open it with Enter or Space. The list includes the UTC time, trigger, invocation route and result. A failed acceptance can sit beside a fast merge. An unobserved step has no child, charge or workflow link.

On the trusted Node host, use [activitySnapshot](activity.mts) with the [same ticket and reader predicate as the CLI](../../../group-delivery/examples/ACTIVITY.md). The selection pins the full ticket key, viewer, grant, ticket revision and worker attempt. The host must bind the run and Analytics target to that selection independently. Supply only the permitted projection to the browser. Keep the private batches, ledger and measurement receipt on the host.

```ts
const held = activitySnapshot(selection, ticket, permits, baseline, readGrantRevision)
```

Use a [grant revision reader](../../../group-delivery/examples/ACTIVITY.md#share-the-same-reading-with-build) when access can change. `readGrantRevision(): string | null` covers both tickets, child grants and usage. Return a new revision on each change or `null` when unknown. Omit the reader only if permissions stay fixed for the entire read.

Install the activity entry and stylesheet alongside Ticket Details. Omit the callback entirely for a host without activity data.

```ts
import { ticketActivity } from '@aiur/dashboard/build-ticket-activity'
import '@aiur/dashboard/build-ticket-activity.css'

host.ticket = ticketPanel(reader, host.now, {
  activity: ticketActivity({
    read: () => held,
    current: selection => stillAuthorized(selection),
    inspect: (selection, index) => inspectAuthorizedStep(selection, index),
  }),
})
```

- Return a held snapshot or null synchronously. Check the current grant for the whole report. The host adapter takes a copy of the ticket and viewer identifiers before asking for permission and refuses the report if they change during a check.
- A saved reader can deliberately omit `subscribe`. Activity then checks the current viewer grant before each read and on disclosure. It shows a read-only report without workflow links, Chat submission or Request controls. A failed subscription or lost stream clears Activity until a fresh authorized read reconnects.
- The host must invalidate the opening immediately on any change to access, including a child grant. Abort the mount before switching viewers. Replace the ticket revision when evidence changes. A saved reader receives no stream notifications, so its host must signal revocation itself.
- Omit `inspect` for read-only history. Otherwise resolve the zero-based operation index against the exact displayed revision, then recheck access to the workflow step before opening it. The viewer sends no background requests.
- The [installed check](verify-activity.mjs) runs inside [verify-ticket](verify-ticket.mjs) below. It uses the planner on a saved input and simulates a manual correction, overlapping retries, child notices, prices, a fast merge and failed acceptance.

For a focused replay, run `node components/dashboard/examples/build/verify-ticket.mjs "$consumer" "$tools" --activity-only`.

## Answer a review

Use `ticketRequest` with the optional Request Widget. Keep the Request Service with the authenticated host.

| Call | Host responsibility |
| --- | --- |
| `link(selection)` | Match project, repo, ticket opening, revision, viewer, grant and attempt. Return the Request ID, revision and evidence hash. Include the blocked step for a blocking question. Omit `answerAs` for read-only access. |
| `read(target, signal, check?)` | Read the current Request and attach its own previews and tradeoff. For a lost reply call `request.read(authority, id, revision, check)` with the original choice and key. |
| `submit(target, answer, signal)` | Recheck the link and signer at commit. Use `request.respond` to save the Command and notification together. |

Abort the slot on revocation or replacement. A missing reply triggers one readback. A matching choice from another submission stays unconfirmed.

Use absolute paths for the consumer and browser tools. Install both Request packages in the consumer. Run the example there so Node resolves the public imports from that installation.

```bash
(cd "$consumer" && node --input-type=module - "$consumer" "$tools") < components/dashboard/examples/build/verify-request.mjs
```

The offline browser sends one choice to an in-memory project, loses the reply and reopens the ticket. No external notification leaves the host.

## Track workflow reviews

**Review** shows the steps awaiting a decision, approved or sent back for changes. Unavailable steps have no link. The review transcript stays below the list.

- `link` pins a run and definition to the current ticket and viewer. Advance the version when decisions change. Invalidate the ticket on replacement or lost access.
- `read` requests `workflow.progress` when Review opens. Return the response with the authorized target that supplied it. Abort outstanding reads when the panel closes.
- `inspectRequest` may open the exact step, Request ID and revision after checking access again. Omit this callback for a read-only list. No click records a choice.

For a custom view, `ticketWorkflow` in `@aiur/dashboard/build-ticket-workflow` exposes the same reader without rendering controls.

Add `group-workflow`, `request-service`, `shared-contracts` and `web-api-host` to the offline consumer. They run on the host. The [installed check](verify-workflow.mjs) uses the local HTTP handler without a server.

```bash
(cd "$consumer" && node --input-type=module - "$consumer" "$tools") < components/dashboard/examples/build/verify-workflow.mjs
```

## One ticket, one dialog

Build passes the current ticket, reader, clock and opener to `mountTicketDetail` from `@aiur/ticket-details/view`.

- **Ticket Details** reads the evidence, keeps one subscription and owns refresh, keyboard dismissal and focus. Loading earlier history preserves the open panel and draft.
- **Reading position** · In Conversation, stay near the bottom to follow new messages. Scroll up to keep the first visible reply in place on refresh. **New messages** returns to the latest reply. If the entry is missing, use **Earlier** to request more history. A new ticket opening, worker attempt or access change starts fresh.
- **Phone keyboard** · The dialog fits the visible screen as the keyboard opens or moves. Pinch zoom leaves sizing to the browser. Without visual viewport support, the dialog uses the page height.
- **Dashboard** renders the ticket tabs, queue, wave and direct links. Selecting a dependency replaces the panel. Closing returns to the original row or its fallback.
- **Host** grants Chat, Request and native actions separately. Access loss or reassignment retires the old controls immediately. A changed worker cannot inherit a draft.

## Offline check

The [fixture](ticket-host.ts) binds simulated reads, transmission, grant checks and decision recording to the actual installed Build, Ticket Details, Conversation Widget and Request Widget entries. Use the [Build browser setup](README.md#offline-browser-check) and add the local `@aiur/conversation-widget` and `@aiur/request-widget` packages. No external provider, credentials or registry access.

```bash
node components/dashboard/examples/build/verify-ticket.mjs "$consumer" "$tools" "$existing_capture_directory"
```

Omit the last argument for no captures. Tests exercise both themes at 320, 390 and 1440 px, simultaneous holds across a refresh, earlier history, five thousand entries, reply loss, retyping, worker change, reconnect, Request replacement, stale details, denial, focus and late callbacks. Chromium simulates keyboard resize, pan and zoom by changing the visual viewport independently of the layout. Physical keyboards and live delivery remain untested.

## Provenance

Adapted from Aiur V0 `be8676b3be01919d599e82492bc8e64ec71921fc`, including `packages/aiur-ticket-detail/src/frame.mts`, `src/priv/static/build-home/modal/{header,conversation,live}.js` and the three `home/*-conversation.css` stylesheets. The scoped stylesheet retains the original MIT notices. V1 supplies the mounted controller and composer. Live sessions, HTTP adapters and unsafe HTML rendering are excluded.
