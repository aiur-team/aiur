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
   It returns at most one ID per source, limited to 256 UTF-16 code units. It carries no text or cursor.
4. Use the current authorized journal to return one fresh page through that ID, capped at 200 entries in
   the example. Use the normal newest page when no ID is available. If the ID disappeared, is hidden or is
   out of reach, show only current rows and mark a gap. Use the new cursor for any manual reload.
   Refresh needs no second conversation copy, remote call or automatic page request.

## Compare and roll back

Run `node scripts/packages/check.mts conversations ticket-details`. In the 256-entry fixture each reader opens
revision 3, loads one earlier entry and receives ten notices for revision 4. Each makes three held journal reads.
The ordinary reader shows one entry after refresh. The scoped reader shows two, then observes an edit,
a withdrawal and a refusal. The expired cursor is rejected before loading rows.

To roll back, reopen with the original two-argument `read` and omit `historyGrant` from snapshots and pages.
The controller keeps earlier pages at the same revision and starts from the newest page on a new revision.
