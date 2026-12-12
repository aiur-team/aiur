# @aiur/ticket-detail

State, transport and a host-themed dialog for embedding an Aiur ticket's
summary, status, media and timeline.

```js
import { TicketDetailController, ticketDetailHttpAdapters } from '@aiur/ticket-detail';
import { mountTicketDetail } from '@aiur/ticket-detail/view';
import '@aiur/ticket-detail/view.css';

const controller = new TicketDetailController(
  ticketDetailHttpAdapters({ baseUrl, token, identifier }),
);
const detail = mountTicketDetail(document.querySelector('#ticket-detail'), {
  controller, baseUrl, origin,
  slots: { conversation, composer },
});
```

Use `planning: { title, text }` for an authorized unfiled member. The planning
dialog opens its read-only document with no ticket read. For a tracked member,
the host supplies the ticket grant and any `document`, `conversation`,
`composer` or `actions` DOM slots. `allowOperatorActions: true` exposes the
actions slot after the host has checked the viewer's capability.

`destroy()` removes the view and disconnects its controller. Closing the
dialog stops active reads and restores focus to its trigger. The dialog's
`part` attributes and `--aiur-ticket-*` CSS properties support host themes.

The headless controller and HTTP transport remain available on the root export.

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
