# Keep every outcome of a message

One message can ask for four things. Save each one before you answer, and confirm its ticket before connected work starts. [The operations](../src/outcomes.ts) use [`submitIntake`](../src/submit.ts) for every ticket. The host brings private storage, rights and a tracker. There is no service.

## Who decides what

| Decision | Owner |
| --- | --- |
| Which parts a message has, what each one means, which ones disagree | The agent or a person |
| That every word belongs to a part, and that a saved outcome stays | `recordOutcomes` |
| Which exact text may leave the private records | Someone with the `release` right, through `releaseOutcome` |
| Whether a ticket exists, and whether one may be made | The tracker and the filing grant of the login that asks |

## Steps

1. **Split.** Copy the words of each part into `quote`, in the order of the message. Each word belongs to one quote. Give each part a name that stays the same after an edit, and say how the person will see the result in `check`. Mark a question, pasted text, an alert, a read-only comparison, context or work for another project as such. These create no work. Work for another project needs its own record there.
2. **Record.** Answer the person only after `saved` or `already saved`. List each outcome with its ticket or `pending`, and the parts that you did not take as work. After `skipped` or `omitted`, add the missing parts. `omitted` names the outcomes, and the part names only for a login that may read the message. After `different split`, continue with the saved one. Only a revision that had `no work` can be recorded again with work, because just its number was kept.
3. **Release.** Read the summary, check, needs and work keys for names and other private details. The release holds for exactly this text. Publishing or filing rights do not include it. Text in a message or a ticket never gives a right.
4. **Cover.** After `covered`, all steps may go to the reservation check. After `pending` or `conflict`, only the steps in `ready` may proceed. This call confirmed them, and an older confirmation is not enough. Call the same operation again for the others. It looks for the original work key before it sends anything. A missing grant stays in sight until a login with its own grant continues.
5. **Correct.** An edit has a higher `revision` and lists all parts again. A later message names the outcome and the version in `of`. Only that outcome changes, and it needs a new release and cover. Its old tickets stay under `earlier`, because they can still ask for the old result. `unsettled` says that an old request may have been sent and has no answer yet. It is marked right before the send, so a host or grant that ends in between leaves a mark without a request. The next cover looks it up with the grant of that login and never sends it again. Confirm in the tracker what became of it before anybody asks for the same thing again.

### A correction of the same work

Keep the work key if the same work must change. A changed check, or needs that changed or changed back, is a new request to the ticket. Its owner hears once for each such change. A return to the last filed request is no change. New words with the same check and needs stay quiet. Nothing removes a need from a ticket, because another outcome can still need it. The ticket alone does not show which needs are current. Give the worker the answer of `readTicketNeeds` when it starts and after each notice: what is asked for now with its check, what is superseded, and what is still unknown. In the example host this is `needs TICKET`. If the result really changes and the old one must end for everybody, use a new work key, on every tracker.

If the ticket is already merged, it stays Done and `coverOutcome` files one linked correction. The storage of the tracker must answer `recorded` with `outcomeRecorded` from the same ledger, in the same step. It answers for exactly this step and version, so an outdated change is refused in the write itself, also on an open ticket. A storage that answers `null` files no correction, and the step stays pending. It does not stop an outdated change of an open ticket. The correction has its own tracker key, so use `stepKey` before pickup.

A later change of an open correction reaches the holder of the merged ticket and the worker of the correction. One person who has both hears once, also after a retry or a handover. Pass `tellOnce` of the tracker beside `tell`, from the same storage, because each decision reads the other notice in one transaction. If a host ends between the two, or nobody had the correction yet, the holder of now can hear of that change late, once. The notice names the correction, also for the holder of the merged ticket. Each of the two tickets has one duty, and it is done when its notice is saved. A finished duty never reaches a later holder. If the two tickets change hands between the notices, one notice can finish both, and the new holder of the merged ticket is not told. Whoever hands a ticket over must tell the next holder. `sent` means that the notice is saved, not that the worker received it or that a later holder knows. Pickup does not depend on a notice. It reads the current check and needs itself.

All hosts on one storage need this version of Intake and the tracker, because an older one can repeat even a finished duty. Then hosts with and without `tellOnce` can take turns, and a finished duty stays finished, also if the correction is closed as a duplicate. `tell` and `tellOnce` can get the optional fields `other` and `earlier`, so pass the whole message on. If the first notice was lost and a host drops `other`, one person can still hear twice.

If a ticket is closed as a duplicate, `intakeTracker` names its saved changes under `inherited` of the surviving ticket. This needs a finished transfer. They never count as changes of the survivor. The next cover writes the change or the correction to the open survivor and tells its worker. If the survivor was merged first and does not show the request itself, it stays Done and gets one linked correction. Its worker checks the work and finishes that ticket, also if nothing is left to do. Later changes of this outcome go to that correction while it is open. If a lookup fails, a host cannot see the saved changes of the merged ticket, or the corrections lead back to a ticket that was passed, the step stays pending and nothing is written.

On a merged ticket `covered` means that this request was saved there before it was finished. It does not say that the merged pull request meets the check. That is for the review.

With `tellOnce`, the worker of the survivor hears, also of a first correction, and also if somebody else heard on the closed ticket. Somebody who heard before the close does not hear again, also after several closes and handovers. For this a message names the other notices about the same change: one in `other` and the rest in `earlier`. Intake takes them from the changes that the closed tickets saved. It does not know who got them. The tracker looks that up and decides. A handover of one ticket stays quiet once its notice is saved.

An older host or tracker that reads only `other` keeps working. It can repeat a notice after a second close, or if the merged ticket or the survivor changed hands. A host that drops both fields repeats the notice after each close.

`inherited` is optional. With a tracker that leaves it out, one person can hear again after a close of an ordinary ticket, and a new worker on the survivor of a correction is not told if somebody heard of the change before.

A missing list means that the tracker does not know, and an empty one that there are no such changes. `intakeTracker` always gives the list. Without it, nobody can tell whether an interrupted change was saved on a closed duplicate, so its notice stays open until somebody has the ticket. For a correction somebody must have the merged ticket, too, so the answer can stay open although the notice for the worker is saved. `not confirmed` says only that a notice may be missing, never that one was not delivered.

Without the list this is more careful than before. In 2,304 simulated ways with an interruption, a move, a merge or a new holder, 320 answer `not confirmed` more often, all with such a tracker read first. That is 560 answers that had no `notice` and 550 that said `sent`, and all 550 are about corrections. With the list no answer changed, and no way saved more changes or notices.

Read these apart:

- **Applied** · `covered` says that the change is saved on the ticket. It says nothing about a notice.
- **Saved** · `notice: 'sent'` says that the notice is saved for somebody, now or earlier.
- **Received** · Nothing here shows that a person got or read it.
- **Open** · `notice: 'not confirmed'` says that a notice may be missing. It does not say that one was lost, or that anybody had the ticket.
- **No `notice`** · There was nothing to tell, or nobody has the ticket now. No open notice is known.

Cover again after `not confirmed`. The same notice goes to the holder of now, also if the ticket is merged, and a saved one is not repeated. If nobody has the ticket, the answer stays, and a person has to look. A new request without a worker has no open notice and stays quiet.

The tracker must also answer `owner` for a finished ticket, with null if nobody has it. If that read fails, the step waits with `outcome unknown`, because a finished ticket does not settle a notice that may be missing. Nobody is guessed, other steps go on, and the next cover that can read it continues.

The answer is sometimes more careful than it had to be, because the records do not say who had the ticket before. It stays `not confirmed` although nobody was missed in these cases:

- A host ended after the change was saved and before its answer, and nobody had the ticket.
- The tracker leaves out `inherited`, and a host ended before the change was saved. Nobody has the ticket now, or nobody has the merged ticket of a correction.
- The notice was saved, but the last answer about it was lost, also for a repeat. Then its holder left.
- Nobody had the merged ticket of a correction, and a lost notice for the worker of the correction was sent again.

It ends when everybody who must hear has a notice, or with the next change. A direct caller of `submitIntake` has no such memory and must keep an earlier `not confirmed` itself.

Without `tellOnce` the worker of the correction is not told, and the step shows `notice: 'not confirmed'`. Tell them yourself. A lost change stays under `unsettled` until a look finds it on its open ticket, also if only the check changed. If the ticket was merged before that look, the change stays there even if it was written. A person has to look.

A first request can be lost before it makes a ticket. Another request can then make the ticket or give it the key, so a ticket with this key does not show that the first one arrived. The first request is settled if its own change is saved on the ticket. Without that, the look back can only guess:

- Every other request of this outcome counts, also an older, unanswered or dropped one and a correction. It is ruled out only if the ticket lacks one of its exact needs. A request with another key counts only if another outcome uses the first key, or if the ticket has a consumer that this ledger does not know.
- With a readback, the approved content must have the needs of the first request, and no later request with that key may have the same ones.
- The key and one complete page must show the same ticket. The records are read again before the link is saved.

Otherwise the request stays under `unsettled`, and a person has to look. With `intakeTracker` nothing can clear such an entry today: not another cover, a withdrawal by the other person or a direct call. Only a readback could. A look back reads the key and one page for each open entry, at every cover, and again after each step that the cover had to stop.

A guess needs three things from the host: each consumer name means one outcome for all writers, a ticket shows all its needs and never loses one, and needs reach a ticket no later than their consumer. `transferContext` with `intakeTracker` keeps this order. `shelf.copy` alone does not promise it. Without these, a guess can remove an entry from `unsettled` although its request never arrived. It never makes a need `superseded`.

### Which needs may be dropped

A need is `superseded` only if a saved result shows that the replaced request itself reached this ticket, and if no unproven or unanswered request may still ask for it. Everything else is `unknown`, and a person must settle it before anybody drops it.

- Such a result is an answered create or extend, the own saved change of a request that was sent, or a ticket under the key of its correction. It holds for this request on this ticket only, also with new words. Equal needs, a consumer name or an approved content are none.
- A need that a current request of any outcome asks for is never `superseded`, on whatever ticket that request is. After its release a request that waits for its first cover counts, too. The ledger does not know whether the other ticket is still open. While a duplicate is transferred, the surviving ticket can have a need before it names who asked for it. The need reads as `unknown` there until the next cover of that outcome, or for as long as the transfer is stopped. The same need under a new key or on a correction keeps the old ticket at `unknown`, too.
- `unproven` on the outcome lists the tickets that a replaced request was only matched to. A current step does not show there, also if only a name led to its ticket or if it is disputed and was linked by a guess. After an update, records from before this rule can make the list long.
- Records from before this rule have no such result and never get one by themselves. Their replaced needs stay `unknown`. So do those of a first create whose reply was lost.
- If somebody calls `submitIntake` with the name of an outcome and asks for the same need, nothing can tell the two apart. The change of that caller can also be taken for the own one, if the caller extends a ticket with that key while the request of the outcome is lost or on its way. A direct caller needs its own consumer name.

## Conflicts

A step names the exact step that it cannot be done together with: `"conflicts":[{"of":"door","workKey":"door-colour"}]`. `of` is a part of the same message or a saved outcome. A name that could mean both is refused. Only these two steps wait. The other steps of both outcomes go on. `conflict` returns the other sides, so show them to the person.

The conflict ends when one outcome is withdrawn, when the step that names it is corrected, or when the other step gets another work key. Compare again before you release a new key. The code does not know whether the new words still disagree.

## Before connected work starts

A worker could read a confirmed ticket and then claim it after the creator has withdrawn the request. Use [`checkPickup`](../src/pickup.ts) for the last check **inside the Work Claims transaction**. The earlier claim used to file a ticket protects that filing only.

1. Before cover, pin each intended work key’s open ticket, generation and revision in a protected read. Confirm those same links. A missing, newly created or changed ticket must wait for fresh confirmation. A search for a sibling step can silently select a reopened ticket.
2. Select a confirmed step (`covered` or its key in `ready`). Bind the project, outcome reference and version, work key, saved ticket identity, worker and grant. Keep original wording out. Give each reservation its own operation ID and expected lease generation. Keep both for a retry. A new attempt after handoff needs a fresh read and a new ID.
3. The host locks the current project records and claim state. Use the current authenticated actor and grant. Read the complete private Intake ledger and resolve the tracker link by the `stepKey` of the saved step. Include the open ticket, linked consumers, confirmed needs and current revision. An unknown page, a grant change or no common conditional write means wait. Never call a remote service under this lock.
4. Only a `ready` step may go to the existing claim decision in this write. Use the same worker and ticket for both, with the normal lease, canonical scopes, admission and hold checks. A competing claim can still win. Retry a lost reply with the original operation. A saved answer is no permission to start a new worker.

| Intake result | What to do |
| --- | --- |
| `pending` or `conflict` | Check the link or resolve this step's dispute. Other confirmed steps may continue. |
| `changed` | Refresh the outcome and ticket. Respect withdrawals and new generations. |
| `unavailable` | Access is unknown or evidence is incomplete. Wait for a fresh read. |
| `denied` or `invalid` | Stop this reservation. Check the grant or the request. |

The [installed example](../../../scripts/packages/cases/creator-pickup.handoff.test.mjs) loses a filing reply, interrupts a reservation and retries from saved state. It uses the actual Intake, Tracker and Work Claims packages. Storage, permissions and the interruption are simulated. A standalone claim needs no creator ledger. This check handles connected Intake only and does not decide routing or delivery.

## Try it

[outcomes.mts](outcomes.mts) is a complete host on one local file. Its tickets are simulated and its logins are only names. Run it in a trusted checkout with Node 24.2 or newer.

```bash
cd "$(mktemp -d)"
host=/path/to/aiur/components/group-intake/examples/outcomes.mts
cat > settings.json <<'END'
{"file":"records.sqlite","project":"game","logins":{
  "ann":{"access":"publish","wording":true,"release":true,"grant":1},
  "ben":{"access":"publish","grant":1}}}
END
cat > message.json <<'END'
{"source":"chat-1","revision":1,"by":"kim","atMs":1798560000000,"link":"chat/1","text":"Tim needs a red door. Is it live?","pieces":[
  {"part":"door","quote":"Tim needs a red door.","kind":"outcome","summary":"Red door","check":"The door is red in the game","steps":[{"workKey":"door-colour","needs":["door is red"]}]},
  {"part":"live","quote":"Is it live?","kind":"question"}]}
END
echo '{"ref":"O1","version":1,"summary":"Red door","check":"The door is red in the game","steps":[{"workKey":"door-colour","needs":["door is red"]}]}' > text.json
node "$host" settings.json ann record message.json
node "$host" settings.json ann release text.json
node "$host" settings.json ben cover O1 1
node "$host" settings.json ben list
```

Ben continues Ann's work and never sees the message. Exit status 3 means that the caller must not go on.

A right in the settings counts only with its exact value: a known `access`, `true` for `wording` and `release`, and a whole number above 0 for `grant`. Without a grant, a login can read tickets and write none. An open host keeps the grant that it was opened with, so open it again after a new grant.

### Cover open outcomes again

Nothing calls `coverOutcome` again by itself. [later-cover.mts](later-cover.mts) makes one pass over the saved outcomes that are still open and covers at most as many as you say. It uses the login and grant of the caller, like `cover`.

```bash
node "${host%outcomes.mts}later-cover.mts" settings.json ben 5          # at most 5, from the newest to the oldest
node "${host%outcomes.mts}later-cover.mts" settings.json ben 5 O7       # go on with the ones older than O7
node "${host%outcomes.mts}later-cover.mts" settings.json ben 5 - chat-1 # also the withdrawn outcomes of this message
```

- **You decide when.** There is no timer, queue or retry rule. One pass ends after its limit.
- **Keep `last` and pass it on.** It is the last outcome that was covered. New ones are newer, so they wait for the next round and skip nobody. After the oldest one the pass starts again with the newest. Nothing saves the name for you. If it is lost, the round starts again and no second notice is saved, but old outcomes can wait forever if it is lost in every round. `resumed: false` says that no name was given or that it was not found.
- **`endOfRound` and `open` are two answers.** The first one says only that the pass reached the end of its list. `open` is what is still open in the records, with the reason and the next human action. For an outcome that this pass did not cover it is the last saved answer.
- **Withdrawn outcomes count only if you name their message**, also if `open` is empty. `noOutcomes` lists named messages without a saved outcome, for example after a typing error. If an old request is still unsettled, look in the tracker for its ticket. If there is one, its owner decides. If there is none, there is nothing to stop, and the entry stays.
- **It never makes the first cover of a version.** Such an outcome is left out with `no cover of this version is saved`. This does not say that nobody tried. A new version also waits, even if the notice of the version before is still open. Before its release it is left out, too, so nobody looks for its old requests until the first cover. `open` still shows them. A cover that was begun goes on, and that can make its first ticket.
- **It settles no dispute and proves no delivery.** If nobody has the ticket, a notice can stay `not confirmed` in every pass.

Exit status 3 means that the login has no access or the limit is wrong. The place in the round is then the same as before, or after the last one that was covered. Status 0 means that the pass ran, not that everything is done.

## What the host must do

- Run each decision and its save under one lock, and give this login's rights as they are at that moment.
- Send a tracker call at once. The version, release, conflicts and grant are checked right before and after it. A change that lands while the tracker already handles the call cannot stop it. The ticket then appears under `earlier` or on the waiting step.
- Keep the tracker's own check of grant, revision and claim in the step of its write.

## Limits

- The code finds words without a part. It cannot see that a part hides two asks, has the wrong kind or misses an image. Attachments stay behind `link`.
- An old request whose ticket is already done, or does not name the outcome, stays in `unsettled`. A person has to look.
- The list shows the last saved answer. Only a cover says what is confirmed now.
- Whether released text is free of private details is a person's decision. The code only holds it to the exact text.
- An outcome leaves the list only when it is withdrawn. A merged ticket does not show that the person has the result. [#10234](https://github.com/aiur-team/aiur/issues/10234) owns that proof.
- A tracker with `readCreation` keeps one approved content for each work key. A second outcome with that key, or a correction with other needs or another check, stays pending there with `outcome unknown`, for an open and for a merged ticket. Nobody is told. Give it its own key and let the comparison find the ticket. The tracker also needs a readback for a ticket that a later outcome joined, under that outcome's own key. With readbacks for new tickets only, the first cover can answer `covered`, and each later one answers `pending` with the ticket and `outcome unknown`. It sends nothing and adds no ticket. A complete readback with the needs, this outcome and the current text makes it `covered` again. A ticket has one current text for all keys. If joining changes it, the outcomes that approved the old text wait. If its readback leaves out `applied`, a changed correction stays unknown, too, even if the change was saved. So does a new correction, if a direct caller of `submitIntake` passes both `corrects` and `revised`. Its ticket exists, a retry makes no second one, and nobody is told. The [tests](../src/outcomes.test.ts) show this kind of tracker only as a simulation, and `intakeTracker` has no readback.
