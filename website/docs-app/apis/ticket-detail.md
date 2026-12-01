# Ticket detail API

The ticket detail API is a read surface for embedding Aiur ticket progress in a
host application. It uses the shared issue, history, and Commands projections.
Merged pull request file lists are cached in the shared GitHub resource store,
so views reuse the same list rather than fetching it on every read.

## Read a ticket

`GET /api/v1/tickets/:identifier/detail?timeline_limit=100` accepts a dashboard
session, a `read` client token, or a ticket detail grant. Open and closed tickets
return a versioned JSON snapshot with status, summary, PRs and rounds, signed
media links, creator Commands, and a timeline. `timeline_limit` is 1–100.

`GET /api/v1/tickets/:identifier/detail/stream` uses the same bearer auth and
emits `detail.changed` events containing the new `version`. Clients reload the
detail snapshot after an event.

## Ticket detail grants

An operator can create a grant with `POST /api/v1/tickets/grants`:

```json
{"subject":"ogm-user-42","scope":{"tickets":["644"]},"ttl_s":900}
```

Repo-wide grants use `{"repo":"owner/repository"}` in `scope`. The response
contains a bearer `token` and `expires_at`. Grants can read ticket detail and
Commands for their scope; they do not grant transcript, conversation, or general
Command access. Expired grants return 401.

Media URLs are signed per file, expire within 30 minutes, and can be loaded
directly by an image or video element on another origin. Invalid or expired
signatures return 403. Local paths outside the ticket workspace and repository
are excluded.

## Embed the component

Install `@aiur/ticket-detail` for the replaceable TypeScript/JavaScript host
component. See its package README for the controller, default view, `::part()`
selectors, custom properties, and slotted refresh control.
