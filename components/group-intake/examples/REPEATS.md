# Recognize a fault that came back

A fix passed its check on a desktop. Later someone reports the same fault on a phone. [`findRepeat`](../src/repeat.ts) turns a confirmed repeat into one signal for the owners that act on it. It reads the [saved outcomes](OUTCOMES.md) with the rights of the login and writes nothing.

## Decide first what the report is

An agent or a person reads both reports, the old check and its proof. The code never compares words.

| The report is | Do this | Answer |
| --- | --- | --- |
| The same message, delivered again | `recordOutcomes` says `already saved`. Ask again with the same reference | The same signal |
| A reminder, such as “is the door fixed?” | `{ kind: 'reminder' }` | `status` with the outcome. Tell the person |
| Something else | `{ kind: 'new ask' }`, and cover it as [its own outcome](OUTCOMES.md) | `new ask` |
| Perhaps the same | `{ kind: 'unsure' }`, and ask the person | `held` |
| The same fault in another supported place | Record it as an outcome of its own. Its `check` describes the missing case. Then ask with `same fault` | `repeat` or `held` |

Both reports then stay in the private records with their words, and the old check stays with its proof.

## Ask

```ts
import { findRepeat, type RepeatStore } from '@aiur/group-intake/repeat'

declare const store: RepeatStore
const answer = findRepeat({
  project: 'game',
  original: { project: 'game', ref: 'O1', version: 1, workKey: 'door-opens' },
  judged: { kind: 'same fault', report: { project: 'game', ref: 'O2', version: 1 }, missed: { target: 'prod', cohort: 'phone' },
    proof: { ref: 'T1', generation: '1', at: 7, observedMs: 1798560000000 } },
}, store)
```

`proof` names the exact proof that was compared. Keep it for a retry. After `proof changed`, read the newer proof and decide again.

`repeat` holds references only: both outcomes, the ticket, the proof and the missed place. The agreed check and its receipt can name people, so they stay out. Tickets finds them by the `key` and shows them to whoever may read them. `held` names what does not fit, and nothing may change.

## Use the signal once

| Owner | With `repeat` |
| --- | --- |
| Tickets | Save the signal by its `key` and show this step as open again. Keep the closed ticket and its proof |
| Build Queue | Only if `raise` is true: save the `key` and apply one increase within its own policy |
| Intake | [Cover the new report](OUTCOMES.md#steps). It joins the one repair of this `key` |

- **One key for one proof.** Every report, login and retry gets the same `key` until Tickets has a newer proof. [`checkEarned`](../../group-tickets/examples/ACCEPTANCE.md#after-the-closure) makes the same key for the same proof, so save both under it. A second report has another `report` under the same key, so the first saved signal stays.
- **Refuse a late proof.** With the key, Tickets saves each source and when it failed: the newest `atMs` of the report in the records of Intake, or the `observedMs` of its own check. A later look at the same failure moves the time and still counts once. It refuses every new proof that was observed at or before the latest of these times. For example, a check passes at 20, a report from 30 opens the step, and a proof from 25 arrives. If Tickets takes it, another report from 31 opens and raises the same fault again. A proof from 50 is a real repair, and a report from 60 can open the step again.
- **Keep proofs in order.** Without a failure too, a proof counts as the newest only if it was observed after the last one, at the same or a later revision of the target. Refuse a different proof from the same moment, and one without a time. Else an older proof hides the newer one, and a report that was already answered counts again.
- **One repair for one key.** Submit the repair with the `key` as its work key and as its need. Then cover each report with a `covers` that accepts only the ticket with this need. The report joins by the key and not by similar words, and the ticket keeps every source as a consumer.
- **Act under the same lock.** Save the key before the transaction of `findRepeat` ends. If an owner acts later, it asks again there.
- **After a lost reply** ask again. The saved key shows that it was done.
- **The rank stays** if `raise` is false. `why` says `held`, `ordered` for an explicit place by the operator, or `unknown`. The outcome is still open again. Ask again when the hold ends. The same key can then raise it once.

## What the host supplies

- The records of Intake and the rights of this login as they are now. Only `publish` gets a signal. `history` can ask for the status.
- Every read of a record or a proof happens after the right of this login was read, under the same lock. A private proof never helps to decide about access.
- `proof`: the newest `earned` proof from [Tickets](../../group-tickets/examples/ACCEPTANCE.md) for this step, also while it is open again. Null means that there is none.
- `supported`: whether the project promises this result in that place. Null if nobody knows.
- `priority`: the present state of the ticket in Build Queue and its holds.

## Limits

- The code cannot see that a judgment is wrong, or that `missed` is not where the fault happened.
- The proof exists only for live results. A repeat after a file, an answer or a landing alone is held.
- A fault in the place that passed is `same place`. `checkEarned` compares that place again.
- All words of the new report must be later than the proof. A corrected older report is held, so record what the person says now as a new one.
- The code sees no saved failures. It cannot notice that an owner forgot a key or took a late proof. The signal has no time of the report, because only a login that may read the words may see it.
- If the repair is Done and its proof is not saved yet, another report under the same key finds no open repair and gets a second ticket. Two hosts that submit a repair at the same moment are not shown here either. Both belong to the [integration in Tickets](https://github.com/aiur-team/aiur/issues/10234).
- The names of places appear in the signal. Do not put private details in them.
- Nothing here changes a ticket or a rank. The [tests](../src/repeat.test.ts) and the [installed case](../test/packed-repeat.test.mts) simulate both owners, the places, the order and the logins. No live tracker, queue or message was used.
