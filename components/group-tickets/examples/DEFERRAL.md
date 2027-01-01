# Hold work until something exact happens

`checkDeferrals` lets held work come back on its own. Every hold names one exact end, so nobody has to remember it. A plain "later" is refused.

| End | Fields | Ends when |
| --- | --- | --- |
| `date` | `atMs` | The clock of the ticket store reaches it |
| `release` | `target`, `release` | The release owner says that this release was live on this target |
| `landing` | `target`, `pull`, `head` | The landing owner says that this head landed there |
| `answer` | `request`, `revision`, `choice` | The request owner recorded this choice from an authorized person |

## Try it

In a trusted checkout with Node 24.2 or later:

```bash
node components/group-tickets/examples/deferral.mts
```

Release 5 goes live on another target, then on the right one while nobody listens. The ticket store closes, opens again and finds it at a check five minutes later. The simulated queue applies the proposal once, and nothing starts. Everything runs in one process, so this is no proof for two. The rules, the two SQLite files and the event journal are real. The ticket, its queue and grant, the releases and the clock are simulated.

## Use it in a host

1. Keep `deferrals`, `deferralReceipts` and `priority` in the ticket record that [`reconcileTicket`](../src/reconcile.ts) uses. Keep one record per scope, ticket and generation. A ticket that opens again starts a new one without the old holds. One lock covers the record and the caller's grant. `priority` is a copy of what the queue shows, with its record of the last proposal that it applied in `applied`.
2. Call `deferTicket` with a reason, a review time and the end. Give `step` to hold only that step. To renew a hold, name its version in `replaces`.
3. In the step that saves a new or renewed hold, also save the time of its first check. That is the date of a `date` end or five minutes from now, whichever is earlier, or the check that is already planned if that comes first. Do this before you wait for any event, because the first event can be the one that gets lost. If the host cannot start a check at a saved time, it must say so when someone asks for a hold.
4. Call `checkDeferrals` at that time, after an event, after a restart and at `nextCheckAtMs`. `catchUpMs` changes the five minutes. After `withheld` or `uncertain`, call it again within the same interval.
5. Save `nextCheckAtMs` in the step that saves the result of the check. The `transact` of your store sees it in the answer. A `checked` answer without it clears the planned check, and any other answer leaves it as it is. Never save it afterwards in a step of its own. Someone can start or renew a hold in between, and the late answer would then replace or clear the first check of that hold.
6. If the result has `restore`, ask the queue for this rank. See [what the queue must check](#apply-a-proposal-in-the-queue). If the queue misses it, the check at `nextCheckAtMs` proposes it again without an event. That stops when `priority` shows this version as `applied` or a newer decision, and then `nextCheckAtMs` is gone too. A ticket that already is at its old rank gets a proposal as well, because an automatic move can reach that rank by chance.
7. If the result has `unclear`, show those versions to a person. A rank may have returned already, and the saved history cannot show it. Nothing is proposed, and a new hold gets `uncertain` and saves nothing. The ticket can still go on. See [unclear history](#limits).
8. Ask [`decide`](../src/decide.ts) what may happen next. Admission and launch stay with their owners.

## Run one pass over the saved times

[`due-check.mts`](due-check.mts) is a small host for steps 3 to 7. It keeps the tickets, the queue and all receipts in one SQLite file, looks at every ticket once and exits. It prints one line for each ticket that waits for a check.

```bash
node components/group-tickets/examples/due-check.mts TICKETS.db RELEASES.db
```

| `status` | Meaning |
| --- | --- |
| `checked` | The time was reached. `queue` has the outcome or refusal of the queue if a rank had to return. Show `unclear` to a person, as in step 7 |
| `later` | The check is planned for `dueMs`. Nothing was read or changed |
| `missing time` | The ticket still needs a check, or nobody can tell, and none is planned. Nothing was changed, also if its end was reached. Show it to a person |
| `withheld` or `uncertain` | The check had no right or no clear answer, or the ticket has left the queue. The time stays due for the next pass. Show a repeated one to a person |

Your host still has to fill both files with `openHost`, `deferTicket` and `openReleases`, or its own stores. **It also has to start every pass, notice when none runs, and limit each lookup of a release.** The grants and the release owner here are simulated. Use this for independent holds only, with one scope and one record per ticket. Its file is no shared store for two machines.

The [tests](due-check.test.mts) use separate processes and a given clock. They cover a killed process, a missed release, two passes at once and a newer decision.

## Apply a proposal in the queue

A proposal can reach the queue late, also after a newer one. Comparing it with the last applied version is not enough, because an older version was perhaps never applied. In one step with the ticket record and the rank, the queue must check that:

- the request names this ticket and generation;
- the ticket is known to be open;
- no managed hold is left in `deferrals`;
- the decision is still the same;
- the version and rank are exactly what `currentProposal` returns, so nothing newer has replaced or answered them.

Only then it saves the rank and `applied` together, also if the ticket is at that rank already. Otherwise it changes nothing. A pause, a block or a missing prerequisite does not stop the rank from returning. Those stops belong to admission, so a returned rank starts nothing.

[`restoreRank`](../../group-queue/src/restore.ts) of `@aiur/group-queue` makes these checks for a queue that uses `commitQueue`. Send it the proposal with the work key and the ticket. One lock must cover the queue, its grant and the ticket record. If they are in different stores, do not use it. The host also protects the saved receipts. `restoreRank` trusts them, so nothing else may write, change or remove one.

| Answer | What the host does |
| --- | --- |
| A receipt with `applied` | Nothing more. With this queue revision, the ticket was at its effective rank, based on the original order for related tickets. If every affected key was there already, the order and revision stayed |
| A receipt with `superseded` | Nothing more. A newer decision counts, and the queue kept its order |
| `unavailable` | Send the same request again. The receipt answers if the first one was saved |
| `stale` | Do not send it again. Wait for the next check |
| `denied`, `invalid` or `conflict` | Show it to a person. Nothing moved |

For an independent hold, a rank is a place in the queue. If other work was added or finished in the meantime, the ticket returns to the same place, not between the same neighbours. If the queue is too short for the saved rank, the ticket gets the last place, and that counts as `applied` too. A ticket whose return would split or reorder a group gets `invalid`.

The [restore tests](../../group-queue/src/restore.test.ts) run this without any event. The release is missed, the first delivery fails, and the saved check times still bring the ticket back once. `applyRestore` in the [example](deferral.mts) shows the same checks with a simulated queue.

## Return related tickets

Start with `A B C D E F`. Hold B, C and D for the same release. If each moves down immediately, each can observe rank 1 at its own hold. Record the **Queue revision before the first move**. Link the affected work keys and exact hold versions to it under the queue lock. Never infer membership from matching ranks, release names or arrival times.

| Locked read | Authority and result |
| --- | --- |
| `before(revision)` | Queue returns its immutable `queue`, `revision`, original `order` and related `members`. Each member has the work key, ticket incarnation and exact saved restore fields from the hold record. Set `complete` only for a complete join. |
| `ticket(work, version).batch` | Return the first revision and a state derived from Ticket Handling and Queue evidence at this read. Store no second list of current priorities. |
| `pending` | The hold is still active or its proposal has no result. Only the incoming, current proposal can move now. |
| `applied` | The ticket is still open. Its `priority.applied` names this incarnation, hold version and original decision. Queue still needs the matching receipt, even after a later decision. |
| `retired` | The owner confirmed removal, closure, replacement, renewal or a new incarnation. Keep the old link as evidence. Do not move the replacement. |
| `'single'` | This hold has no related returns. Older single-ticket hosts can omit both `batch` and `before`. |

Keep the latest decision separate from the original one. A verified change excludes that ticket from the move. An explicit reorder must update the decision on every affected ticket. Other work keeps its relative order, with no guarantee of an absolute position.

If closure is unknown, return `null` for the batch even when there is no proposal. Queue returns `unavailable` so the host retries. Confirmed closure retires a sibling and makes a fresh request for that closed ticket `stale`.

Missing links, partial history or contradictory decisions also require recovery. Keep the original order and receipts until all related returns and retries are settled. Never silently switch a related hold to single mode.

A fresh return puts all still eligible earlier returns back in their original positions too. If B moved down again, a retry of B only reads its receipt. A new return of C restores B and C. D completes `A B C D E F`. Other keys keep their current relative order. A shorter queue packs late returns at the end in original order. A newer owner decision takes precedence. Work still needs separate admission.

[Installed example](../../../scripts/packages/cases/resume.test.mjs) · [Queue cases](../../group-queue/src/shared-returns.test.ts) · [Bounded model](../../../docs/formal/BO-29.mts)

## What you can rely on

- An event only starts a check. The owner's record for the exact end must prove it. An unreadable owner keeps the hold and shows it as `unknown`.
- A fact from an owner belongs to one version of a hold. If the hold was renewed during the lookup, that fact never ends the new version. If the new version waits for a date that the clock of the ticket store has already reached, the same check ends it on that date.
- Pauses, blocks, labels, prerequisites and other holds stay. The right to end a hold is checked again when the result is saved.
- Every ended hold keeps the rank and the decision that it had saved. Once no hold is left, the newest one under the current decision is proposed. A rank that the queue recorded as `applied` is used up, and a new hold saves the current one. The queue alone changes the order and writes `applied`. An automatic move must keep the old `decision`, and a decision must bring a new one.
- `decide` lists a hold without a testable end, and one past its review time, under `review`. Both still hold.

## Limits

- **Timing** · This package has no timer and no listener. The host must call the check and enforce a timeout on each lookup. `nextCheckAtMs` counts from the first look at the ticket, so a slow lookup does not add to it. If the lookup took longer than the interval, the next check is due at once.
- **Order of the holds** · Each receipt saves its `position`, so a store can reload `deferralReceipts` in any order. Save the field with the receipt, and never remove or renumber one while its ticket is open. Save `copied` too. It marks a hold whose rank came from an open hold without a proven one: an older hold, one with a lost receipt, or another copy. Its place in the order is known, but beside an applied hold its rank may be used already. Older receipts have no position. Then only a link counts, which is a request that names the version of the other hold in `revision` or `replaces`, or the free places if no receipt is known to be lost. Clock times are not used.
- **Updating from a version without `position`** · An older version ignores `position` and `copied`. If it reads a ticket after the first new receipt, it can propose a used rank again or settle one that is still owed, without a sign. So stop or fence every older reader and writer before the first new write. Then update the Queue transaction, which compares each request with `currentProposal`, together with everything that saves holds or runs checks. Save receipts whole, with `position`, `copied` and `rebuilt`: without `copied`, a used rank can return again. This package does not detect an older version, so the host must do this.
- **Going back to an older version** · An older version of this package saves receipts without a position. If it adds one and an old receipt is lost too, the result can look like receipts from before the update, and the order can be wrong. So do not go back while a ticket has open or unanswered holds.
- **Unclear history** · `unclear` names the versions to compare with the receipts of the queue. Until that is done, the check repeats and nothing moves. A lost receipt does not always cause this. If a hold is renewed after its receipt got lost and nothing was applied, the renewal still returns the rank.

  | What is missing | What the owner of the record can do |
  | --- | --- |
  | The order of ended holds | Add the proven `position` to every receipt of this ticket |
  | Whether a hold from before positions still has a rank to return, beside an applied one | Decide the rank again. Do not add positions. An older version could apply the first of two overlapping holds, and that one return answered both |
  | Whether an older version was right to mark a hold without a position as `settled` | Decide the rank again. That version settled everything before the applied hold in its map, also a newer one. Only the applied hold, and one that a link proves older, count as used |
  | Agreement: a position or version appears twice, or a link contradicts a position | Correct the wrong value from proof. Holds under a later `decision` go on without it |
  | The receipt of a version in `priority.applied` | Put the original receipt back |
  | The receipt of a hold that has ended since. The check kept its rank in a receipt with `rebuilt` | Replace that receipt with the original one, and keep its `ended` |

  If nobody can prove it, a person decides the rank again. That brings a new `decision` and ends the question.
- **Many holds** · The time of a check grows with the square of the number of receipts on one ticket.
- **Older data** · An earlier version of this example also set `settled` when the ticket only stood at its saved rank. Such an entry does not prove that the queue has a receipt. Its owner should compare it with the receipts of the queue and the newest decision. Do not clear `settled` or send the old proposal again without that check.
- **Delivery** · A proposal is no delivery. Until the queue saves `applied`, the proposal repeats at every check, also for a ticket that never moved. Nothing here raises an alarm.
