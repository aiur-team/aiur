# @aiur/ticket-detail

Headless state and transport for embedding an Aiur ticket's detail (summary,
status, media and timeline) in a host app. The package ships no visible view
yet: the default view will be built from a Claude Design export on
`aiur-style` shared components. Until then the host renders `state.detail`.

```js
import { TicketDetailController, ticketDetailHttpAdapters } from '@aiur/ticket-detail';

const controller = new TicketDetailController(
  ticketDetailHttpAdapters({ baseUrl: 'https://aiur.example', token: 'tdg1...', identifier: '644' }),
);
controller.addEventListener('aiur-conversation-state', (event) => render(event.detail));
controller.connect(); // reloads on each `detail.changed` stream event
await controller.load();
```

The controller follows the shared conversation component contract. State
carries `detail`, `version`, `loading`, `controls.refresh`, `focusOrder`, an
`announcement` for a polite live region, and an `error` in the
`{action, code, message, error}` vocabulary; `aiur-conversation-error` reports
the same failure. Results from a replaced adapter are discarded. The host owns
transport credentials.
