# Check one maintainer assignment after a restart

The trusted lead runs this Node 24 example on one machine. Keep its SQLite file in a private directory and retain the returned location separately. Call `createDesk(file, repoId)` **once** for a new checkout authority. Always use `openDesk(location)` on resume. If the journal is missing, replaced or unavailable, stop and reconcile with the original lead. Creating a replacement would discard the outstanding reservations.

Use an opaque recipient ID and operation ID. Supply the entire set of canonical, repository-relative file names, resolving aliases before reservation. Pin the full lowercase GitHub commit ID and the SHA-256 digest of the expected task packet. Keep the packet text, account details, machine names, evidence and journal path private.

```ts
import { openDesk, assignmentDigest } from './desk.mts'

const desk = openDesk(location)
const assignment = desk.reserve({ ...request, action: 'acquire', base, packetDigest })
if (typeof assignment === 'string') throw new Error(assignment)

// The recipient obtains this fresh, single-operation reply through the established lead.
const reply = desk.lookup(assignment.op)
```

The recipient compares the delivered record field by field with the independently expected task and the live reply. Recompute `assignmentDigest(expected)` from the expected fields. It hashes UTF-8 JSON for the ordered array `["desk-v1", journal, repoId, workKey, op, holder, scopes, base, packetDigest, generation, expiresAtMs]` using SHA-256. Scopes are unique and sorted. Require the matching journal, current generation, original deadline in milliseconds, a live lease and the expected delivery status. A digest identifies content. It cannot authenticate a sender, establish freshness or authorize a write.

1. After the intended recipient confirms delivery, the lead calls `desk.acknowledge(assignment)`. If the reply was lost, look up the original operation before doing anything else. Repeating a reservation can return an expired historical record.
2. The lead records the acknowledged worker's return using `desk.returnEvidence(assignment, evidenceDigest)`. Only after checking the evidence, checkout and stopped worker should the lead call `desk.release(assignment, evidenceDigest)`. Both calls require the same lowercase SHA-256 reference. A successful handback can be replayed without changing a successor.
3. For an unanswered, expired or otherwise uncertain handoff, inspect the checkout, preserve unfinished changes and confirm the worker has stopped through an independent trusted source. Only then call `desk.reconcile(assignment, { workerStopped: true, checkoutChecked: true, digest })` with the SHA-256 reference to that evidence. Unknowns leave the hold in place. A successor needs a new operation and the last generation as `expectedGeneration`.

The lead authenticates callers and checks evidence outside the journal. SQLite serializes claim and delivery decisions together. Real Work Claims handles acquisition and live release. Expiry ends the lease while unresolved checkout paths stay blocked. This example cannot fence a remote publisher, stop a worker, coordinate independent journal copies or detect a backup restored over the same identity.

Run `node --test components/work-claims/examples/desk.test.mts` from the trusted repository. The exercise uses disposable files, real Node processes and injected clock readings. It makes no network requests.
