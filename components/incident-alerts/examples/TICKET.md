# One optional ticket for a confirmed incident

Keep recording failures with `commitObservation`. Recording an alarm never files work.
For an authorized Alerts snapshot, call `incidentTicket(project, episode, state)` from
`@aiur/incident-alerts/ticket` with the opening ID returned by Alerts. Retain the notice,
episode and event records together, preserving shared references on restart.

* `open` offers one Intake request. Reserve the `incident-alerts` consumer and the
  `["incident", episode]` key in that project. Use opaque, shareable event IDs, origins
  and topics. Only the stable reference may leave Alerts after approval. Keep proofs,
  run IDs, instructions and creator messages private.
* Read the episode again to show current evidence and the number of distinct known runs.
  A repeated event adds nothing. Two events for one run retain both proofs.
  An unknown run adds no known run. The read scans retained history.
* `unconfirmed` lists the evidence for each event separately. A missing cause gives no
  ticket, even when several failures have identical text. `unavailable` gives no authority.
* `recovered` preserves the old evidence and stops filing. Recovery neither verifies
  a fix nor closes the ticket. A later opening gets its own ID, as does a different cause.

## Local caller

Call [linkIncident](ticket.mts) only on an explicit filing request. Supply a store bound
to the authenticated actor and an approval callback for the exact create proposal.
Read the current Alerts permission, opening and tracker grant under the tracker lock.
Change the grant on any replacement of rights. Commit the effect, key and ticket together.
Intake can then find the same reference after a lost reply. On an unknown outcome, keep
the key and retry through Intake with fresh access. A destination that cannot commit
these records atomically needs its own safe receipt protocol.

Call `attention` with fresh Inbox readers for creator requests and active incidents.
Each list has its own limit. Preserve the original creator time and use an unknown age
for episodes without a recorded time. The reader checks access again when opening a link.
No alarm updates a creator outcome, takes a case or changes queue priority.

Run `node --test components/incident-alerts/src/ticket.test.ts` from the checkout.
The [installed caller](../../../scripts/packages/cases/incident-ticket.handoff.test.mjs)
uses the six public packages with synthetic observations, private outcomes and a simulated
tracker. It restores the saved owners after losing a reply and checks one send for
53 failures of a confirmed cause. This fixture makes no live delivery claim.
