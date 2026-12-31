# Preview the public V1 build

[Public plan](public-plan.ts) feeds the [Build viewer](README.md) one saved website snapshot.
The website owns the public plan, progress reader and issue links. The example only supplies
local reads. Visiting a tab never asks a tracker for data or starts a worker.

## Mount one snapshot

Pass the full ordered result of the website’s `project(plan, saved).data`, the time of
`saved.checked` in milliseconds and the plan revision. The caller must verify membership
against the intended build before passing its rows. The example cannot detect a missing
unreferenced ticket. The original V1 order has 285 tickets and 383 dependencies. Each
`need` list must contain only earlier ticket numbers, without gaps or duplicates. Filter
through the resulting reader. Its dependency data stays separate from the exposed order.

Check timestamps with `isPublicTimestamp` before converting them to milliseconds.
The accepted form is UTC with a real calendar date, seconds and an optional decimal
fraction, such as `2024-02-29T15:13:42Z` or `2024-02-29T15:13:42.000Z`. Numeric offsets,
24-hour rollover and impossible dates are invalid. Each closed ticket needs a
`closedAt` no later than the observation, even when fractional digits extend beyond
milliseconds. Open tickets must omit it.

```ts
if (!isPublicTimestamp(saved.checked)) throw new TypeError('Invalid observation time')
const preview = publicPlan(rows, Date.parse(saved.checked), plan.sha)
const life = new AbortController()
const host = {
  ...preview,
  current: () => life.signal.aborted ? null : preview.stamp,
  path: '/' as const,
  signal: life.signal,
  views: { DAG: buildDag(), 'Build order': buildOrder({ read: () => preview.order }) },
}
const mounted = mountBuild(root, host)
```

Use the installed [Build and Build order entries](README.md#optional-views) and styles.
Import `buildDag` from `@aiur/dashboard/build-dag` and add `@aiur/dashboard/build-dag.css`.
When bundling the example, resolve its two runtime imports to
`@aiur/build-activity-board/planning` and `@aiur/group-build-order/analyzeOrder`.
The example stays outside the Dashboard package.

The preview uses a synthetic, read-only scope for **Aiur V1** in **aiur-team/aiur**.
Its feature is the final ticket in the supplied order, #9343 for the whole plan.
Each issue keeps its public generation across filters. Each call creates a new mount epoch.
Abort the old signal before replacing the snapshot. Its clock stays at the saved observation,
so label the actual check time beside the viewer. The synthetic grant and one-minute
expiry belong only to that fixed clock.

## Show the whole plan

`buildDag` draws every visible ticket in its dependency wave from the board that Build already
holds. It makes no read of its own. Build opens it first unless the host sets `view` or the
address names another view. Its link is `?view=dag`. Links to Timeline and Build order keep
working. The tab for Build order now reads **Stack**. Its slot name and link stay the same.

- **Detail** has one place and one meaning in DAG and Kanban. In DAG it goes from Map to IDs
  to Cards. The first level is the most detail that fits without scrolling. A choice stays.
- **Marks** use shape and colour for state. **Closed** never claims a merge or a release.
  A solid link has a closed prerequisite. A dashed link still waits for one.
- **Select** a ticket to light everything it needs and everything it unblocks. On the Map the
  first press names the closest ticket and the next one opens it. **Open** does the same.
  Use the arrow keys, Home, End and Enter. A match has a dotted ring, the selected ticket a solid
  one and the focused ticket a thick one.
- **Find** a number, an ID or a title, with or without `#`. Enter selects the first match and then
  the next one. A complete ID comes first, with the same capital letters before others.
  Changed text starts again at the first match. Escape clears the search. The next Escape belongs to the page.
- **Text size** sets the space for wave labels, IDs and cards. The Map shrinks its marks to
  12 px at most and then scrolls down. One long ID widens every cell on the IDs level.
  An ID wider than the map ends in an ellipsis, and the footer shows all of it. The footer text
  of each ticket scrolls if it needs more space, also with the keyboard. On a small screen
  with large text, the heading scrolls away with the map.
- **Long titles** in text that fits stop after one line, or two on a phone. **Open** shows the
  complete title in the ticket panel of the host, such as [`ticketPanel`](TICKET.md). The panel in `dag.mjs`
  is a stub with only the number. A read-only view has no **Open** and never shortens a title.
- **Back and Forward** keep the place in the footer text only for the same ticket. Lost access
  clears each such place.
- **Executor** can cover a part of the map while its panel is open. On a phone, close the panel to
  reach the rest. The host owns this overlay.
- **Coverage** is part of the heading. An incomplete order says that waves are unknown.
  A filter that hides a prerequisite says so. No link or wave is guessed.

Level, selection and search stay in the mount. They never enter a link or browser history.

## Read the results

- **Rank and wave** come from the published plan. Q4 means the fourth planned issue,
  even if the first three have closed. It conveys no pickup or dispatch authority.
- **Dependencies** point from an issue to its prerequisites. Build Order checks full waves
  and computes holds before Activity filters visible edges. A hidden dependency can still
  hold a visible ticket. The website reads **Paused** and **Blocked** from GitHub issue
  labels. Both can apply together, and ticket details identify each source as **GitHub label**.
  Deferred work appears on hold.
- **Closed** uses the reported `closedAt`. Only `done` satisfies an input. A closed issue
  can still have unfinished prerequisites. A PR, percentage or update time cannot establish
  completion. No worker, attempt, start time, progress reading or session history is supplied.
- **Unavailable** means the host should omit this preview. Invalid rows, inconsistent waves,
  unknown ticket state or missing closure evidence throw before mounting. An invalid filter
  returns `null`. Older engines without `String.prototype.isWellFormed` cannot run Activity’s
  planning reader. The website can still show its own static plan.

## Check the example

Run `node --test components/dashboard/examples/build/public-plan.test.ts` from the V1 root.
The [test](public-plan.test.ts) reads the original V1 graph and order, with four saved Runner
observations and simulated states for the remaining rows. It compares each visible dependency
in every lane. A simulated DOM exercises the real Dashboard selection and a scope change.
The website companion checks the current public snapshot and phone and desktop layouts.

Check the installed DAG with reviewed local packages and tools, as described for the
[Build viewer](README.md#optional-views). Add the local `@aiur/conversation-widget` package,
because one check mounts the [Executor panel](README.md#executor-panel). The DAG itself does not need it:

```sh
node components/dashboard/examples/build/dag.mjs "$consumer" "$tools"
```

It mounts all 285 tickets offline at 1440 and 390 px in both themes, with simulated states and
grants. An optional third path receives screenshots.
