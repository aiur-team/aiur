# Resolve routine waits

A creator permits an Executor to answer routine layout questions. Keep visual sign-off, a spending stop and a manual hold visible. A new login sees the same decisions.

| Owner | Responsibility |
| --- | --- |
| Host | Authenticate the person and the Executor. Resolve current grants, protections, reminder times and route health under the Request writer's lock. |
| [Request](../request-service/waits.ts) | Show that person's blocking decisions. Recheck each revision and record an authorized choice through [respond](../request-service/respond.ts). |
| [Attention Inbox](../../attention-inbox/src/inbox.ts) | Combine scoped references with other work. Read a question only through its owner. |
| [Message Delivery](../../message-delivery/receipts.ts) | Keep the original recipient and one receipt for each scheduled reminder. |
| Workflow | Decide which step, if any, a saved Command releases. |

## Check one person’s waits

```ts
import { applyStanding, listWaits, type WaitAuthority } from '@aiur/request-service/waits'

declare const host: WaitAuthority
const page = listWaits(host)
const results = typeof page === 'object' && page.complete
  ? page.items.filter(wait => wait.decision === 'covered').map(wait => applyStanding(host, wait))
  : []
```

Pass the page directly to the Inbox requests reader for this project. A route can be unreachable or unknown. Keep the question visible. The default is to stay blocked. Optional feedback remains in the [general Request list](../request-service/open.ts).

## Check on a silent person

`lead` opens a question for `reader` with a follow-up time of 20, and the reader says nothing. At 25 the reader's own list shows the wait. The list of waits for `lead` is complete and empty, because it holds only questions that `lead` must answer. If the reader cannot be reached, no reminder is due either.

Name one person who checks next in `FollowUp.checker`. That person reads their own list:

```ts
import { listChecks, type WaitAuthority } from '@aiur/request-service/waits'

declare const host: WaitAuthority
const page = listChecks(host)
const overdue = typeof page === 'object' ? page.items.filter(check => check.due) : []
```

- **Due** · From `remindAtMs` on, while no answer is saved. That also covers a person who is still working on it, a route that is down and a standing instruction that nobody has applied.
- **Who** · Resolve the checker under the Request lock on every read. Use the [Attention Inbox](../../attention-inbox/src/assignment.ts) handler if there is one who is neither the responder nor the Executor named in the question. Otherwise use the present holder of the project's follow-up role. Save no second owner.
- **All facts** · Supply the follow-up facts of every open question in the project. With the facts of one person only, the other questions look as if nobody checks them.
- **Complete** · It means that this person has nothing else to check. It does not mean that nothing is overdue in the project. If the checker ignores the list too, another lead still gets a complete empty page. A backup sees the question only once the host names them.
- **Incomplete for everyone** · A question has no checker, or only its responder or named Executor. Or its record is in doubt: a history gap, a lost or damaged answer, an opening that does not match or lies in the future, or a receipt or notice of a question or revision that is gone. The page never says which question it is. A checker keeps their own row, and it stays due.
- **Incomplete for the checker only** · The time is missing. The row has `dueAtMs: null`.
- **No rights** · A check lets nobody answer, approve, remind or release a step. Read the question through its owner with your own permission.
- **Unavailable for everyone** · One saved question is malformed: Request would not open it like that. That counts for an optional or answered question too, because it could hide an open one.

Three cases cannot be detected, so the host must declare the gap:

- A lost answer that left no receipt or notice. The question looks unanswered and stays due.
- A lost question or revision that left no receipt or notice. Nobody sees it, and the page can be complete.
- An ordinary blocking question that was rewritten into a valid optional one with the same options. Its saved hash covers only the options. The hash of a review covers the whole question.

Nothing calls this list by itself. A host has to read it on a schedule.

## Find a changed provisional answer

A layout question let work go ahead with `compact`. The creator later chose `wide`, and the notice was lost. The question is answered, so `request.list` no longer shows it. Nothing was blocked, so neither `request.revisions` nor the waits show it.

```ts
import { request, type Authority } from '@aiur/request-service/open'

declare const reader: Authority & { readonly project: string }
const page = request.changes(reader, { limit: 20 })
```

- **Listed** · The newest revision of a nonblocking question whose saved answer differs from its provisional option. The same answer is not listed. Whole reviews and blocking questions keep their own readers.
- **Still there** · Reading clears nothing. The entry stays until a newer revision replaces the question, so keep `reference` to skip a change you already handled. It names one exact answer in one project.
- **Replaced** · A newer revision ends the current change. `request.read(reader, id, 1)` still returns the first revision with its old answer. That is history, not work to do now.
- **More than one page** · Pass `next` as the cursor to handle entries in turn. Several pages never prove that you saw them all, even when the number you saw equals `total`: one entry can be replaced while another arrives behind the cursor. An entry that was listed before you started and did not change is always included if you start without a cursor and follow every `next`. For the whole list, read again without a cursor and with a larger positive `limit` that the host allows. `total` can be 0 by then, so never pass it as the limit. If the result is refused, unavailable, partial or still has a `next`, the whole list stays unconfirmed.
- **Partial** · `coverage.complete: false` means some evidence in this project is missing or contradictory. The listed rows have intact evidence, but may already be replaced. An empty partial page never means that nothing changed. Recover the history first.

Before acting, check both again:

1. A fresh complete page without a cursor or `next` still lists the same `reference`.
2. `request.read(reader, id)` without a revision shows the same revision, `evidenceHash`, `command_id` and choice.

If either differs, drop the old entry. If either can't be read, hold the action. Both are separate reads, so keep the host's own check of the current state in place until the effect is done. A read of a named revision keeps succeeding after a replacement, so it can't confirm that a change is current. An entry reports a choice. It approves nothing and starts no work.

### Give it to one coordinator

Show each entry in the [Attention Inbox](../../attention-inbox/src/inbox.ts) as a `changes` row: `object` is the `reference`, `createdMs` is `null` and `open` is `true`. Mark the page incomplete if it is partial, was read with a cursor or has a `next`. One coordinator then takes the row with [takeCase](../../attention-inbox/src/assignment.ts). The other gets `taken`, and a retry with the same key returns the first receipt.

- **Who** · The host permits project coordinators. The entry names no author, and [request.revisions](../request-service/open.ts) still sends a review to its author.
- **Current** · In the lock that saves the assignment, the host reads `request.changes` again. Return `unavailable` unless the page is complete, without a cursor or `next`. A host that reuses an earlier list confirms answers that were already replaced. More entries than the host's largest `limit`, or one damaged question, therefore stop every `changes` take in the project until that is fixed.
- **Replaced** · A newer question makes the old row `stale`, also for its holder. A different answer gets a new `reference` and can go to either coordinator.
- **Still visible** · Taking a row hides it from nobody and finishes nothing. It stays until a newer revision, so the holder keeps the `reference` after handling it. These rows have no age and can fill a short list ahead of incidents and reviews without an age. Read `changes` in its own Inbox query.
- **Access lost** · The holder's retry is `denied`. The other coordinator still gets `taken` until an operator, who must be a permitted coordinator too, reassigns the receipt. The receipt does not say whether the work was done. Check that before repeating it.

## Resolve the signer on every read

Under the Request lock, supply `WaitContext.signer` only if this host can exercise `request:respond` for this user and project **and** the Executor has effective delegation. Omit the signer if either fact is denied or unknown. Check both again when applying a standing instruction, including on a retry.

Suppose a routine choice has a matching instruction and a reachable reminder due at 10 ms. At 12 ms a login can still read but has lost permission to answer. Supplying the old signer tells `listWaits` the choice is `covered` and suppresses the reminder, even though `applyStanding` will be refused. Omit the signer and the open choice shows `delegation required` with `reminderDue: true`. The Inbox keeps its link.

A read-only session may see that hint while another session can answer. Designate one host to decide reminders for the person and project. It reads the wait again under its own current grants. If it can apply the instruction, it skips the reminder even when a viewer saw one due.

## Supply the facts

- Bind the host to one authorized user and project. Check the requested permission on every transaction. Refuse an unauthorized write before calling the decision.
- Resolve each policy against the exact opening receipt. Use a current explicit instruction for one choice, executor, step, revision, evidence and set of options. An expired instruction, broad preference, missing history or silence cannot grant consent.
- A write can return `unavailable` because the journal could not be read. That alone says nothing about permission. Check the current grant and the saved answer again. After a lost reply, an authorized retry with the same reference recovers the Command. A human answer that already won stays in place. Re-read after a conflict.
- Treat `reminderDue` as a hint. Use one reminder owner and receipt store across logins. At dispatch, recheck its send permission, the recipient, route, schedule and current wait under the same lock. Skip the ping if the choice is now covered or answered. A route becoming available does not prove delivery.
- If a review no longer matches its saved choices or answer, show it as incomplete. Reconcile the original record before reminding anyone.
- A retry receipt or notification for a missing answer blocks a new choice and any reminder. Request checks the retained records once per list. If the host loses every trace, it must mark the gap.

## Run the example

```sh
node --test components/request/request-service/waits.test.ts
node components/verify/tools/check.mts 9117
node scripts/packages/check.mts request-service attention-inbox message-delivery
```

The [installed example](../../../scripts/packages/cases/standing-decisions.handoff.test.mjs) uses the three packages above with a simulated host, clock, storage and endpoint.

- Withdraw response permission after reading. Two sessions see the open decision. The authorized reminder owner records one ping across retries. Restore permission and record one answer.
- Restore delegation before dispatch. No stale ping goes out. A human answer wins the race with the planned standing choice.
- Lose one of two routine replies. A new authorized session recovers the saved answer without a second notification.
- Answer, revoke access or lose the route between planning and dispatch. Each blocks the ping.
- Restore the route and retry from another session. One ping is recorded.
- Leave a question unanswered without a route. The person named to check it finds it, also after a change of lead. Without such a person no page is complete.

The [changed-answer example](../../../scripts/packages/cases/provisional-changes.handoff.test.mjs) loses the reply and the notice. A second coordinator finds the change once, across two retries. Then two coordinators see one Inbox row and one takes it. A review in the same project still goes to its author.

The simulated logins share a Request journal and a reminder owner. Sessions can have different rights. The owner keeps the final read and dispatch in one synchronous transaction. The coordinators in the changed-answer example use two connections to one file, one call after another. Real grants, scheduling, live delivery and cross-process locking remain untested.
