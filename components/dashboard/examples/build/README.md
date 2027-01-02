# Installed Build viewer

The viewer accepts a local read from the currently authorized host. No startup request, tracker access, daemon or workflow action. Both `/` and `/build` require the host to install the route. Timeline is the default when available. Choose any installed tab with `host.view`.

## Bind the host

1. Load `@aiur/dashboard/build.css` and, for V0 typography, `@aiur/dashboard/build-fonts.css`. The scoped stylesheet requires CSS `@scope`. Allow data images and fonts for the packaged 64 px mark and unmodified OFL fonts.
2. Call `mountBuild(root, host)` from `@aiur/dashboard/build`. Pass the full dashboard viewer scope, executor, opaque non-secret grant ID and a new epoch per mount. `current()` supplies the independently authorized generation, queue and order revisions and the earliest owner expiry. Include the Activity revision when installing Build order. Increase generation for every changed read inside the epoch.
3. Only use an authorized, held projection. The host can call `projectPlanning` with the filter in its same-epoch control. `read(filter)` returns that result together with the corresponding stamp. Changes to filters must preserve generation, rank and visibility. Keep private evidence and credentials out of the browser. Do not derive permission from the presented data.
4. Refresh on updates. Abort the host signal before any scope, grant, account, executor or project switch. Use a new mount on return. A denial clears the board. [After a lost connection](RECOVERY.md) the host can allow a read-only snapshot and offer Reconnect. No new ticket opens from a retired card.
5. Supply `ticketPanel(reader, now)` from `@aiur/dashboard/build-ticket` only with an independent authorized Ticket Details reader. Load `@aiur/dashboard/build-ticket.css` with it. [Ticket Details and Chat](TICKET.md) explains the optional text composer and independent Request slot. [Build panels](panels.md) covers workers, gateway status and usage. The generic List fallback in the case uses `planningInput` and `mountActivityViews` from `@aiur/build-activity-board`. Other views, usage, workers and routes remain separate opt-ins.

## Remember the desktop rail

The optional `host.rail` callback reads one viewer's saved choice synchronously before layout. For example, a host with a local map of preferences can reuse the same map across mounts.

```ts
const choices = new Map<string, boolean>()
host.rail = ({ actor, account, instance, project, repository, executor, grant, grantRevision }) => {
  const key = JSON.stringify([actor, account, instance, project, repository, executor, grant, grantRevision])
  return {
    collapsed: choices.get(key),
    save(collapsed) { choices.set(key, collapsed) },
  }
}
```

Keep this map in the host. Use a fresh mount epoch and abort the old signal on every scope change. The host controls how long the preference lives. A missing or invalid choice starts expanded. If the store is unavailable, the local controls still work. The package uses no browser storage.

At 961 px and wider, click the separator or press Enter or Space to toggle between 188 and 60 px. Left or Home collapses it. Right or End expands it. Drag to preview and release to choose, or press Escape to cancel. Only a changed desktop choice is saved. At 960 px and below, APIs and Models use their existing Usage accordions above the board. Returning to desktop restores the rail and keeps Usage in it.

This follows the initial desktop check in [V0 layouts.ex](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur_web/components/layouts.ex#L26) and the [rail hook](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/priv/static/nav-toggle-hook.js). The installed [dashboard test](../../test/dashboard.spec.ts) exercises two accounts sharing one host. The offline demo omits the callback and starts expanded.

## Filter the board

Filters move below the view controls when space runs short. Scroll the filter row or the time view tabs to reach the remaining buttons. The installed example checks all five toolbars, keyboard navigation and the open menu at 100%, 150% and 200% text size.

Choose several lanes, ticket conditions, models or agent states. A ticket can match any choice in one menu and must match each active menu. Escape closes a menu and returns to its button. Feature stays single-select. The host supplies a current planning read for each chosen scope. A missing read clears the board.

Use **Ticket** to find **In progress** work, including paused tickets. **Queued** shows ranked tickets with a clear queue and dependency check. Their positions stay the same when you filter. **Not queued** shows the backlog. In Kanban, turn on the Backlog column to see those tickets.

**Model** uses an optional public `model` display name alongside `key` and `source` in the held run reading. Never pass an account or provider identifier as a model. **Agent** shows confirmed running or waiting attempts with the same pause and stall cues as Live agents. Both use matching, unexpired assignment evidence. No current choices leaves that menu disabled. Refresh when a reading changes.

Full Kanban cards show the worker’s public name and initial. Load `@aiur/dashboard/build-usage.css` for the bundled Claude and Codex icons. The name and badge disappear together when the assignment expires.

The desktop **Build** badge counts tickets with a running agent across the authorized snapshot, before filters. Zero means none running. The badge disappears without a run reader or if any in-progress ticket lacks current evidence.

## Commands

Supply `host.links.Commands` only with a current grant to open the Commands page. Check access again at the destination. Remove the callback and refresh to retire the route. A badge never grants navigation, assignment or permission to answer.

For the optional dot, prepare [commandNotice](commands.mts) on the host from the same authorized project snapshot. Pass only its result as `host.commands`. It counts open Requests addressed solely to the signed-in user. A cut page, missing coverage or unresolved Executor routing leaves the count unknown. A confirmed zero hides the dot and remains available to screen readers.

Use one bounded local Request read. Never send a question or receipt to the rail. Advance the Build generation and refresh when the reading changes. Follow the grant and expiry rules above. No polling.

## Executor panel

Set `host.executor = buildExecutor(client)` from `@aiur/dashboard/build-executor` and load `@aiur/dashboard/build-executor.css` for V0's bar below every view. Add the `conversation-widget` and `ticket-details` peers. Omit all of them in a project without an Executor. The rest of Build stays the same.

```ts
import { buildExecutor } from '@aiur/dashboard/build-executor'
host.executor = buildExecutor({ read: readHeldExecutor, send: sendText, lookup: findText })
```

- `read(stamp)` returns the reading this viewer may see, held locally and bound to the current Build `stamp`. Return `null` without an Executor or access. `'unavailable'`, an error or a reading of another snapshot shows an unavailable bar and hides the conversation. Refresh Build when the reading changes. The panel does not poll.
- `writable` is a separate grant from the host. Without it, without `send` or after the session ends, the transcript is read-only. The panel reads access again before it opens, right before a send and after it cancels one. If your `read` or cancellation refreshes Build every time, the panel closes until the next refresh. The host must check it too, and match `thread` and `attempt`.
- **Sent** means the host accepted the message. Set `delivery` on that transcript entry only from [evidence of delivery](CHAT.md). After a lost answer, **Check & retry** asks `lookup` first. A message is plain text and cannot answer a Request.
- The panel starts closed. The choice, draft and reading place stay through updates of the same thread and attempt. They end with an outage, a lost grant or another conversation. Nothing goes to the address or browser storage.
- Escape closes the panel and returns focus to the Executor button in the Build view that has focus. When one Build sits inside another, the innermost Build on the event path handles its own controls, including projected buttons. A menu or dialog keeps Escape even when it projects a control through a slot in an open shadow root. After the dialog closes, press Escape again from its opener to collapse the panel. A focused dependency trace keeps the first press. Composing text and handled shortcuts leave the panel alone.

This is separate from [the chat on a ticket](TICKET.md), which reaches that ticket's worker. Full history, voice, blockers and background agents need their own contributions.

```bash
node components/dashboard/examples/build/executor.mjs "$consumer" "$tools"
```

[The check](executor.mjs) uses the consumer from the [offline demo](#offline-operator-demo). It simulates grants, delivery and late answers at 1440, 390 and 320 px.

## Pause new starts

Set `host.newStarts = buildPause(client)` from `@aiur/dashboard/build-pause` to add the Settings switch and paused header. [Host example](pause-owner.mts) uses Project Runtime's selected instance, action grants and generation. The Build service instance and board generation identify different things. A read alone never authorizes a change.

Refresh when Runtime changes and abort the mount before switching targets or grants. Retry an unconfirmed change with its original key. The receipt returns current state. Pausing leaves active workers running. Resuming leaves ticket holds in place.

## Running revision

To show the running build under Usage, pass the approved Project Runtime snapshot to the optional panel. On phones and with the rail collapsed, open Settings.

```ts
import { buildRevision } from '@aiur/dashboard/build-revision'
host.panels = { ...host.panels, revision: buildRevision(target, { stamp, expiresAtMs, value }) }
```

Select the Runtime `target` independently and bind its authorized revision `value` to the current Build `stamp`. Keep Git paths and boot data on the host. Cap the Build deadline at the earliest read expiry. Refresh with a new sample when the comparison changes. Remove the panel or pass `null` on lost access.

Age is measured at the snapshot. As in V0's `main_line_build.ex`, missing branch evidence leaves the running revision visible. A matching commit alone cannot establish which build serves traffic.

## Share a Build view

On a dedicated `/` or `/build` page, set `host.history = buildLinks(window)` from `@aiur/dashboard/build-links`. Omit it when another router or `bindNavigation` owns the window. The adapter replaces the query and fragment. Keep credentials, tenant selection and private details out of the address.

Copy the browser address to share a tab, List grouping or axis settings. For example, `/build?view=gantt&live=min&span=7` opens a week with Live collapsed. The receiving host supplies its own authorized board, tabs and actions. Ticket selection, filters and chat stay private.

To share an open ticket too, pass your own table: `buildLinks(window, { tickets: { refer, resolve } })`. `refer` returns an approved, non-secret reference of 16 to 64 letters, digits, `_` or `-` for one exact ticket, or null. `resolve` returns that ticket or null. Both are local lookups and grant nothing. Build opens the ticket only from the receiver's own authorized board, for the same project, repository, number and generation. Otherwise it shows one neutral message. Closing the ticket, a replaced grant or a refused snapshot removes the reference from the current address. A lost connection keeps it. Older history entries can still hold one, so `resolve` must check every time. Check it with `node components/dashboard/examples/build/links.mjs <consumer> <tools>`.

Arrow keys move focus. Enter, Space or a tap selects a tab. Tab changes push once. Adjustments replace the current entry. Back and Forward restore the tab, focus and local scroll. Reloading a public Build link keeps tab history when the browser confirms the reload. The new mount checks access again and starts with no saved scroll positions.

## Optional views

Each optional tab has its own web entry. Omit unused factories, peers and styles. Gantt shares the Timeline stylesheet. None of the tabs fetches data.

```ts
import { buildGantt } from '@aiur/dashboard/build-gantt'
import { buildOrder } from '@aiur/dashboard/build-order'
import { buildList } from '@aiur/dashboard/build-list'
import { buildTimeline } from '@aiur/dashboard/build-timeline'
import '@aiur/dashboard/build-list.css'
import '@aiur/dashboard/build-timeline.css'

import '@aiur/dashboard/build-gantt.css'
import '@aiur/dashboard/build-order.css'
import '@aiur/group-build-order/review.css'

host.views = {
  List: buildList(),
  Timeline: buildTimeline(),
  Gantt: buildGantt(),
  'Build order': buildOrder({ read: readHeldOrder }),
}
host.view = 'Timeline'
```

- In Kanban and List tickets, select **Live** to return to the top without changing filters or columns. It appears when the view includes in-progress work.
- List groups visible tickets by state. If new rows arrive while you read a ticket, Escape returns to its position in the list when the same ticket is still visible to you.
- Lanes and Features count closures among visible tickets only. Selecting a group requests the corresponding owner filter. [Priority](PRIORITY.md) shows the complete queue and accepts moves with a separate operator grant.
- Timeline orders history by closure time, pins Live, groups planned tickets by wave and shows the backlog. Range and zoom adapt card density to the loaded history. Unknown waves display as W?.
- Gantt places closures on the time axis. Gaps compress and overlaps split into columns. Optional `times(identity)` reads supply a start for the same recorded closure or an estimate for a planned or active ticket. Missing evidence gets a dashed marker. Both time views support range controls and pinch zoom. Select **Live** to return to active tickets without changing zoom. Tab into the board, move between tickets with the arrow keys or jump to either end with Home and End. Enter or Space opens a ticket.
- Build order uses `@aiur/group-build-order/review`. Return `{ stamp, order, feature, bindings }` from `readHeldOrder` using the same scoped order and ticket generations as planning. The table and graph include only visible tickets. A failed import leaves dependency holds readable.

All tabs use the same authorized planning projection and ticket controller. For run progress, provide one scoped reader as `host.runs` for Kanban. Pass that same reader to List and Timeline, or as `runs` to Gantt and Build order. Kanban needs only the shared stylesheet. See `host.ts` for the binding and `owner.mts` for the Run Snapshots source. Pin the assignment independently of the observed run. Provide only the authorized fields shown. Cap the host stamp to the earliest owner and progress expiry, and advance generation whenever that evidence changes. Missing or mismatched readings leave progress unknown.

Pass `terminalRecorded` from Run Snapshots alongside `exit` at the same position. An attempt can end without an exit code. Its last phase and percentage still describe the history. The List hides live run details and progress when this reading includes an end. The **Live agents** panel reads Fleet View independently and can still say running until that source updates or expires. Only the ticket owner can mark a ticket done.

Update Build and its host together. An older Build can still show an ended attempt without an exit code as live. The new reader leaves live status unknown if the host omits the field. A value of `false` means the source supplied no end through this position. If the source loses a saved end on reconnect, a fresh reading can show progress again. Keep that record available on replay.

## Show complexity, points and estimates

Set `host.times` to show values your estimate owner has already resolved on Kanban cards. You can pass the same reader to Gantt.

```ts
host.times = key => ({
  stamp, ticket: key.id, generation: key.generation, expiresAtMs,
  complexity: 3, points: 0, estimateMs: 5_400_000, overridden: true,
})
```

Return the stamp the values were read under, not the current one. Put the override in `estimateMs` and set `overridden`. The card shows a cue without a reason, so keep the reason in your own view.

Full cards show complexity as a circled digit from 1 to 5, or a dash when unknown. The digit needs no symbol font. Zero points is a known value. An estimate must be positive. The card never infers values from labels, rank or points. A stale, expired or mismatched answer hides the values for that ticket. Omit `times` to leave the cards unchanged.

Medium cards show the values. Small cards include them in the accessible name and tooltip.

For work in progress, full Kanban cards show the state and percentage above one full-width bar. Time since start appears beside the state when it fits. The card name and tooltip keep the full time. Missing or stale progress leaves the state visible without a bar.

## Trace dependencies

In Timeline or Gantt, turn on **Trace**. Hover or focus a ticket to highlight its prerequisites and dependents. The arrows count visible tickets in each direction. A star marks a chain with a known dependency outside the view. Tap or press Space to pin the trace. Enter or a second tap opens the ticket. Escape clears the trace.

This control requires an interactive board. Filters and folded sections limit every trace. A new snapshot drops the pin.

## Offline browser check

Run from a trusted checkout with Node 24 and an isolated consumer containing reviewed, extracted local packages for `@aiur/dashboard`, `@aiur/build-activity-board`, `@aiur/group-build-order` and `@aiur/ticket-details`. A separate reviewed tools directory supplies Playwright Test and esbuild. Pass the two directories that contain their respective `node_modules` directories. Set `CHROME` to the installed Chromium binary if it is outside `/usr/bin/chromium`.

```bash
node components/dashboard/examples/build/verify.mjs "$consumer" "$tools"
```

Only the browser test host contains the controls for delayed replies and simulated access changes. The shared planning fixture exercises local GitHub, Tickets, Queue and Build Order owners with simulated inputs. No secrets, live providers or packages are downloaded. The browser intercepts the document routes locally and fails on any other request. It checks both widths and themes, queue changes, a held ticket, an inaccessible blocker, selection and dismissal, an optional List view, two independent mounts, late replies, changed scope and expiry. Additional cases check each optional view in isolation, graph loading and filtering, 38 closures, pinching, repeated scope changes and optional Run Snapshots evidence.

## Offline operator demo

Use the same consumer and tools as above. Include the local `conversation-widget`, `request-widget`, `group-quota`, `fleet-view`, `run-snapshots` and `group-telemetry` packages under `@aiur`. Generate a new file for each run.

```bash
node components/dashboard/examples/build/operator.mjs "$consumer" "$tools" "$output"
node components/dashboard/examples/build/verify-operator.mjs "$output" "$tools"
```

Open **Refine the radar** from Live agents or any of the five views. Try an unsent reply, switch views and reopen it. Compare a chat message with a confirmed Request. The bar below opens a sample Executor conversation. **Offline demo → Next update** advances the same run from 42% to 68% and changes queue order. **End access** discards the local session.

The [example host](operator-host.ts) loads a frozen synthetic build. Planning, Run Snapshots, Quota Monitor, Fleet View and the installed renderers process the local fixture. The Rust fleet response, provider observations, project permissions, tracker and message delivery are simulated. Messages and choices stay in memory. Use sample text only.

## V0 provenance

The layout and controls are adapted from Aiur commit `be8676b3be01919d599e82492bc8e64ec71921fc`, including `dashboard_shell.ex`, `build_live.ex`, `src/priv/static/build-home/{kanban,cards,filters,tools,a11y,icons,list,priority,layout,columns,band-layout,band-scroll,span,gantt,build-order}.js`, `packages/aiur-build-order/src/{review,graph,styles}.js`, the Build styles, dashboard palette, shell and aiur-style tokens. The compact mark comes from `packages/streamdeck/assets/aiur-logo.png`. The style and icon notices retain the upstream licenses. The optional font stylesheet includes the three upstream OFL notices.

The offline operator uses these links when served at `/build`. Opening the HTML file directly leaves history alone. Full-catalog Build Order, critical-path estimates, external review actions, shared routers and historical pagination need separate integrations. A closed ticket carries no merge assertion.
