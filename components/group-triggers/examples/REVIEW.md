# Recover a review after a missed event

In [#10380](https://github.com/aiur-team/aiur/issues/10380) the writer of PR 8
parks at H1. A separate reviewer raises F1 and F2. H2 fixes only F1. An
interruption after pushing H3 loses the writer's reply. Resume by observing
the PR, the receiver and the [saved round](../../group-workflow/examples/ROUNDS.md).

## Try the installed caller

Use a trusted V1 checkout with the [Node 24 tools](../../../TESTING.md#check-a-package).

```sh
node scripts/packages/check.mts group-triggers group-tickets group-workflow group-runner repository-mirror message-delivery group-skills group-discovery review-policy
```

Look for `handoff passed review-cycle.handoff.test.mjs`. The [example](../../../scripts/packages/cases/review-cycle.handoff.test.mjs)
loads nine local packages offline. Only the `@aiur/group-triggers/review`
entry needs Tickets and Workflow. The core trigger planner still loads alone.

| What the host observes | What survives restart |
| --- | --- |
| H1 ready event lost | A complete Repo Events sweep supplies the revision. The destination admits once. After a dropped reply, look up the same attempt. While lookup is unavailable, ticket 43 runs its own review of PR 9 in the same store. The host checks each prompt against its ticket and revision. |
| Duplicate hook or a new ready signal | Keep distinct occurrences and one operation. Withdrawing readiness holds the review. Restoring readiness reuses its admission. Runner checks ownership while delivering the brief and guide to a read-only reviewer. Losing permission or readiness, even after guide delivery, prevents the turn. |
| First actionable finding, from a hook and a sweep | Tickets saves the notice for the parked writer. Workflow checks the step. Runner admits one repair. Only then does Listeners reserve and send one wake to the destination that the host saved when the writer parked. The two sources remain separate observations. |
| A replay and a second finding on that wait | The replay sends nothing. After the first wake, F2 goes to the next turn boundary only while Tickets still reports the writer waiting and an explicit reading for its exact destination reports it active. Otherwise it stays held. Both findings share the one repair admission. A delivery record alone never proves the writer read them. |
| F2 arrives before F1 is sent | Tickets confirms one current finding per PR. F1 stays listed as held until Tickets confirms it again. F2 never replaces or settles it. At the same head, a new wait or a replacement writer does not release a finding that an [earlier notice](../../group-tickets/src/reconcile.ts#L162) names. A new head lets Tickets save it again. It does not release a hold after an earlier message. |
| The caller disappears after reserving or sending | The outcome is unknown, so nothing is sent again. After an unresolved wake, the same writer gets no other repair until evidence from its exact session proves delivery or reading. A failed or superseded wake keeps it held. After a proven delivery, a later repair on a new wait follows its own reading: a wake if idle, the next turn if active. Treat a locked store as unknown and send nothing until it is read again. Ticket 43 continues. |
| The caller dies before it books the repair | With `booksRepairOnce`, a later signal finishes the same repair on the first saved deadline: one booking and one wake. During a pause or after that deadline, nothing is booked. A late first caller adds nothing. Without the promise, the repair stays pending and nobody is woken. |
| Another writer takes over after a wake or a message for the next turn | No repair for the same ticket, generation and PR is admitted or sent, whatever its finding, wait or head. A delivery or read receipt, a failed message, a newer claim or a stop of another attempt does not change that. A finding that Tickets has saved again stays listed as held. Only Runner's terminal receipt for the first writer's exact attempt lets the new writer have one admission and one wake for it. The same finding at the same head still needs the new head from the row above. |
| Reviewer finishes | A fresh Runner client checks the terminal receipt against the admitted session. A running turn, another ticket’s stop or a report from the wrong attempt cannot release another review. |
| H2 answers only F1 | No new review. A verified dispute can reach the authorized person even when Tickets withholds a new notice. An expired grant holds it. |
| H3 after the writer disappears | The host supplies both verified answers and the prior report and stop. A sweep recovers one new review, even if the admission reply disappears. A late event has no effect. Review Policy counts an approval for H3 and excludes H1. |
| One published comment assigned to two rounds | Keep the source in dispute. The host must reconcile each finding with its own original publication. |

Aiur does not report these holds to anyone yet. Until Tickets can track several
findings, the host must show each one to a named owner who can resolve it.

## Connect a trusted project

Call `reviewPass(signal, host)` for one authenticated event or authorized
catch-up. Reconcile the project, repository ID, ticket generation and PR
before applying any event. Give a source a stable ID across retries. Use
one durable ledger per authority across all its listeners.

- **Source** · In `transact`, check current read access. Read the complete
  ticket, grants, PR, reports and exact round, then commit the observation
  and pending operation together. Keep occurrences separate from admissions.
  Return an incomplete snapshot if a page, origin, stop or permission is
  unknown. Withhold outside work, drafts and disabled review rules.
- **Previous rounds** · Keep their original admissions with the project.
  Read the terminal result for the same reservation through Runner. Match
  each report to its saved handoff, change and attempt. Reconcile missing
  history before resuming. A stop from a different ticket cannot stand in.
- **Destination** · In `admit`, check the current facts with `recheck` under
  the reservation lock. Recheck holds, claims, limits, capacity and tool
  restrictions through dispatch. Use Workflow's approved run and
  `resumeStep` offer. Bind its key to Runner's reservation and coordinated
  child using the approved claim generation. Keep the original signal,
  operation, intent and exact binding together. Before delivering context or
  starting the reviewer, use `mayDispatchReview(signal, receipt, view, ledger)`
  on a fresh, consistent read. Start a reviewer only for a review signal.
  This synchronous check cannot launch a worker.
  The host must serialize competing admissions. A reviewer cannot publish,
  approve or merge. Only an authorized publisher can post a finding.
- **Lost repair** · Set `booksRepairOnce` only if the destination keeps one booking
  per `order.key`, even for another finding or step, with the first saved details and deadline, and returns it to every later
  caller. Save Workflow's offer first. Then take one lock, recheck the work, rights,
  holds and that deadline, and book before releasing it. Offer the saved key again
  only if Runner shows it unbooked. Return `null` if a saved offer may still be used.
  `refused` releases the operation, and a later signal starts it again under the same
  key. Keep sweeping after it: a slower caller can still have booked, and only the
  next signal finds that. A passed deadline stays `pending` for a person. Never give it a new one. If no
  offer was saved, the next caller's deadline is the first. Reviews ignore the promise.
  Call `recheck` also when you return an earlier booking. If the finding moves to
  another step while an offer is saved, the repair stays held for a person.
- **Repair delivery** · After admission, use `mayDispatchRepair(signal, receipt, view, ledger)`
  in the transaction that reserves the message. It never permits a reviewer.
  Neither check accepts the other kind of signal. `receipt.attempt` only proves
  the repair admission. Build the message ID from `receipt.key` and
  `signal.finding`. Leave the source and `signalId` out of its ID and digest.
  Without permission, omit `sendUntilMs` in Listeners. A `hold` or a changed
  `current` direction is final for that message. Reconcile an earlier delivery
  even when a new one is refused. Keep the same guard through the send.
- **Earlier messages** · No shipped check holds a second writer, so the host must.
  Before the repair admission, and again in the transaction that reserves its
  message, look for issued messages of the same ticket, generation and PR. Include
  wakes, messages for the next turn, and every notice and claim. For the same
  writer's later repair require its delivery receipt. Another finding on the same
  notice follows the row about a second finding instead. For another writer
  require the first one's terminal receipt from Runner, read again just before
  that transaction. If either is unknown, answer `refused` before reserving
  anything and keep the finding visible. Give each replacement writer its own claim
  generation, Runner reservation and saved attempt. Look up each earlier writer by
  its own attempt, because the stop of one says nothing about another.
- **Destination** · No shipped record binds a wait to its destination, so the
  host must. When the writer parks, save its attempt, account, session and route
  in one write with the wait ID and claim generation. Before each
  reservation, also after a restart, compare the wait ID and claim with the
  current wait, and the rest with the current session. If anything
  is missing or differs, keep the finding visible and send nothing until they
  match again or the writer parks anew.
- **Activity** · Read `idle` or `active` for that full destination. A session name
  can be reused, so it is not enough. A missing or unclear reading sends nothing.
  A delivery or read receipt says nothing about current activity.
- **Recovery** · `lookup` may inspect the exact original destination under
  current authority. Check that the intent and payload name the same operation
  before accepting an admission. A lookup cannot start a worker. Return `refused` from
  `admit` only with proof that no effect occurred or can still occur.
  A crash between booking and dispatch can require an owner to reconcile
  the original intent. Do not clear it to force a retry.

`accepted` and `recovered` identify a destination admission. Keep
`pending` for an uncertain effect. `held` gives no permission to act.
`human` identifies a dispute and supplies no run key. The source observation
and reply are separate commits. A workflow or host restoring a backup must
reconcile the original store before resuming.

## Limits

The exercise uses real SQLite commits, reopened clients, installed admission
checks, listener policy, guide delivery checks and controlled failures.
A test driver supplies PR pages, current grants, profile content, clock,
publication evidence, handbacks, human approvals and a simulated provider
that reports a stop. Runner checks that report against a reopened
reservation and session. The provider's actual exit remains unverified.
The writer's endpoint is a separate local file. The driver writes its receipts,
its activity readings and the destination saved with each wait.
The driver changes the observed head and calls each pass. It uses no resident coordinator,
real writer, network webhook or live reviewer. The writer's disappearance
is modeled by the absence of a callback after the push.

The hold on a second writer lives in this example's driver. A host that omits it
can still wake two writers. The provider reports the first writer's stop here, so
its processes remain unchecked. The driver reads all of its stores as current and
serializes its calls.

The separate [lost repair case](../../../scripts/packages/cases/lost-repair.handoff.test.mjs)
kills real local callers and lets others resume late, each with its own connections.
Its small host gives the `booksRepairOnce` promise with one SQLite write lock on one
machine. The driver above does not give it. The clock, the writer and the
ticket facts are simulated. The case does not cover a second writer, several hosts or
a wake lost after its message was saved. The lost wake case below covers the last one.

The driver reserves only the first writer in Runner. It shows a third writer
waiting for the second, but cannot release it. The separate
[writer case](../../../scripts/packages/cases/writer-stops.handoff.test.mjs)
shows both for two replacements, with a new process for every step. It repeats the
hold in a small host of its own, with Tickets but without Triggers or Workflow.
Its writers are real local processes. The first exits with code 0 after H2 and the
second is killed after H3. Each new writer gets one repair and one wake. A turn
that says it finished, or a read receipt, releases nothing while the process runs.

The host still has these duties. In that case the test does them by hand:

- Watch each writer's process and save its exit in the provider record of its own
  attempt. Runner checks that record, never the process. If the watcher dies first,
  the repair stays held until someone supplies proof of the exit.
- Write each new claim, attempt and wait into the ticket.
- Read the finding again after a push. After the old writer's stop, Tickets still
  refuses the same finding on the same head.
- Run a new pass after the stop. Saving the stop sends nothing.
- Ask `mayStartStep` before the admission and again before the message. A pause or
  a lost grant between them stops the message. The admission stays.

Two callers can run the same pass at once. In the test both are ready before either
goes on, and the test stops each one at named points. It counts admissions, saved
messages and wakes in separate files and reads the receipt on its own. Three parts
keep this safe:

| Part | What it does | What it cannot do |
| --- | --- | --- |
| Runner | Admits the repair once. The other caller finds that admission. | See a pause or a missing stop. |
| The store given to Message Delivery | Reads the saved messages and the ticket, decides and saves in one transaction. A refusal saves nothing. It then dispatches once. It sends one wake for two callers, even without the lock below. If a newer writer takes the ticket in between, it refuses the older one. If the host reads the messages before that transaction, another ticket's message can be lost, and a retry of that ticket then sends again. If there is also no lock and both callers read before either saves, both send a wake. | Read the stops, which come from Runner just before it. Cover the Runner admission, which is in another file. |
| A lock for each ticket, from the example host | Joins reading the stops and the ticket with the action that follows, once for the notice, once for the admission and once for the message. Every change of the ticket or its stops takes the same lock. | Stop a wake whose message is already saved. |

A pause that is saved first stops the next action. A pause that comes during an
action waits until it is saved. If the message was saved first, its wake still goes
out after the pause.

Without the lock, a pause that is saved before the message transaction still stops the
message for both callers, because that transaction reads the ticket itself. The notice
and the admission need the lock. Without it, a pause can be saved after the check, and
the repair is then admitted without a message. The stops are also read before the
message transaction. If a message to another writer is saved after that read, no stop
is known for that writer and the repair stays held. A saved stop that is withdrawn in
between is not seen.

The lock ends when its process dies, so a dead caller blocks nobody. Another ticket has
its own lock and continues.

A caller that dies after the message is saved and before the wake leaves the writer
without a wake. Message Delivery never gives the send order again. The receipt stays
`unknown`, and the owner has to decide.

This lock is one SQLite file per ticket in the test host, on one machine. No shipped
part supplies it, and it does not cover hosts on several machines.

The separate [lost wake case](../../../scripts/packages/cases/lost-wake.handoff.test.mjs)
shows the one exception. A later pass offers the same saved message again, but only to
an endpoint that keeps each message once and looks it up. The host checks the work and
the rights again under the lock that also covers the offer. The endpoint checks its
session and the time to send in the transaction that saves the wake. Killed, late and
simultaneous callers then lead to one wake. If a check fails, or the endpoint gives no
such promise, nothing is sent. An endpoint that breaks the promise wakes the writer twice.
The processes, files and locks are real, on one machine. The endpoint, its wakes, the
clock and the ticket facts are simulated. No shipped endpoint is known to give this promise.

The host holds the repair, not the start of a new writer. Its writers do no work and
start no other processes, so an empty process tree is not shown. The PR, the
grants, the endpoint and the report that a new writer waits are simulated. A wake is
one line in a separate file. The test itself sees each exit.

A third finding on the same notice follows the row about a second finding. In a
trial an active writer got it once for the next turn, even while the second was
unread. An idle writer got nothing, and the finding stayed listed as held. If the
first message was for the next turn, an idle writer still gets the second finding
as a wake. No case pins this behavior.

These cases remain pending in
[#10413](https://github.com/aiur-team/aiur/issues/10413): an older backup, an original
sender that resumes after the stop, a wake from another ticket generation, and
retiring a notice. Until then a held repair can need its owner's decision.

[Publication recovery](https://github.com/aiur-team/aiur/issues/10381),
[live Runner evidence](https://github.com/aiur-team/aiur/issues/9064) and
[the independent consumer](https://github.com/aiur-team/aiur/issues/9254)
remain separate. [BO-18](../../../docs/formal/BO-18.mts) checks trigger
identities and unresolved work. It cannot prove storage continuity or host
authority. Keep the [review contract](../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/REVIEW-CYCLE.md)
for the complete user journey.
