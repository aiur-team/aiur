---
title: Build Activity API
---

# Build Activity API

`@aiur/build-activity` embeds a project or game's authorized Build views. Aiur provides the tickets, planning members, dependency facts, grouping and renderer. The host supplies the viewer's grant and the surrounding theme and navigation.

## Grant

The trusted host server authenticates its viewer and resolves the exact members it can read. Its supervisor credential mints a short-lived read grant. Use one repository per grant and select the running project with `?project=owner/repository` in projects mode.

```http
POST /api/v1/build-activity/grants?project=org/game
Authorization: Bearer <supervisor credential>
Content-Type: application/json

{"principal":"creator-7","repository":"org/game","members":["12","17","pack:campaign/SCENE-01"],"expires_in":900}
```

Grant planning IDs only after checking the viewer's game membership and the plan's exact ID. Planning IDs are case-sensitive. The response has `token` and `expires_at`. The host can present the short-lived token through its same-origin server adapter without exposing the supervisor credential to the browser.

## Reads

| Request | Response |
| --- | --- |
| `GET /api/v1/build-activity/snapshot?limit=40` | `aiur.build_activity` version 1 with `now`, `plan`, `nq` and newest-first `hist` sections, scoped lane and feature metadata, and a history cursor. |
| `GET /api/v1/build-activity/history?limit=40&cursor=...` | Older history rows and a new cursor or `null`. The limit is 1 to 100. |
| `GET /api/v1/build-activity/build-order?root=12` | Canonical `aiur.build_order` version 1 for the granted root, with scoped tickets, features, lanes and dependency edges. Omit the root for the permitted catalog entries. |

Send the Build Activity grant in `Authorization: Bearer <token>`. The cursor binds the principal, project, repository, members, limit and version.

A stale cursor returns `409 resync_required`. Start again with the snapshot. A cursor from a different query returns `422 invalid_cursor`.
The package polls by default and restarts history on version change. Tokens for other Aiur surfaces have separate purposes.

Ticket activation carries `{ repository, id, kind }`. A tracked ticket's `id` is the issue number as a string. An unfiled member has a `pack:` ID, a null issue number, and `kind: "planning"`.

Its timeline or graph can retain relationships to other granted members. Missing dates, progress and estimates stay null.
Build Order feature discovery is the scoped document's `features`. Group counts and waves reflect the permitted graph.

Use the [Ticket Detail API](./ticket-detail.md) and its own grant for tracked issue details. Pass an authorized planning document to the read-only detail view for planning IDs.
