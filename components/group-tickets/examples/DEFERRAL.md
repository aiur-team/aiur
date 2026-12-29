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
3. Call `checkDeferrals` after an event, after a restart and at `nextCheckAtMs`. `catchUpMs` changes the five minutes. After `withheld` or `uncertain`, call it again within the same interval.
4. If the result has `restore`, ask the queue for this rank. See [what the queue must check](#apply-a-proposal-in-the-queue). If the queue misses it, the check at `nextCheckAtMs` proposes it again without an event. That stops when `priority` shows the rank, `applied` or a newer decision, and then `nextCheckAtMs` is gone too.
5. Ask [`decide`](../src/decide.ts) what may happen next. Admission and launch stay with their owners.

## Apply a proposal in the queue

A proposal can reach the queue late, also after a newer one. Comparing it with the last applied version is not enough, because an older version was perhaps never applied. In one step with the ticket record and the rank, the queue must check that:

- the request names this ticket and generation;
- the ticket is known to be open;
- no managed hold is left in `deferrals`;
- the decision is still the same;
- the version and rank are exactly what `currentProposal` returns, so nothing newer has replaced or answered them.

Only then it saves the rank and `applied` together. Otherwise it changes nothing. A pause, a block or a missing prerequisite does not stop the rank from returning. Those stops belong to admission, so a returned rank starts nothing.

`applyRestore` in the [example](deferral.mts) shows this with a simulated queue. It works because the example keeps the rank in the ticket record. A queue with its own store needs another way to make this one step, and that is not part of this package.

## What you can rely on

- An event only starts a check. The owner's record for the exact end must prove it. An unreadable owner keeps the hold and shows it as `unknown`.
- A fact from an owner belongs to one version of a hold. If the hold was renewed during the lookup, that fact never ends the new version. If the new version waits for a date that the clock of the ticket store has already reached, the same check ends it on that date.
- Pauses, blocks, labels, prerequisites and other holds stay. The right to end a hold is checked again when the result is saved.
- Every ended hold keeps the rank and the decision that it had saved. Once no hold is left, the newest one under the current decision is proposed. A rank that returned is used up, and a new hold saves the current one. The queue alone changes the order and writes `applied`. An automatic move must keep the old `decision`, and a decision must bring a new one.
- `decide` lists a hold without a testable end, and one past its review time, under `review`. Both still hold.

## Limits

- **Timing** · This package has no timer and no listener. The host must call the check and enforce a timeout on each lookup. `nextCheckAtMs` counts from the first look at the ticket, so a slow lookup does not add to it. If the lookup took longer than the interval, the next check is due at once.
- **Delivery** · A proposal is no delivery. Without `applied`, a rank that returned and moved on between two checks is proposed again. If the ticket is already at the saved rank when the last hold ends, nothing is proposed, so the queue must not move it down afterwards because of the old hold.
