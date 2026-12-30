# Recover one launch after a client disappears

Use [`bindAttempt`](../src/launch.ts) with one stable project dispatch key. The
[installed example](../../../scripts/packages/cases/restart-peers.handoff.test.mjs)
reopens the project journal and the machine's shared capacity store through a second client.
It uses the existing host ports. No additional service or storage product is required.

## What the host must save

1. Serialize each decision with other callers, pause, replacement and grant changes. Recheck
   permission, the current generation, claims, holds, target and workspace before submission.
   Read the current queue revision under the gate each time. A change during checkout
   invalidates that preparation even when the project generation is unchanged.
   Read controls from a project-owned connection, independent of client lifetimes and
   open read transactions. A client holding an older snapshot cannot supply admission facts.
   Verify continuity of **both** stores with an independent owner. If the machine store is
   suspect, block new grants for every project on that machine.
2. Reserve the logical attempt through Runner. Before asking Host Capacity, persist the
   preparation owner and exact reservation request, including host, boot, project, attempt,
   dispatch, binding, digest and resource needs. Use a fresh dispatch and tree binding on
   each preparation. Only `granted` permits new preparation. An exact `receipt` identifies
   the original grant. An `ended` grant stays closed. When replaying a saved request,
   the example supplies `sample: null` so an absent dispatch cannot allocate a grant.
3. Prepare a private checkout for that grant. Before calling Runner with a payload, commit
   the entire launch, including the original intent, grant, binding, path, revision, snapshot
   and exact payload. Only `admitted: true` permits the one submission under the gate.
   Recover existing work by its original scoped key and request digest. In the example the
   digest identifies the requested work and input. Reloading the worker's turn limit changes
   the generation but leaves the request intact. Different input under the same key conflicts.
4. If a send can wait in a queue, the worker owner must check again at the actual start.
   Serialize that check with controls and settlement. Require the exact saved launch, current
   permission, matching generation and queue revision, clear holds, an open grant for that
   binding, confirmed admission and no fence or seal. A pause blocks even an admitted send
   that has yet to start. It leaves a running worker alone. A rejected send alone cannot free capacity.
5. Under that same gate the worker owner must durably claim each binding once before starting
   any asynchronous work. Keep this record across client restarts, independently of the session
   and reply. Once claimed, reject duplicate delivery and never issue `ProvenNonStart` for that
   binding. A lost reply leaves the outcome unknown until the original worker can reconcile it.

## What a replacement can do

Use `inspectAdmission(intent, db, { attempt, payload })` from `@aiur/group-runner/attempt`
under the same lock, outside a SQLite transaction. Never submit the payload to learn its
status. An open read transaction, a missing record, a changed identity or an unknown result
leaves the slot occupied until reconciled.

| Interruption in the example | Evidence on reopening | Starts for that logical attempt |
| --- | --- | --- |
| Capacity granted before the reply | Exact request yields the grant receipt. Runner reports `reserved`. | One after safe retirement and fresh preparation |
| Launch saved before admission | The saved launch still matches an unbound reservation. | One after safe retirement and fresh preparation |
| Admitted before submission | Query the original worker. The fixture obtains a durable refusal covering every future send. | Zero |
| Worker started before reply | Recover the original session. Wait for its terminal report and fence later sends. | One in total |

In every row, first prove that the original preparer cannot act again. Require a seal that
prevents new members and a count of zero for the **exact** tree, including helpers. For
admitted work also require terminal or fenced non-start evidence from the original owner.
Release that grant through Host Capacity and confirm the result. Use `release` on the same
boot. A client restart cannot justify `settle` for a previous boot. Require a new disk
sample taken strictly after release where storage overlaps.

Only an unused reservation can prepare again on that attempt. A later request for new work
needs its own authority.

## Pause or disconnect one project

When the generation changes, save the new control and check unused preparations from the
superseded generation under the same gate. Apply the same admission, preparer and tree checks
as on restart. A pause alone releases nothing. If evidence comes later, the example's
`host.reconcile('A')` repeats the check while A stays paused. It requests no new work.

When A disconnects, preserve its grants even if its control is unknown. B can use the remaining
capacity with its own current control and a trusted shared ledger. The fixture keeps an old
SQLite read at generation 1 open while another client observes pause at 2 and resumes at 3.

## Lose a control client before the pause reply

Both projects run ticket 42 under a shared ceiling of two workers. Keep the original
in-process check and compare it with two runs using separate Node processes for A's
control clients. In one run Configuration rejects a negative turn limit. In the other
the validator throws. In both runs the rejected revision stays pending.

1. A child opens A's SQLite file and calls `changeGeneration`. It signals from inside
   validation and waits while B records 25% on its original attempt.
2. The child commits the pause at generation 2 and signals before `transact`
   returns. The parent checks that pause on another connection, kills the
   child and waits for it to close. B reaches 40%. Both worker slots remain occupied.
3. A fresh child attempts to resume generation 1. Expect `stale`. The parent recovers
   the pause receipt, last accepted settings, queue and worker identity. B reaches 65%.
   A delayed lookup from generation 1 also returns `stale` and cannot undo the pause.
4. A terminal label alone leaves A's grant open. Supply the exit report, fence and empty
   sealed tree. Only after release and a fresh disk sample can B start ticket 43.
   Its original worker reaches 80% with the same grant, settings and queue.

The negative control signals after writing the pause but **before commit**. SQLite
rolls it back on exit. The fresh client can apply the old resume, exposing the lost pause.

Pipe messages determine the order of events. Each child has a five-second timeout.
The parent also stops a blocked child on failure and allows one second for it to close.
Before the negative turn limit run, the example deliberately throws in the parent
while A waits inside validation. It checks that the child closed with `SIGKILL` before
the original error reached the caller, that A's state is unchanged and that the next
client can open the same database and complete the check.

## Resolve uncertainty

Keep the original identifiers and stop retries. Ask the machine owner to verify the live
store and boot, and the launch owner to reconcile the original attempt and any queued sends.
A copy missing the latest SQLite WAL can report `reserved` after admission. A matching path,
matching journal row or current grant cannot establish continuity. If continuity was lost,
recover independent worker or final fence evidence and reconcile the capacity ledger before
resuming. Keep the hold if any evidence is missing. To disable this example, stop issuing
new dispatches and retain outstanding records and holds through settlement.

## Reproduce the checks

On a trusted V1 checkout with its offline tools, run
`node scripts/packages/check.mts configuration group-queue group-runner host-capacity project-runtime`.
Look for `handoff passed restart-peers.handoff.test.mjs`. This includes the original
control, both client exits and the uncommitted pause.
The case also checks concurrent retries, a paused project with a running peer, a settings reload,
a queue change during preparation, the stale copy, damaged records, a helper and a refused release.
Across nine delayed sends, only the unchanged one starts. The other eight encounter a pause,
reload, revoked permission, queue change, uncertain store, closed grant, fence or seal.
The duplicate-delivery check repeats a send before and after client replacement and during
session setup. Two distinct bindings in the same project each start exactly once.
Two other deliberately wrong variants show the failures. Admission first loses the launch.
An owner that trusts the queued grant and falsely reports a seal allows a start after release.

The control clients, SQLite commits and installed package calls are real. The parent
stays alive with the worker handles, start records and shared capacity store. A has no
unused preparation in the child cases. The other launch interruptions throw at the named
steps. One event loop simulates the host gate. Store witnesses, worker responses, fencing,
worker counts, workspace preparation and the clock are simulated. Atomic commit across
stores, host crashes, service supervision, live providers and billing remain untested.
The live exercises in #9202 and #9064 remain on hold.

`node components/verify/tools/check.mts 9201` checks [BO-37](../../../docs/formal/BO-37.mts).
The separate restart table covers 360 combinations for one attempt, including both stores,
worker evidence, preparer state, tree state and release confirmation. It checks six weaker
rules. Two additional controls reorder the writes. The model does not execute the host.
