# After a lost connection

By default Build clears the board when a reading is missing, expired or refused. Two optional host callbacks add V0's offline bar. Both stay out of the way of a refused grant.

```ts
host.retain = stamp => leases.offline(stamp) // { stamp, untilMs } or null
host.reconnect = signal => connection.sync(signal)
```

- `retain(stamp)` decides whether this viewer may still see exactly that snapshot. Decide it apart from the failed reading. Return the same `stamp` and a finite `untilMs` on the host's `now()` clock. Return `null` when access is unknown, changed or revoked. Do not infer permission from an earlier success.
- `reconnect(signal)` gets a new local reading. Build then calls `current` and `read` again. Stop on abort. Build also aborts a pending try when a new reading arrives. An abort listener may call `refresh`. Build then asks `retain` again: a current yes lets the newer board bring back the ticket, filters and place, and any other answer brings back none. If that refresh finds nothing, the notice stays as it was. Build stops waiting after 10 seconds, as V0 did, and offers another try. That limit never changes `untilMs`.

Omit both to keep the plain **Build unavailable** page. Without `retain`, Reconnect appears beside that text.

## What stays on the page

The snapshot shows the Kanban cards from the last authorized plan with their age. The age counts from when that reading was made, so drawing it again does not reset it. It has no actions, run progress, worker names, Usage, Executor panel or open ticket. It also covers the time after an expired reading, but only with a current decision.

Build asks `retain` again every five seconds, when the page returns to view, on refresh and before a reconnect. The first end time can only move earlier. Build also asks once more before a new reading may restore anything, so an ended decision restores nothing. `null`, an error, another stamp or the end time clears the snapshot for good. Changing `current()` to another grant clears it without asking. Aborting the host signal removes everything.

An expired reading stays expired when the clock moves back, also if Build never showed it. Only a newer generation from the host returns the board. The browser's steady timer also ends a reading, counted from when Build first saw its stamp, even if its time or data failed then. So a host clock that stops, slows down or moves back gives no extra time.

## What comes back

A new authorized reading restores the view, filters, reading place and focus. Until then a permitted snapshot still has the ticket keys on its cards. When it ends, or without one, the page holds no ticket or group key. A ticket that was open at the loss opens again only for the same ticket generation. A closed ticket stays closed, also when its reader refreshes Build while it stops. Its reader checks access again. With `buildLinks`, Back or Forward while offline changes only the address. The new reading then opens that view without the old ticket.

Build keeps no message text. An unsent message returns only from the `drafts` that the host already holds for the same thread and attempt. Reconnect sends nothing. Build ends the old ticket panel before it opens the next one. A custom panel must end its own subscription before its abort listeners call `refresh`, because Build cannot order the listeners inside it. Otherwise two subscriptions overlap for that moment. Without a decision to retain, the filters and the open ticket are forgotten.

## Check it

```bash
node components/dashboard/examples/build/recovery.mjs "$consumer" "$tools"
```

[The check](recovery.mjs) uses the consumer from the [offline demo](README.md#offline-operator-demo) with two simulated sessions at 1440, 390 and 320 px. The connection, grants, clock and decisions are local fixtures. A real host must supply and test its own offline permission. Page storage and a reload while offline are not covered.
