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

Release 5 goes live on another target, then on the right one while nobody listens. Five minutes later, a new process finds it. The simulated queue moves the ticket back to rank 3 and nothing starts. The rules, the two SQLite files and the event journal are real. The ticket, its queue and grant, the releases and the clock are simulated.

## Use it in a host

1. Keep `deferrals`, `deferralReceipts` and `priority` in the ticket record that [`reconcileTicket`](../src/reconcile.ts) uses. One lock covers the record and the caller's grant. `priority` is a copy of what the queue shows.
2. Call `deferTicket` with a reason, a review time and the end. Give `step` to hold only that step. To renew a hold, name its version in `replaces`.
3. Call `checkDeferrals` after an event, after a restart and at `nextCheckAtMs`. `catchUpMs` changes the five minutes. After `withheld` or `uncertain`, call it again within the same interval.
4. If the result has `restore`, ask the queue for this rank. Use its `version` as the key and check that the decision is still the same. The proposal is repeated until `priority` shows the rank, so a lost reply loses nothing.
5. Ask [`decide`](../src/decide.ts) what may happen next. Admission and launch stay with their owners.

## What you can rely on

- An event only starts a check. The owner's record for the exact end must prove it. An unreadable owner keeps the hold and shows it as `unknown`.
- A fact belongs to one version of a hold. If the hold was renewed during the lookup, the new version stays.
- Pauses, blocks, labels, prerequisites and other holds stay. The right to end a hold is checked again when the result is saved.
- The receipt of the last hold keeps the old rank with its decision. If someone decided on the rank in the meantime, nothing is proposed. The queue alone changes the order. An automatic move must keep the old `decision`, and a decision must bring a new one.
- `decide` lists a hold without a testable end, and one past its review time, under `review`. Both still hold.

This package has no timer and no listener of its own. The host must call the check and enforce a timeout on each lookup.
