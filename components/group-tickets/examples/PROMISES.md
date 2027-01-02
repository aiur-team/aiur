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

## Tell a slow worker from one who waits for you

A worker agreed to 30 minutes, with 10 minutes of grace, and submitted after 10. The review took 20. At minute 45 they used 25 minutes of their own, so nobody needs to ask yet. That changes at minute 60. Without the submission it would be minute 40.

The [turnaround example](turnaround.mts) reads this for one ticket, attempt and claim generation. It needs the agreement from pickup, the revisions and what the project saved about submissions, heads and blocking Requests. An internal and an outside worker get the same answer.

| Fact | Effect |
| --- | --- |
| The project saved a blocking submission for an exact head | The wait starts, also if nobody ever answers. Sending the same head again keeps the first time. |
| Receipt, acceptance, approval or a passed check | None. Receipt and acceptance are shown beside the wait. |
| Findings or a failed required check on that head, landing, withdrawal or a newer head | The wait ends at the time the project saved it. |
| A blocking Request | Counts from its saved time until its saved end. Waits that overlap count once. |
| A new estimate with a reason | Replaces the estimate for the whole work since pickup. This is also how a worker reports a blocker that the project did not save. |
| A poll, or a milestone without a new estimate and a reason | None. |

- `within` means that the agreed time is not used up. An open wait freezes the time that is left, so `dueMs` is null and an unanswered submission can stay `within` without limit. Work that was due before the wait stays `due`. Somebody has to watch the open waits. This example names nobody. The host has to.
- `due` asks for a check. It never says that the worker stopped, and it changes no claim, deadline or message. A claim can expire during a review, because Work Claims does not know about these waits.
- `unknown` names the source and the reason. A missing time that it needs, an incomplete list, a clock behind any saved time, rows that contradict each other or an old head that came back gives no other answer. This also holds for a receipt or an approval that moves nothing. Show it as unknown, never as late. It can last, for example after an old head came back. Somebody has to look at it then. This example names nobody, so the host has to.

Each owner saves its own times. Never fill in a missing one from a worker's message or from the time you read it. Request saves when a question was asked, but not yet when it was answered. So an answered blocking Request gives `unknown` today. Request also names no attempt, so the host has to join the two. Give each revision one row, and close an unanswered one at the time of the next. Two different rows for one revision give `unknown`.

If a failed check later passes on the same head, the turn stays with the worker until a newer head arrives, so `due` can come too early. The same happens if the check failed and passed again before the submission. For example, failed at 8, passed at 9, submitted at 10 and never answered is due at 40. Show the waits beside the result, so that a reader can see why. They show a receipt from before its submission, or an acceptance from before its receipt, just as it was saved. Save the newest time you showed as `lastMs`. A clock that goes back further than that is then noticed. Rows of other claims are not checked for this, so `lastMs` has to cover the whole ticket. Ask only about open promises. Landed work needs no check.

Run `node --test components/group-tickets/examples/turnaround.test.mts`. The Request and the SQLite file are real. The workers, clock, pickup, submissions and answers are simulated.

## Check what a successor still needs

A worker asked you a question and stopped. You answered, and another worker took over. Your saved answer does not show that the new worker got it.

The [successor example](successor.mts) reads one step for the worker that took it over. It shows each question, who still owes an answer, whether this worker received it, and the open repairs with their heads.

| Fact | Result |
| --- | --- |
| A question has no answer | `not ready`, with the person who owes it |
| The receipt says that the answer is held, queued, delivered, failed or superseded, so this attempt has not read it | `not ready`, with the state of the receipt |
| The answer went out, and there is no usable evidence from the endpoint | `unknown`, with the state of the receipt |
| The answer has no link to a message, or the link names another attempt or head, or links contradict each other, such as two answers for one revision | `unknown` |
| Nobody confirmed that the old worker stopped. An expired lease or returned evidence proves nothing | `unknown` |
| The new claim is for other work, or the new attempt is not linked to it and to this ticket | `unknown` |
| The ticket names another owner, another offer may be open, or the new attempt may have stopped | `unknown` |
| The published head is not the head of the PR, or the head changed since the finding | `unknown` |
| The list of questions is missing, is not stated as complete at this ticket revision, or leaves out a question that Request has | `unknown` |

`ready` permits nothing. It does not check whether the ticket is closed, paused or blocked, its prerequisites, a PR that is already merged, or spending. [Ticket decisions](../src/decide.ts), admission, claims and dispatch stay with their owners. An open repair stays visible beside `ready`, because it is the successor's work. `received` says that the turn got the answer, and not that the worker understood it. A read after the deadline still counts and is shown as late. Only questions that block the step are shown. `request.changes` shows a changed answer to one that does not. After the successor publishes another head, the old link no longer counts.

**Two inputs are made up for this example.** No owner on V1 saves the link from an answer to its message, or the statement that a step's list of questions is complete. Never fill them in from IDs that happen to match. The lead names the desk's repository and work key for this ticket as an input. The example compares them and cannot notice a wrong name. Read all facts at one moment. The desk saves its clock on each lookup, so that call writes to the desk's own file.

Run `node --test components/group-tickets/examples/successor.test.mts`. Request, the desk, the delivery receipts and both SQLite files are real. The workers, the stop, the ticket, the links, the clock and the endpoint are simulated.

## Replay the handoff

Run `node scripts/packages/check.mts group-tickets message-delivery` from the V1 root. The [installed caller](../../../scripts/packages/cases/interrupted-promises.handoff.test.mjs) holds a write lock on one connection while another tries the same notice. It revokes access before unlocking, then restores it for a retry whose reply is lost. A second login finds two promises, a checkpoint, then a branch and PR, and one queued notice. It also tries stale facts and a changed destination.

The packages and SQLite records are real. Tracker, Runner, Work Claims, grants, clock and endpoint observations are fixtures. No message leaves the local queue. The host must ensure durable storage, current facts and atomic access checks. A stale copy of a whole store can look consistent. This case cannot establish live delivery, concurrent host safety or the wider [Intake handoff](https://github.com/aiur-team/aiur/issues/10232).
