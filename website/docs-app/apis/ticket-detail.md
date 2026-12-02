# Ticket detail API

The ticket detail API is a read surface for embedding Aiur ticket progress in a
host application. It uses the shared issue, history, and Commands projections.
Merged pull request file lists are cached in the shared GitHub resource store,
so views reuse the same list rather than fetching it on every read.

## Read a ticket

`GET /api/v1/tickets/:identifier/detail?timeline_limit=100` accepts a dashboard
session, a `read` client token, or a ticket detail grant. Open and closed tickets
return a versioned JSON snapshot with status, summary, PR and rounds, signed
media links, creator Commands, and a timeline. `timeline_limit` is 1–100.

The summary comes only from the agent workpad's current-round section and the
PR body's TL;DR or Summary. Without either, it uses the issue title and the last
progress status. `live.activity` is that progress status. Agent transcripts and
logs are never read.

`GET /api/v1/tickets/:identifier/detail/stream` uses the same bearer auth and
emits `detail.changed` with the new `version`. Worker activity, history, ticket
and Command changes reach the stream within about one second. Clients reload
the detail after an event.

## Ticket detail grants

An operator can create a grant with `POST /api/v1/tickets/grants`:

```json
{"subject":"ogm-user-42","scope":{"tickets":["644"]},"ttl_s":900}
```

Repo-wide grants use `{"repo":"owner/repository"}` in `scope`. The response
contains a bearer `token` and `expires_at`. A grant reads ticket detail only for
the tickets in its scope; other tickets return 404. It cannot read transcripts,
conversations, or the Commands API. An expired or invalid grant returns 401.

## Media

The gallery lists image, video and audio paths named on the workpad's evidence
lines, Command attachments, and media files changed by each merged PR. A
workpad path is served from the ticket's workspace while it exists, and from the
merge commit after that. Commit files are read through Aiur's authenticated
GitHub access, so private repositories work.

Each URL is signed per file and expires within 30 minutes. Host pages on another
origin can load it in an `<img>`, `<video>` or `<audio>` element. A bad or expired
signature returns 403. A path that resolves outside the workspace, including
through a symlink, is never listed or served.

## Embed

`@aiur/ticket-detail` provides a headless `TicketDetailController` and
`ticketDetailHttpAdapters()` transport. It has no default view yet; see its
package README.
