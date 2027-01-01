# Close a ticket on what was promised

A merged change can sit behind a disabled switch. `acceptance` compares each promise on a ticket with the result that was agreed for it. Use its answer as `accepted` in [`closeIfCurrent`](../src/close.ts). `checkEarned` finds a promise that broke after the closure.

Both are plain decisions. They store nothing, read nothing, close nothing and start nobody.

## Agree on the end first

Save one `Agreement` for each outcome step before anyone reads the evidence. It names the exact ticket, generation, outcome, version and work key.

| End | What was promised | What meets it |
| --- | --- | --- |
| `landing` | The change is on this branch | Every change of the ticket landed there |
| `answer` | A reply to this request revision | The recorded reply to exactly that revision |
| `file` | A file that passes a check | An independent check of the same digest |
| `live` | These people can use it on this target | The landing, a serving build with every change, the enabled audience and an ordinary user's check, all at one target revision |

Several steps can share a ticket, and one outcome can need several tickets. Give an earlier step a narrow end, such as `landing`. If it waited for the live result of a later step that depends on it, both would wait forever.

## Choose the check before reading the result

For a file or live result, save the immutable definition ID in `end.check`. The check owner supplies `use.check` from the run and `use.receipt` identifies that run. A short label can stay the same across many definitions. Never fill the observed ID from the agreement.

Suppose **Reopen** now means a saved level must reopen offline. Give the new test a different ID.

| Agreement | Independent result | Can this step finish? |
| --- | --- | --- |
| `levels.reopen@2` | A new run of `levels.reopen@1` | No. Even a later run checked the wrong behavior. |
| `levels.reopen@2` | `levels.reopen@2` on an old build or a different file digest | No. The result belongs to another version. |
| `levels.reopen@2` | A passing `levels.reopen@2` against all current facts | Yes, after an authorized assessment for this agreement. |

A wording correction still needs its own outcome version, agreement and fresh assessment. When the definition still fits, a new authorized read can confirm the same run against an unchanged digest or target revision. Preserve the earliest read time in that assessment. Never change that time on replay. If the owner cannot establish the definition, withhold the result. [Repair](../src/repair.ts) also checks that a recovery run started after a reported failure.

A person or authorized agent chooses what proves the promise. For a landing, the host must identify every required change. For an answer, it must identify the exact request revision.

## Set `accepted` in the closing transaction

Read the list of links and the facts in the same transaction as the ticket. `read` and `transact` of your `CloseStore` can both use this function.

```ts
import { acceptance, type Earned, type Evidence, type PromiseSet } from '@aiur/group-tickets/acceptance'
import type { CloseRecord } from '@aiur/group-tickets/close'

type Saved = { accepted: boolean | null, earned: Earned[] }

function withAcceptance(record: Omit<CloseRecord, 'accepted'>, set: PromiseSet, evidence: Evidence[], saved?: Saved): CloseRecord {
  // A committed closure keeps the answer that it was made with.
  if (record.receipt) return { ...record, accepted: saved?.accepted ?? null }
  return { ...record, accepted: acceptance(record, set, evidence).accepted }
}
```

When the closure commits, save `accepted` and each `earned` proof beside its receipt in that transaction. A retry after a lost reply then gets the original answer. Without the saved value it stays `uncertain`, even if the closure is real. The host still checks access before each read.

A ticket that carries no outcome step keeps its present path. Do not call `acceptance` for it, because an empty list accepts nothing. A linked step without an agreement is different. It holds the ticket open. `postLanding` stays a separate check that nobody promised.

## Read the answer

`accepted` is `true` only if every active step is met. `false` means that a step is known to be unmet, and `null` that something is missing. Both keep the ticket open. `steps` gives the reason for each one.

Live steps on one target must also agree on its revision, build, changes and the switch of each audience. If they do not, each of these steps that had a definite result says `conflicting evidence`, and none is earned. Read the facts of all of them again at one revision. Steps on different targets are independent.

| Reason | Meaning |
| --- | --- |
| `not landed`, `not served` | A change is missing on the branch or in the serving build |
| `not switched on` | The agreed audience cannot use it. If the change landed, show “merged, not switched on” |
| `check failed` | The independent check saw another result |
| `no agreed end` | Nobody saved a testable end for this version |
| `link not settled` | Intake does not know yet if this ticket carries the step |
| `no evidence`, `conflicting evidence`, `evidence before agreement`, `evidence does not match` | The facts are missing, disagree, are older than the agreement, or are about something else |

A withdrawn step no longer counts. A corrected outcome has a new version and needs its own agreement and evidence. If every step is withdrawn, the answer is `null`. That is a cancellation, which has its own decision.

## When someone else closed the issue

Preserve the tracker’s closing revision. A missing entry in the open list cannot tell you who closed it or whether the change reached players. Without Aiur’s matching receipt, `closeIfCurrent` returns `uncertain` and `delivered: null`. Do not invent a receipt or reopen the issue just to close it again.

Keep the agreed links in Intake after the ticket leaves the open list. At the next authorized read, join them to the original ticket generation. Ask the release owner for fresh evidence and run `acceptance` independently of the closing attempt.

| Same finished ticket | Result for the player |
| --- | --- |
| Code on main, feature off | Landing met. Rollout pending. |
| Only staff saw it, or a different build passed | No proof for players. |
| Independent check on the serving build for players | Rollout met. No Aiur close required. |
| Creator withdrew the promise | No longer required. |
| Creator changed the promise | Recheck the new version. Earlier evidence cannot cover it. |

The example host checks permission to inspect the result separately from permission to close the ticket. A reader may inspect without writing. An unknown or revoked read grant withholds the result even from a closer.

## After the closure

Call `checkEarned` with the latest saved proof when a rollout event arrives and at your usual catch-up. An event only starts the check. Read the facts from their owners after it arrives, and never build them from the event. The switch can be on again when a late event comes.

| State | What the host does |
| --- | --- |
| `holds` | Nothing |
| `unknown` | Nothing is reopened. A fact or the agreement is missing, older or contradictory. Check again later |
| `ended` | Nothing. The outcome was corrected or withdrawn |
| `regressed` | Save the failure as a row and call [`repair`](#finish-a-repair). Start no repair and no raise from this answer alone |

`key` is the same for every delivery and caller until the promise is earned again, and `repair` uses the same one. If `repair` permits the start, ask Intake for one repair with `key` as the work key. The ticket stays closed, and its proof and the other promises stay as they are. After the repair there is a new proof, and a later loss has a new key. A successful rollback can restore the service and still break the promise.

## Finish a repair

A check can start before a failure and arrive after it. A desktop check can pass while the phone is still broken. `repair` from `@aiur/group-tickets/repair` compares every saved failure with every saved proof and the facts of now. The order in which reports arrive plays no part.

1. **Save each failure as its own row** with its source and receipt, for a loss that `checkEarned` found and for a [confirmed repeat](../../group-intake/examples/REPEATS.md) from Intake. `receipt` is the id of the observation and not of the report, so two reports of one observation are one row. It counts within its `source` and place, so another source or place can use the same id. The owner of the evidence finds the observation behind that exact version of the report, and supplies `failedMs` and the target revision `at`. Intake's signal has neither. Use `null` for a fact that nobody recorded, never the time of the message or of your read.
2. **Read the facts now.** Pass the ordinary evidence, the same facts for each other place that failed, and one `Run` for each check. The independent ordinary-user probe that Release Manager (BO-57) names supplies `ranMs`, the time when the check **started**. A finish or read time is no substitute.
3. **Call `repair` in one transaction** with the saved rows, after you checked the reader's right. Save what the answer asks for before the transaction ends. A report from a login without the right leaves nothing.

| State | What the host does |
| --- | --- |
| `open` with `start: true` | Save `key` in `reserved` and start one repair with it |
| `open` with `start: false` | Go on with that same repair. If its ticket was closed too early, reopen it. Never start a second one |
| `open` with `confirmed: true` | Let Build Queue raise it once, as described below |
| `restored` | Save `earned` and `covers` together and unchanged in `restored`. Then close the repair with this `key`, if there is one, and no other. Never make one here |
| `settled` | Nothing. A saved proof covers every failure |
| `unresolved` | Start nothing and keep the proof. A time or revision is missing, contradicts a proof or cannot be ordered. Save `waiting` as the next checks and show them to the owner of the promise. Only then drop the report that caused this |
| `unknown` | Start and finish nothing. The list of links is incomplete, or the saved rows do not fit together. Keep the reports and the open work, show no success, and read again |
| `ended` | Stop the work. The promise is no longer owed. That does not mean that the fault is fixed |

A check counts for its own target and audience only. It must have started after the last failure there, on at least the highest failed revision, and still be the current passing check. The agreed place needs a current check too, because the new proof is about it. An equal time proves nothing.

**Give each run of the probe a receipt of its own.** One receipt in one place names one run, with one check, revision and start time. This includes the original proof: its run started at or before its `observedMs`, on its own revision. If a current run contradicts this, `repair` does not use it as a proof. The same run can be read again.

**A contradiction also ends the use of a saved proof.** If a run that you pass has the receipt of a saved cover, but another revision, start or check, that cover covers no failure any more. `repair` does not choose between them. The answer is `unresolved`, or `open` if a repair is reserved or a new failure stands. It starts nothing by itself, and a new check with its own receipt settles it. A missing start time contradicts nothing.

**Save every authenticated run before you call `repair`, also one without a start time, and pass all of them each time.** A run without a start can still show another revision or check. If you leave it out, the old proof counts again for the next reader. When the start of a run becomes known, pass that row in place of the one without it. Do this only for the same place, receipt, check and revision. Keep two different known starts, and every other difference, as separate rows. A run from a login without the right is not saved.

The observation of one place never goes back, and other places play no part in that.

Compare start times and revisions only within the affected place and its target. The revision of another target cannot prove or clear a failure. The last observation of any place has one use only: it is the careful limit for starting another occurrence, and it needs one shared clock.

A failure before the start of a good check there joins the history. A failure after the last saved observation (`observedMs`) of any place is a new occurrence. Between them nobody can tell if the check saw the same fault, so the answer is `unresolved`. For `unknown failure`, ask the owner of that failure. For `no fresh proof`, run the agreed check in that place. If it fails, save it as a new failure, and it starts one repair.

**Start the next check after the last observation of every place.** A failure in it is then new in any case. `failedMs` is the verified moment of the failure. If only the end of a run is known and the run started after that last observation, use its end. A failing run can also start at or before the last observation of any place and end after it. Its end is then no substitute, because the fault can be older. If nobody verified the moment, save `null`. The row then stays `unknown failure` until its owner supplies the moment. A newer good check alone does not remove it.

**Give the repair and the raise a receipt each.** Both use `key`, and both need an `open` answer from the same transaction. Build Queue raises once if `confirmed` is true, its own record has no raise for this key, and its hold, order and policy allow it now. That can be long after the repair started. So look again when a hold ends and do not wait for another report: read the facts, the existing repair, the policy and the right again, and call `repair`. After `restored`, `settled` or `ended` nothing is raised any more. `confirmed` is false if the repair runs but no saved failure still stands as new, for example because its owner took it back. Tickets writes no rank, and Build Queue writes no ticket.

Do not mark the key as used after `unresolved`. The next failed check has the same key and must still start its repair. Tell a retry from a new report by its row and not by the key, and call `repair` for both.

**A check can pass without any repair.** The answer is then `restored` from an `unresolved` case. That proves the result, but it gives no right to add the report to a closed or unrelated ticket. Keep the report open in Intake and the proof in `restored`, and let the host bring them together.

**Correct a wrong fact at its source.** `repair` never picks one of two values. The owner of a failure can add a missing fact under the same receipt. To replace a wrong one, the owner records a new receipt that names the old one and keeps both. Then pass only the rows that their owner still stands behind. Tickets keeps no list of corrections, and a saved `reserved` key stays.

**Keep the answer private.** `waiting`, `key`, `covers` and the saved rows can name places, receipts and times. Show them only to the owner of the promise. Outside that audience, use an id that says nothing and a neutral status.

**Intake and `checkEarned` give a signal, and only `repair` compares all `covers`.** Give both the latest proof: the `earned` of the last `restored`, or the original one if there is none. An older proof makes an old key that was already used, so a real new fault would look like a retry. The latest proof names the agreed place only. If the phone was observed after the desktop, `checkEarned` can say `regressed` for a desktop failure that `repair` calls `unresolved`. Save the row and act on `repair` alone. `repair` does not look for failures in `evidence`, so `settled` without a row for a failed check proves nothing about now.

Intake's `repeat` compares the time of the message with the proof of the agreed place, and can say `raise: true`. That is a reason to call `repair` and no permission to raise. Tickets compares the time of the failure with every proof, so it can answer `settled` or `unresolved` for the same report. Intake holds a report about the agreed place as `same place`, so the host must check that place again. A failure can also be real if Intake answers `report before proof`. Save its row and call `repair` if a person confirmed the same fault.

## When a deployment counts again

Build A earned the promise at revision 7 of deployment D1. Then D2 takes over and starts its own count. Its 1 looks older than the proof, so a real failure stays `unknown` and a fresh pass restores nothing. Its 7 names a second deployment. Neither number says what came first.

Only the owner of the target can. It records one revision of the target for each count of each deployment. [`served-evidence.mts`](served-evidence.mts) takes it from the reader `revision(target, deployment, at)`.

| What the host has | What it does |
| --- | --- |
| `at` already advances across deployments | Leave `revision` out. The code trusts this promise. It notices one number for two deployments only if the saved checks or present reads of this one step show both. It never notices that D2's 8 comes from a new count |
| Each deployment counts alone | Supply `revision`, and name the `deployment` in `exposure`. Every `at` is then read through it |
| The owner cannot say a revision | Nothing is compared and no proof is earned, also not the first one |
| One revision names two deployments or counts, or one count gets two revisions | The same, for as long as the target is there. A later change with a revision of its own and a new check can go on. It does not prove the earlier result |
| The owner gives a lower revision than one that this step already saved or reads now | The same, until the target has passed the highest one |

- **Never work it out** from the names of deployments, from times or from an offset.
- **A saved check keeps its revision and its time.** If the owner now says another revision for the same count, that check earns nothing meanwhile. A check from before you had `revision` needs a new run.
- **One number that is too high has a price.** If the owner once records 900 by mistake, no check of this step counts until the target passes 900. The code cannot know which number was wrong, so the owner has to go on above it.
- **If you add `revision` later**, the earlier checks of the step stay saved with the old numbers. If a new revision is the same as one that they have for another deployment, credit waits for the next change.
- **Take the `at` of a failure and of a run from `use` in `evidence`.** `seen` is history and can have a revision that the code refused. If `use` is missing, save the failure with `null`. Keep the run with its receipt, but do not pass it to [`repair`](#finish-a-repair) yet, because a run needs a revision. Pass it once `evidence` has one. Otherwise make a new check.
- **Two steps do not see each other's rows.** Each one compares only its own saved checks and reads.
- **A plausible wrong number is not seen.** The code finds a missing, repeated or lower one. In this example the owner is simulated. Show the recorded order on a real target before you rely on it.

## Limits

- `repair` trusts the clock, the probe and the owner of each failure. All times must be on one clock. A wrong start time looks like a real one.
- Every place uses the same agreed definition ID. The code cannot see if that check suits a phone.
- A failure whose time or revision nobody can supply holds its place until its owner replaces or withdraws it. A good check alone does not end it.
- A second fault between the start and the observation of a check starts no repair of its own until a new check fails.
- The facts must come from their owners, authenticated and read now. The code compares them. It cannot see that a host passes an old copy, that a check is a poor one, or that `independent` is not true.
- Read the landing once for each ticket and branch, with every change of the ticket, and use that same answer for each step. The code does not compare the landing facts of two steps.
- Read the facts of a target fresh and together, and use that one read for each step on it.
- All facts for one step must be from one target revision. Pass the user's check only if it was made at the present `at`, and `null` otherwise. An older check beside a switch that is off now gives `unknown`, not a regression.
- The same evidence can arrive twice. Copies must have the same `observedMs` and `facts`. Your own fields beside them do not matter, but a field inside `facts` does.
- Use one name for one target in every agreement and fact. The code cannot see that two names mean the same place, or that two targets belong together.
- `checkEarned` reads the evidence for its own step only. It does not compare it with the other steps on that target.
- `at` is the revision of the target. It must advance on every change of the build or its exposure, also when a new deployment takes over. Without such a revision, a switch that went off and on again between two looks stays invisible. If a deployment counts from the start, see [below](#when-a-deployment-counts-again).
- The list of links must be complete. Its reader joins the tickets of [Intake's outcomes](../../group-intake/examples/OUTCOMES.md), including requests that are not settled.

## Try a shared ticket

From the V1 root, run `node scripts/packages/check.mts group-intake group-tickets group-tracker work-claims`.

The [installed example](../../../scripts/packages/cases/creator-delivery.handoff.test.mjs) links two promises to one ticket. Landing the save code meets the first. Players must reopen a level to meet the second. A lost reply still gives the next authorized reader one closure. A later rollback calls for one repair of the second promise. In a second run the creator reports the fault on a phone. The repair stays open through an early closure, a desktop pass and phone checks that started too early or ran on a lower revision.

The example uses Intake, Tracker, Work Claims and Tickets through their package exports. It reads the generation from Tracker's stored ticket. A second caller can close first. Both callers then see the same closed revision in Tracker.

The installed comparison varies the required and actual definition, the target revision or file digest, and whether the run preceded the agreement. Across 32 examples, copying the expected ID falsely accepts eight. Adding a start-time filter still accepts four wrong results and rejects four valid ones. Reading the definition from the owner matches all 32 expected decisions. This tests the caller with simulated records.

The fixture simulates storage for one message in one project, permissions, the closing grant, clock, release, player check, phone probe and repair list. It neither files a repair nor checks a live game. See the [decision tests](../src/acceptance.test.ts) for other kinds of evidence.
