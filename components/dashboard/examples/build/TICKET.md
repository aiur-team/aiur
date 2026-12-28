# Build ticket details and agent chat

Load `@aiur/dashboard/build.css` and `@aiur/dashboard/build-ticket.css`. Use the same authorized host and current stamp as the [Build viewer](README.md). Ticket Details and Chat have independent browser imports. Omit Chat to keep a read-only transcript. Supply Request independently.

```ts
import { ticketPanel } from '@aiur/dashboard/build-ticket'
import { ticketChat } from '@aiur/dashboard/build-ticket-chat'
import { ticketRequest } from '@aiur/dashboard/build-ticket-request'

host.ticket = ticketPanel(reader, host.now, {
  context, chat: ticketChat(chatOwner), request: ticketRequest(requestOwner),
})
```

- **Build snapshot** · Open a ticket in any view to see its pauses, blockers and waiting steps together. The age reflects the oldest planning sample at load. Restricted dependencies stay unnamed. Refresh the board to replace these observations.
- **Reader** · Return authorized held detail, earlier pages and a subscription. Key by project, repository, ticket and incarnation. Raise the snapshot revision whenever any source, action permission or thread binding changes. Signal denied on access loss. A missing or disconnected stream leaves the view read only. Reconnect with a fresh read.
- **Context** · Optional synchronous description and native issue action for the exact key and revision. Revalidate any action in the host. Ticket text is plain text. The viewer never resolves an embedded URL or attachment.
- **Chat** · Resolve the authorized thread for this viewer, ticket, revision and active attempt locally. Return null without permission. Keep drafts private. Honor the abort signal and recheck identity and authorization at the effect. An explicit retry first asks for the original receipt by draft ID and version. An uncertain result cannot authorize another send.
- **Request** · Mount an independently authorized Request card in the supplied root. Recheck revision, evidence and permissions before submitting. Dispose on the slot signal. Only that owner may submit a Command. Chat words never answer a Request.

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

## Move the dialog to Ticket Details

The installed package currently exposes the controller. When [#9285](https://github.com/aiur-team/aiur/issues/9285) exports `mountTicketDetail`, replace the dialog and controller in `ticketPanel` with one mount per board selection. Pass the selected incarnation, scoped reader, clock and opener. Dispose on the selection signal. Return dismissal to Build once. Never mount a second dialog or subscribe twice.

- **Ticket Details** owns the selection, evidence and page reads, permission changes, slot lifetimes, native link, keyboard dismissal and focus return. Build supplies a fallback if the opener left the board.
- **Dashboard** keeps the V0 layout, tabs, responsive styles, queue and wave. Render the owner's evidence in those regions. If the mount lacks a region or disposal hook, add it there before cutting over.
- **Host** supplies only granted actions. Bind the existing Chat and Request adapters to the owner's current slots. Keep draft and receipt reconciliation in Conversation Widget. Keep Command submission in Request.

Run the same installed browser check after the swap. Require one subscription per opening, one dismissal and no draft or authority transfer on replacement.

## Offline check

The [fixture](ticket-host.ts) binds simulated reads, transmission, grant checks and decision recording to the actual installed Build, Ticket Details, Conversation Widget and Request Widget entries. Use the [Build browser setup](README.md#offline-browser-check) and add the local `@aiur/conversation-widget` and `@aiur/request-widget` packages. No external provider, credentials or registry access.

```bash
node components/dashboard/examples/build/verify-ticket.mjs "$consumer" "$tools" "$existing_capture_directory"
```

Omit the last argument for no captures. Tests exercise both themes at 390 and 1440 px, simultaneous holds across a refresh, earlier history, five thousand entries, reply loss, retyping, worker change, reconnect, Request replacement, stale details, denial, focus and late callbacks. Coverage is limited to the text composer and local evidence.

## Provenance

Adapted from Aiur V0 `be8676b3be01919d599e82492bc8e64ec71921fc`, including `packages/aiur-ticket-detail/src/frame.mts`, `src/priv/static/build-home/modal/{header,conversation}.js` and the three `home/*-conversation.css` stylesheets. The scoped stylesheet retains the original MIT notices. V1 supplies the mounted controller and composer. Live sessions, HTTP adapters and unsafe HTML rendering are excluded.
