# See a check that did not run

A daily check looks at the requests that are still open. Its coordinating session ends on Monday evening. On Tuesday nobody runs the check, and on Wednesday it runs again and finds nothing new. [`auditChecks`](../audit.ts) still shows Tuesday as `missed`. It starts nothing and sends nothing.

## Promise a check

The host saves the promise once, with empty `runs` and `looks` and `clockMs: 0`:

```ts
import type { SavedCheck } from '@aiur/group-triggers/audit'

const daily: SavedCheck = {
  period: 'daily', firstUtcMs: Date.UTC(2026, 11, 21), withinMs: 6 * 3_600_000,
  sources: ['requests', 'holds', 'waits', 'promises', 'idle work', 'closed without proof'],
  runs: [], looks: new Map(), clockMs: 0,
}
```

Every UTC day since December 21 now needs one complete check by 06:00. Windows are the ones of [`windowStart`](../plan.ts), and weeks start on Monday. Never change a promise. To change a check, set `untilMs` to a window that did not start yet and save a new check under another name.

## Run it

```ts
import { runCheck, type AuditStore, type Reading } from '@aiur/group-triggers/audit'
import { windowStart } from '@aiur/group-triggers/plan'

declare const store: AuditStore
declare function read(sources: readonly string[]): Promise<Reading[]>
declare const wokeAtMs: number
const windowUtcMs = windowStart('daily', wokeAtMs)
const answer = await runCheck({ project: 'game', check: 'daily review', windowUtcMs, run: 'wake-17' }, store, read)
```

Save `windowUtcMs` with the wakeup and use the same one for each retry. The answer is always about this window. If the read ends after the deadline, it is the receipt that this window already has, or `late`. It is never the receipt of a later day.

The right of the login is checked before `read` and again with the save. Each source gives its items with an ID, a digest and the login that wrote them, as for [`dueWindow`](../windows.ts), or null if it was not read completely. `readMs` is the time of the facts, also if they come from a cache. Facts from before the run started are refused.

| Saved result | Meaning |
| --- | --- |
| `changed` | The items differ from the last complete run. `found` is their number, and `evidence` their digest |
| `unchanged` | All sources were read, and nothing differs |
| `incomplete` | `gap` names each source that was missing, partial, stale, torn or from another project |
| `failed` | The read threw an error. Its message is not saved |

- The same window and `run` always give the receipt that this name saved first, also days later and to any login that may write. Nothing is read again. So a lost reply is safe, and a failed name gives its `failed` receipt again, even if another run was complete after it.
- After `incomplete` or `failed`, try again with an unused `run` before the deadline. The bad run stays visible. Only an unused name gets the complete receipt of the window, if there is one.
- `read` gets a copy of the source names. The saved promise decides what is missing.
- `late` saves nothing. The next run still finds what changed, because it is compared with the last complete run.

## One check for each reading

A check keeps the first complete receipt of a window for every caller. So two people must not share one check: the second one would get the answer of the first, without a read and under any `run` name. For Requests, [`requestCheck`](request-source.mts) binds one name to one reading:

```ts
import { runCheck, type AuditStore } from '@aiur/group-triggers/audit'
import { requestCheck, type RequestHost } from './request-source.mts'

declare const store: AuditStore
declare const host: RequestHost
declare const windowUtcMs: number
const coordinator = requestCheck({ project: 'game', actor: 'coordinator', parts: ['changes'] }, 'daily-v1')
if (!coordinator) throw Error('Invalid reading')
// Once, in the journal of the project: save a check under `coordinator.check`, with sources: ['requests'].
await runCheck({ project: 'game', check: coordinator.check, windowUtcMs, run: 'wake-17' }, store, async () => [coordinator.read(host).reading])
```

- Register one check for each person and for each set of parts that somebody reads. All of them stay in the one journal of the project, and each has its own windows, looks and events.
- The name covers the registration, the project, the person and the parts. The order of the parts does not matter. Call it again after a restart to get the same name.
- The registration is a stable name of your schedule. Take a new one when the promise changes, and never use one again.
- The name is a hash. It hides nothing and grants nothing. The host still checks the person on every read. A replay gives the saved receipt without a read, so there only the right that `transact` checks protects it.

To leave a shared check, keep it under its old name and never rename it. Set its `untilMs` to a window that did not start yet, and let the new checks begin with that window. Its receipts stay, and [`auditChecks`](../audit.ts) still shows them. A new check has nothing to compare with, so open work shows once more as `changed` on its first run. Nobody can tell from an old receipt whose reading it was.

## Look at it from another host

```ts
import { auditChecks, type AuditStore } from '@aiur/group-triggers/audit'

declare const store: AuditStore
const audit = auditChecks({ project: 'game', check: 'daily review', after: 0 }, store)
```

Every window whose deadline is over has one row, one `position` and one `key`. They never change. Ask with `after` for the next rows.

| Row | Meaning |
| --- | --- |
| `missed` | No run was saved in time |
| `failed`, `incomplete` | There were runs, and none was complete |
| `changed` | There is something to read |
| `unchanged` | Complete, nothing new, and an independent login got this row after the deadline |
| `unmonitored` | Complete, nothing new, and no independent login got this row yet. Show it as “manual, not monitored” and never as fine |

Only a login that the host marks as `independent` counts as a look, and never for a window that this login ran itself. It counts only for the rows on its page. An empty page, another page or a look before the deadline counts for nothing.

`watched` says who got the row first and when. It is about the past. It stays when this login loses its right, and it does not say that anyone looks today. The next windows show that: without a new look they stay `unmonitored`.

## Tell it once

Read each row as one event with its `key` as the event ID. The [installed case](../../../scripts/packages/cases/creator-audit.handoff.test.mjs) gives the rows to `followStream` of Incident Alerts:

- `missed`, `failed` and `incomplete` open one incident for each kind. Further days join it, and the list of open incidents shows how many there are.
- `changed` with items opens one incident for each digest. An empty list opens none.
- `unchanged` and `unmonitored` send nothing and wake no agent.
- Check the right of the login before you read a saved notice, and again at the claim, the send and the lookup. If the right ends between the claim and the send, nothing is sent. The host still releases that one claim, so the next login can send it. If the right ends with an unclear send, the notice stays pending, and the next login only looks for its receipt. Answer `denied` then, also after the last notice.
- Incident Alerts keeps the place, the notice and its receipt. A second host, a race or a lost reply sends no second page.
- Do not send a recovery because a later day is fine. The missed day was not checked. A person closes it after they looked.

An unchanged result does not mean that the earlier findings are solved. Their incidents stay open with their owner.

## What the host supplies

- One journal for each project. `transact` reads the right of the login under the lock and before any record, saves everything together and rolls back on a throw.
- `ms` from one trusted clock. A time before the last use is refused with `clock moved back`, so a missed window never opens again.
- `grant`: another value after each change of the rights. A run that started under an old grant saves nothing.
- `independent`: true only if this login goes on when the coordinating session and the runner stop.
- All runs. A removed run turns its window into `missed`.

## Limits

- Nothing here runs by itself. No timer, service or schedule is installed. Who starts the runner and the look is still open, and a look that nobody starts shows nothing.
- A look is saved with the answer. If this answer is lost, the look still counts. Missed and bad windows stay visible in any case.
- The code believes the host about time, rights and independence, and a source about its own completeness.
- The names of projects, checks, sources, runs and logins are saved and shown. Do not put private details in them.
- The number of sources, items and runs is not limited here. Each look reads all runs of the check.
- The [tests](../audit.test.ts) and the installed case simulate the journal, clock, logins, sources and pages. The sources of [Intake](https://github.com/aiur-team/aiur/issues/10232), [Tickets](https://github.com/aiur-team/aiur/issues/10234) and the others are not connected yet.
