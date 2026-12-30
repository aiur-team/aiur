# Recognize a fault that came back

A fix passed its check on a desktop. Later someone reports the same fault on a phone. [`findRepeat`](../src/repeat.ts) checks whether the two reports describe a possible repeat under the current proof. [Tickets](../../group-tickets/examples/ACCEPTANCE.md#finish-a-repair) decides if the fault needs a repair. It reads the [saved outcomes](OUTCOMES.md) with the rights of the login and writes nothing.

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

`repeat` holds references only: both outcomes, the ticket, the proof and the missed place. The agreed check and its receipt can name people, so they stay out. Tickets finds them by the `key` and shows them to whoever may read them. `held` explains why Intake cannot link the reports.

## Check the evidence before acting

A check starts at 40. The problem appears on a phone at 50. The desktop passes at 60. The person sends a message at 90. Intake can return `repeat` and `raise: true`. A message at 90 cannot establish a new failure. Tickets still needs a phone check.

| Owner | Responsibility |
| --- | --- |
| Intake | Preserve both reports. Name the proof and missed place. Use `raise` only as a hint about the queue |
| Evidence owner | Match the exact project, report version, target and audience. Supply the observation receipt, revision and actual failure time. Leave missing facts null |
| Tickets | Call [`repair`](../../group-tickets/examples/ACCEPTANCE.md#finish-a-repair) with the failures, proofs, reserved keys and checks. Only `open` permits a repair |
| Build Queue | Raise once for an open, confirmed failure if current policy permits it. A previous `raise` or a closed ticket grants no authority |

**At each effect**

1. Recheck the login, write grant and current proof inside the transaction. Never replace a proof while its links are incomplete. Keep every permitted failure and authenticated run, including partial runs. A failed link lookup or refused proof must not erase an observation. Use the start of the check. A message, finish time or read time cannot stand in for it.
2. Save the decision with the evidence. Keep the next checks on `unresolved`. An incomplete read (`unknown`) must leave the earlier checks and evidence available. [Tickets](../../group-tickets/examples/ACCEPTANCE.md#finish-a-repair) owns the ordering rules and how to handle contradictions.
3. Reserve a repair only on `open` with `start`. Use its key as the work key and a need, then [cover each report](OUTCOMES.md#steps) only with the matching ticket. For delayed delivery, match the store, project, login, grant and reservation again before taking any action. A stale delivery must leave other repairs alone. A restored result cancels a pending create. Reopen an early closure on the same key only while the repair is still owed.
4. Save the repair and the increase separately by key. On retry or when a hold ends, read the current rights, checks and queue policy again. A later reader may still raise an open, confirmed repair. A settled repair gets no increase.

Use the latest `earned` from Tickets for both Intake and `checkEarned`. Keep each restored proof with its covers. The key names the proof. Keep the observation receipts separately so several reports can share a repair without losing evidence.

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
- Intake holds words recorded before the proof. If a person independently confirms the same fault, give the observation to Tickets for a decision even when Intake holds the link.
- The signal omits private words, receipts and the failure time. Protect place names, keys and waiting details too. Show readers outside that audience a neutral status.
- The [installed case](../test/packed-repeat.test.mts) runs separate processes against a local SQLite file and the packed packages. It exercises the [Intake checks](../src/repeat.test.ts), a lost reply, changed rights and independent evidence. The logins, clock, measurements, ticket store and queue effects are simulated. Both owners share a local transaction. The example does not send external requests or replace a disputed receipt. Real permissions, live delivery and queue integration remain open in [#10236](https://github.com/aiur-team/aiur/issues/10236).
