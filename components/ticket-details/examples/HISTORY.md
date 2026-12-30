# Keep an earlier message in view

Keep Open Game Maker’s current reader until the host can supply real ticket opening and access generations
([OGM #4799](https://github.com/aiur-team/open-game-maker/issues/4799)). The host owns scrolling and layout.
The [two-reader example](../../../scripts/packages/cases/ticket-history.handoff.test.mjs) uses one synthetic
journal and the public Conversations and Ticket Details readers. It exercises data flow only. No screen or live ticket was tested.

## Opt in for held history

1. Bind each selection to project, repository, ticket and opening generation. **On a viewer change or loss
   of ticket access, close the old controller or send `denied` immediately.** Reopen after a fresh authorization.
   `historyGrant` scopes history pages only. It cannot clear or authorize the other ticket details.
2. Supply the same non-secret `historyGrant` on the snapshot and each earlier page at that exact revision.
   Change it whenever the reader’s history permissions change. Bind each source name to one transcript,
   including its run and session where applicable. Use stable, unique entry IDs.
3. After authorizing the current read, ask for the earliest previously loaded ID on that source.

   ```ts
   // Inside read(key, signal, anchor), with access held through delivery
   const id = anchor?.('chat', scope.grant, scope.source.attempt)
   ```

   For ticket-wide chat pass explicit `null` both here and on entries. A missing or malformed attempt
   cannot establish continuity. The optional lookup expires when the read ends or is superseded.
   Each read fixes one ID per eligible source at its start, even if an earlier page arrives during the read.
   The ID is limited to 256 UTF-16 code units. The lookup carries no text or cursor.
4. Use the current authorized journal to return one fresh page through that ID, capped at 200 entries in
   the example. Use the normal newest page when no ID is available. If the ID disappeared, is hidden or is
   out of reach, show only current rows and mark a gap. Use the new cursor for earlier pages.
   Refresh needs no second conversation copy, remote call or automatic page request.

When an earlier page has a gap, the controller refuses to append it. Offer a manual reload.
In the example the host requests up to three visible rows on the next authorized `read` and calls
`controller.reconnect()` once. At revision 6 Conversations hides line 254 and marks every page incomplete.
The earlier page contains line 255. The fresh snapshot restores lines 253, 255 and 256 with the gap still
visible. Line 254 stays hidden.

For the same ticket opening, a malformed replacement at the current or a newer valid revision retires
the old scoped history. With an unchanged grant an older or invalid revision is stale and a connection
failure leaves dated evidence available. A changed grant retires the old history even if the revision
lags. Explicit denial immediately clears the selection’s evidence.

## Keep a reference with its row

Use the [full panel](../src/view.ts) when earlier rows need pictures, steps or past decisions.
The conversation slot alone has no paged history. The dialog keeps its heading, safe links, refresh,
dismissal and focus handling. The panel replaces the **whole body**, including other slots. Restore
the ticket sections from `panel.detail`, including checks, holds and their missing or historical states.
Supply the history controls, gap notices, accessible labels, media fallback and reader position.
Keep any drafts with the host. Leave the standard body in place when only text is needed.

1. Have each owner supply only visible references in the same authorized observation as the scoped
   snapshot. The host keeps its index for that read and gives Ticket Details only the text rows.
   Bind each lookup to project, repository, ticket, opening generation, `historyGrant`, revision,
   source, attempt and entry ID. The grant comes from the accepted read. A panel has no grant of its
   own. Use [Conversations](../../conversations/history.ts) for an exact account, run, session, attempt
   and child if present. A ticket-wide source needs no session and uses an explicit null attempt.
   Never infer a match from nearby text, position or time.
2. Use `panel.history` initially. Replace that source in the panel copy with the result of
   `await panel.loadEarlier(source)`. Discard a null result. Paging keeps the panel mounted.
   An exact overlap appears once when the ID is unique on both sides. The controller refuses the
   whole page if an ID repeats within it, matches multiple visible rows or matches a row with a
   different attempt, text or displayed timestamp. The controller compares timestamps after normalization.
   A missing or invalid `atMs` becomes `null` on either side. A valid value is a nonnegative safe integer.
   On refusal the cursor stays put and its refresh hint expires. Duplicate IDs in a fresh snapshot leave
   the text visible with a gap. Unrelated pages can still extend that window.
   Show the gap and suppress references for that source until a complete authorized read resolves it.
3. Check the owner's current permission and `panel.current()` before revealing a reference.
   The host resolves held media. If a visible picture fails, keep the words and show an unavailable
   image. A withheld reference supplies neither a target nor a count. Workflows owns steps.
   [Request](https://github.com/aiur-team/aiur/issues/10295) owns the complete decision at its own
   revision. Preview the historical ratings only. Never submit, infer approval or use the current worker.
4. Drop the index and cancel pending work on `panel.signal` abort. A withdrawal or correction needs a
   fresh authorized read and a new revision. Retire a changed grant immediately, even at the same
   revision. A denied page clears protected history. On stream loss show dated text only. Reconnect
   with a fresh authorized index to pick up any withdrawals during the interruption.
   Never reuse the previous index across panels or viewers. No second conversation store or fetch is needed.

## Compare and roll back

Run `node scripts/packages/check.mts conversations ticket-details`. In the 256-entry fixture each reader opens
revision 3, loads one earlier entry and receives ten notices for revision 4. Each makes three held journal reads.
The ordinary reader shows one entry after refresh. The scoped reader shows two, then observes an edit,
a withdrawal, the manual recovery and a refusal. Those steps bring the combined count to ten journal loads.
The expired cursor and the refusal require no journal load.

The installed case also mounts the real panel with a simulated DOM, host and owners. It compares identical
IDs across transcripts, games and openings, a refused overlap, a corrected decision and late pages after
a grant or revision change. The [controller tests](../src/controller.test.ts) check the cursor, gap and
refresh hint directly. [BO-59](../../../docs/formal/BO-59.mts) models selection and request identity
for one page per source. It omits reference lookup, duplicate IDs and rendering. Neither check exercises
live permissions, asset resolution or production review effects.

To roll back, dispose the custom panel and discard its index. Reopen the default dialog with a fresh
authorized read. To disable range restoration too, use the original two-argument `read` and omit
`historyGrant` from snapshots and pages.
The controller keeps earlier pages at the same revision and starts from the newest page on a new revision.
