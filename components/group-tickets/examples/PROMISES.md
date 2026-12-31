# Pick up an interrupted promise

A worker stopped eleven minutes into a freeze. At the next login the creator sees the open promise as **queued, paused**. The tracker still says `in_progress` because the worker actually launched. If a checkpoint turns up later, the creator sees that progress under the same attempt.

Use [`recoverPromise`](../src/promises.ts) inside a trusted host. It reads one authorized outcome step. It never starts or replaces a worker, changes a claim, edits a ticket, sends a message or decides delivery of the promised result.

## Keep one record across logins

Before launch, save the [agreed end](ACCEPTANCE.md) and the link to this ticket in its existing journal. Keep the original scope, ticket reference and generation, outcome and version, work key, attempt, claim generation, recipient and destination. The destination is an immutable handle to one exact Message Delivery direction. Keep the original address and message body private. A different account, channel, session, listener attempt or route needs a new decision from the owner.

At login and on every retry, authenticate the reader and check access and expiry before loading any private record. A destination cannot identify a reader. If the read grant depends on a route, require that exact route first. An independent ticket grant remains valid within its own scope.

Join the authorized links and owners’ facts at one revision of the [ticket journal](../src/reconcile.ts). Use the work key as the step ID. Return only opaque references visible to this reader, including linked PRs. Mark incomplete evidence or withhold the grant.

```ts
import { recoverPromise } from '@aiur/group-tickets/promises'

// In a current, authorized read of one saved step
const { scope, ref, generation, outcome, version, workKey, attempt } = link
const request = { scope, ref, generation, outcome, version, workKey, attempt, actor }
const result = recoverPromise(request, journal, grant)
```

Sample `atMs` under the same lock as the facts and the reader’s grant. Time and grant expiry use milliseconds on one clock. The host authenticates the reader, ticket, active outcome and audience on every read. Give `null` on denial. Set `notify` only with current permission to notify the saved recipient at that destination. Keep access current through disclosure.

Runner must confirm the launch, stopped attempt and cause. Use `stop: null` for an unconfirmed cause and `report: null` for a missing report. An expired lease or a missed heartbeat proves no stop. Work Claims supplies the current holder and generation. For `self`, verify the original holder and supply the observed generation. For `free`, confirm absence and supply `null`. An ambiguous or competing claim holds the work. A complete report uses `null` for confirmed absence of progress or a branch. Keep the published head and PRs in the journal.

| Result | What the next reader sees |
| --- | --- |
| `withheld` | Nothing. Omit the row and any prior receipt. |
| `unresolved` | A hold and a reason. Retain known references. A stale report supplies none. Ticket-wide gaps, a missing work key or unknown prerequisites on this step prevent requeue and notice. Prerequisite gaps on other steps stay local. |
| `interrupted` | The existing PR, branch or progress, with the other saved references. Only a confirmed interruption with none of these shows `queued`. A freeze, a block on this step and a spending stop still hold. |

`queued` describes outstanding work. It grants no priority or permission to dispatch. [Ticket decisions](../src/decide.ts), admission, spending permission and [acceptance](ACCEPTANCE.md) stay with their owners. A notification receipt says nothing about completion.

## Recover one notice

Keep the full destination history for each scoped ticket generation, attempt and recipient, including unsettled, replaced and withdrawn links. Every link must name the same immutable destination. Withhold the grant if history is incomplete. An old link can reveal a conflict but grants no access.

Use the optional `notice` only inside the authorized host. Its message ID stays the same across readers, revisions and promises sharing one interruption and recipient. Under the [Message Delivery](../../message-delivery/receipts.ts) lock, repeat the authorized read and match the whole notice before loading its destination. Before reading a receipt or sending, confirm the saved recipient matches the notice and the current direction matches the saved one. Check read and send authority separately. A route change can leave a saved receipt inaccessible.

The SQLite example uses a lock timeout of 0 ms. If another writer holds the file, `SQLITE_BUSY` at `BEGIN IMMEDIATE` returns `unavailable` before any private read or write. Let the caller retry later with the same notice. Other acquisition errors propagate. Roll back only a transaction this call started. After acquiring the lock, check the current clock, grants, ticket and destination again. A revoked reader gets `locked` without a receipt lookup.

Commit issuance and the local queue entry together. If the host saves `issued` and crashes before enqueueing, replay sees `issued` and skips enqueueing, stranding the notice. A lost reply after commit can also return `unavailable`. On retry, queue only if the complete journal for the original direction and key proves the notice was never issued.

For an external sender, persist issuance before dispatch. If the endpoint accepts the notice and the host crashes before recording issuance, a retry sees no record and can send a duplicate. A local rollback cannot undo the send. Recheck authority and the original route at the send boundary and keep them current through dispatch.

Before reconciling an uncertain result, recheck access to the saved recipient and direction. Require authenticated endpoint evidence for the original key. Without it, keep the receipt unknown and do not resend.

## Replay the handoff

Run `node scripts/packages/check.mts group-tickets message-delivery` from the V1 root. The [installed caller](../../../scripts/packages/cases/interrupted-promises.handoff.test.mjs) holds a write lock on one connection while another tries the same notice. It revokes access before unlocking, then restores it for a retry whose reply is lost. A second login finds two promises, a checkpoint, then a branch and PR, and one queued notice. It also tries stale facts and a changed destination.

The packages and SQLite records are real. Tracker, Runner, Work Claims, grants, clock and endpoint observations are fixtures. No message leaves the local queue. The host must ensure durable storage, current facts and atomic access checks. A stale copy of a whole store can look consistent. This case cannot establish live delivery, concurrent host safety or the wider [Intake handoff](https://github.com/aiur-team/aiur/issues/10232).
