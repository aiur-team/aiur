# Does Aiur V1 need a database?

**Recommendation · 16 December 2026.** Ship the first standalone run without a database dependency. Use the provider's existing result if a second process can recover and verify it. Otherwise write one durable local attempt record. Keep GitHub authoritative for work tracked there. Add local SQLite only for a demonstrated transaction or query need. Reserve shared PostgreSQL for a contested guarantee that simpler owners cannot enforce.

Two machines can work independently without sharing a database. Two machines promising the same last slot need one decision maker. Decide which operation must be exclusive before choosing its storage.

## Proposed ownership

| Fact | Smallest sufficient owner | What a second machine may do |
| --- | --- | --- |
| Project policy and setup | Versioned repository files and explicit local settings, resolved by BO-21 | Read the effective revision. Keep machine-specific settings local. |
| Tracked work, PRs and checks | GitHub through BO-07 and BO-02. BO-09 derives Open, Active or Done and reports holds separately. | Refresh before acting. A local queue or cached check cannot complete work. |
| Attempt, output and verification | BO-01 stores the provider handle, artifact digest and exit record. The verifier records its own result for that digest. | For coordinated attempts require [shared intent and independently recoverable acceptance](integration/COORDINATION.md) even if the original host and disk disappear. An unresolved receipt blocks replacement. |
| Ticket claim | One BO-03 record per repository and work key, with attempt, generation and expiry. Try the existing conditional GitHub ref first. | Compete against the same observed version. A display label, assignee or synced copy grants no rights. |
| Request and Command | One BO-15 writer per Request revision. Record the authorized response before notifying readers. | Submit to that writer. A second answer conflicts even if both clients started offline. |
| Machine capacity | Native admission or one BO-28 owner for all projects on that machine | Read dated capacity. Ask the destination for an actual grant. |
| Provider allowance | A provider-enforced limit, disjoint allowances or one BO-25 reservation authority per shared account window | Count aliases against the same allowance. Idle compute grants no extra spending rights. |
| Queue and fleet views | BO-29 owns the desired queue revision. BO-32 and BO-39 rebuild dated views from owner records. | Propose a change against a known revision. Report peer acknowledgement separately. |

## What other factories actually do

These are source and design observations at the [pinned revisions](../studies/shell/pins.json). They establish mechanisms and tradeoffs. No comparative database benchmark was run.

- **Symphony** specifies [one scheduler and tracker-driven recovery](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/SPEC.md#L48-L58). Its [restart contract](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/SPEC.md#L1690-L1704) explicitly loses retry timers and assumes no recoverable session. Recompute eligibility this way. Persist any accepted operation whose repetition could duplicate a launch or charge.
- **gstack** puts [workflow leases beside the installation](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/bin/gstack-lease#L2-L21). Its [process check](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/bin/gstack-lease#L113-L155) accounts for PID reuse. This protects one shared checkout from an updater. A remote worker cannot establish local process liveness from that file.
- **Gas Town** describes [one daemon-managed Dolt SQL server per town](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/docs/design/dolt-storage.md#L11-L19). [Child processes inherit its endpoint](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/docs/design/dolt-storage.md#L39-L50). One server gives cooperating clients a common store and adds startup, health and routing responsibilities to the installation.
- **Gas City** can [keep the work ledger separate](https://github.com/gastownhall/gascity/blob/7b8fe12c52201372714904511380f9d423a01ca2/cmd/gc/init_storage.go#L70-L121) while sharing a local SQLite binding for graph, sessions, messaging, orders and nudges. Remote session runtimes trigger a single-store fallback or an explicit split refusal. Put state where its actual readers can reach it.
- **Paperclip** [locks project rows in ID order](https://github.com/paperclipai/paperclip/blob/88826b5bbc3239ab92defdacacbc62fbf8f36e8d/server/src/modules/execution-admission/adapters/postgres.ts#L22-L30). Its [admission writer](https://github.com/paperclipai/paperclip/blob/88826b5bbc3239ab92defdacacbc62fbf8f36e8d/server/src/modules/execution-admission/adapters/postgres.ts#L72-L82) leaves capacity and claiming to the caller under the same locks. A transaction can protect a compound decision only if every writer uses it.

### What Beads synchronization guarantees

[Beads uses local Dolt for issue data](https://github.com/gastownhall/beads/blob/4c21ddec803fe9c9c36e23d4605b0eade98af753/docs/core-concepts/sync-concepts.md#L6-L33). Its push and pull can use a Git remote under `refs/dolt/data`. JSONL serves interchange. Beads documents a separate backup operation. A project that already chose Beads can keep that tracker behind BO-07. Adding another writable issue history alongside GitHub would introduce a conflict policy for every status change.

[Claiming checks the issue row version and status](https://github.com/gastownhall/beads/blob/4c21ddec803fe9c9c36e23d4605b0eade98af753/internal/storage/issueops/claim.go#L136-L192). A retry by the same actor can succeed. Aiur needs distinct attempt IDs even for workers sharing a login. [Live leases stay on the granting replica](https://github.com/gastownhall/beads/blob/4c21ddec803fe9c9c36e23d4605b0eade98af753/internal/storage/issueops/lease.go#L164-L170). Synced status and assignee communicate a claim after the fact.

The [reclaim guard](https://github.com/gastownhall/beads/blob/4c21ddec803fe9c9c36e23d4605b0eade98af753/internal/storage/issueops/lease.go#L884-L910) can skip imported leases that positively identify another replica. Unknown provenance remains eligible. [An unnamed local node or an explicit cross-replica override removes the filter](https://github.com/gastownhall/beads/blob/4c21ddec803fe9c9c36e23d4605b0eade98af753/internal/storage/issueops/lease.go#L868-L881). The authors also [require both lease lifetime and grace to exceed the sync interval](https://github.com/gastownhall/beads/blob/4c21ddec803fe9c9c36e23d4605b0eade98af753/internal/storage/issueops/lease.go#L913-L923) for federation. An unbounded outage defeats any fixed interval. Distinguish that topology from several clients using the same online database.

## The failure that changes the design

Aiur already has [conditional GitHub ref writes and read-back after errors](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/ownership/github_ref.ex#L1-L19), a [pre-action ownership check](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/ownership/fence.ex#L3-L16) and [PostgreSQL lease tables](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/instance/lease_store/postgres.ex#L6-L46). Even a fresh ownership read leaves time for transfer before publication.

In the [local experiment](../DECISIONS.md#local-claim-experiment) and [disconnected replay](../audit/lease-race.md#observed-results), the critical ordering was check, transfer, publish. Across twelve disconnected trials, both local claims succeeded each time. One shared claimant won per trial. Independent publication accepted twelve stale results. Checking the owner inside the result transaction accepted zero stale results. All twelve lost replies resolved after handback.

Those results apply to a Git ref as the effect. They establish no atomicity for a GitHub merge, model start or API request. Moving the claim into PostgreSQL leaves that gap intact.

**Proposed rule.** Have the destination reject obsolete generations during the effect, or give one authorized publisher exclusive control of publication and transfer. That publisher must retain unresolved operations durably and hold conflicting transfers across restarts. If neither route works, allow local preparation only. Keep the live [shared-action proof](../DECISIONS.md#claims-leases-and-publication) open.

## Start small and test the next boundary

1. **One writer.** Keep versioned intent and result files outside worker-writable paths. Publish each record with a flushed temporary file, same-filesystem rename and directory sync where supported. Use exclusive creation for first acceptance. A rename alone does not arbitrate competing updates. Store artifact references and digests. Keep private logs local.
2. **One host with competing writers.** If native controls cannot serialize the final slot, use a local SQLite transaction for grant and receipt together. Keep a disposable query index rebuildable. Back up authoritative receipts separately and test recovery. Never share a writable SQLite file across peers or treat replicas as additional grant owners.
3. **Contested work across hosts.** Prefer the existing destination or a single reachable owner. Use PostgreSQL only if multiple independent writers need an atomic shared budget or admission decision that simpler arrangements fail to provide. Lock affected resources in stable order, check bounds and record a unique reservation and receipt together. Keep the remote call outside the transaction. Hold disputed reservations until settlement.
4. **Migration.** Compare the new reader against saved owner records. Drain pending operations, stop the previous writer, transfer outstanding keys and generations and switch one scope. Reverse only after reconciling writes accepted since cutover. Keep unrelated components independent of the new store.

### Offline and lost-reply protocol

- Before an effect, persist its destination, stable project and work identity, logical operation key, input digest, approved revision if required and current generation. Separate retry attempts from the logical key. Preserve receipts throughout the retry window. Reject expired keys.
- Offline, finish permitted local computation, preserve artifacts and queue suggested edits against their base revisions. Hold contested starts, shared mutations and unreserved spend. A global pause can report acknowledgements only from reachable peers.
- On reconnect apply pauses and revocations first. Refresh identity and ownership. Query the original destination by key. Return matching evidence, reject changed input and retry a proven missing effect only through current admission. If lookup fails or history expired, the outcome stays unresolved. Never redirect the operation to a replacement machine.
- Apply queued edits conditionally. If another revision won, show the difference and require a fresh decision. Rebuild views with source age and gaps. Keep approval history separate from message reads.

### Proposed tests that would change the recommendation

| Smallest probe | Reject or simplify the design when |
| --- | --- |
| Kill the caller immediately before and after provider acceptance. Reopen by key twice. | A second launch or fabricated success blocks rollout. Drop the file journal if native recovery alone returns the same verified evidence. |
| Race two processes for one host slot. Kill the winner after commit and before reply. | Reject the adapter if two grants succeed or a slot is reused early. Keep native admission if restart preserves one identifiable grant and verified release. |
| Disconnect two hosts sharing the last provider unit. Resume in reverse order after a reset. | Two accepted obligations break the cap. Try disjoint limits or one owner before a shared database. If the authority is down, unrelated local work must still run. |
| Transfer a claim during a delayed publication. Drop the reply and transfer back to the original actor. | Any stale effect or unresolved duplicate blocks shared publication regardless of database. Require a distinct generation on return and one recoverable result. |
| Replay the same frozen queue and history through file and indexed reads. | Keep files unless the index meets the [predeclared performance rule](LEAN.md#when-an-optimization-earns-its-complexity) including rebuild, disk use and recovery. Count request-to-verification time. |
