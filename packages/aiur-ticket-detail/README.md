# @aiur/ticket-detail

An embeddable ticket summary, media gallery, and timeline for apps that host Aiur.
The package separates a headless `TicketDetailController` from its default
`<aiur-ticket-detail>` view. Hosts can supply their own renderer and transport,
or use the built-in HTTP adapter.

```js
import { mountTicketDetail } from '@aiur/ticket-detail';

const mounted = mountTicketDetail(document.querySelector('#ticket'), {
  baseUrl: 'https://aiur.example', token: 'read-token', identifier: '644',
});
// mounted.controller exposes state and emits aiur-conversation-state.
// mounted.destroy() disconnects the stream and removes the component.
```

The default view exposes named `::part()` selectors for its card, header,
title, status, summary, gallery, media items, media, captions, timeline,
timeline entries, verdict quotes, errors, and retry control. Colors, spacing, typography, and sizing use
`--aiur-ticket-*` custom properties. Host controls can be placed in the
`controls` slot. `mounted.commands.refresh()` reloads the current ticket, and a
slotted button with `data-command="refresh"` invokes the same command.

For a completely replaced view, construct `TicketDetailController` with
`read()` and optional `subscribe(callback)` adapters, listen for
`aiur-conversation-state`, and call `connect()`, `load()`, and `disconnect()`.
The state supplies `controls.refresh` labels and availability, `focusOrder`, an
announcement for a polite live region, and an `error` using the conversation
component's `{action, code, message, error}` vocabulary. `aiur-conversation-error`
reports the same failure. Default and slotted refresh controls both call
`controller.load()`. Stale adapter results are discarded after adapter
replacement. The host owns transport credentials.
