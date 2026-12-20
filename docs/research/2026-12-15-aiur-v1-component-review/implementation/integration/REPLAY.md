# What a replacement reader can establish

**Offline research fixture for [coordinated work](COORDINATION.md).** Three trials passed on Linux with Node 24.22.3 and Git 2.56.1. Each trial reproduced three unsafe outcomes in separate controls. Two tickets both claimed the same manifest. A repeated label removal erased a newer pause, and a conditional write at the claim store missed an intervening stop at the tracker.

## Repeat the exercise

From the repository root, run [replay.mts](replay.mts) with Node 24 and Git available on the path.

```sh
node docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/replay.mts
```

The script needs permission to spawn Git and fresh Node processes. It creates three temporary bare repositories with empty templates, uses only synthetic records and removes the trial directory on exit. It installs nothing and makes no network requests.

## What happened in each trial

| Fault or control | Observed result |
| --- | --- |
| Different tickets requested overlapping files | Separate create-only refs accepted R/42 and R/43 for the same `package.json`. With a shared repository scope, the stale second transaction failed. Rechecking found the overlap. No grant or partial reservation remained for R/43. A narrower request for `b.ts` succeeded. |
| Two instances raced to create the same claim for R, ticket 42 | Exactly one Git process created the ref. The winner could record three child keys across the instances and a second host on disjoint files. A fourth child overlapping a file was refused. Replaying the first key requested lookup. Changed input conflicted. |
| Loss after acceptance | After deleting A's local directory, two new Node processes independently read the shared intent and all three matching synthetic provider receipts. Both reported Active, Paused and Blocked with five causes and unknown liveness. S, ticket 42 stayed Open. |
| Loss before acceptance | U had an intent with no provider receipt. The reader returned unknown eligibility without assigning a phase. The original key required lookup and a new attempt was withheld. The trial ended with three provider receipts total. |
| Removal, re-addition and a delayed retry | The unsafe control removed the new pause. A conditional edit against the original tracker revision failed. An expired hold update could not clear the renewed hold. After releasing the pause and hold and answering the current Request, the manual blocker and missing artifact still remained. |
| Missing dependency page or disconnected claim store | Both withheld admission. A known blocker stayed visible on a partial read. Restoring all evidence allowed consideration of fresh work without starting it. |
| Transfer from A to B and back to the same A identity | A current reference transaction succeeded on a control ref. The original generation failed. Reopening then invalidated the previously current generation's completion. No protected result appeared. |
| Pause after the final read | A write verifying only the claim ref succeeded after a tracker pause. A fresh admission read withheld the child. A versioned hold committed on the claim ref defeated the stale transaction there. |

## Why ticket identity is insufficient

R/42 requests `a.ts` and `package.json`. R/43 requests `b.ts` and the same manifest. Both read the empty repository scope before either writes. A single Git transaction records the winning ticket grant and conditionally replaces the repository's path map. The second writer must refresh after losing the comparison and check every requested path again. The first claimant keeps both files throughout.

Coordinate overlapping scopes with one authority and keep unrelated work eligible. A single map per repository makes even disjoint writers contend briefly. This example tests the invariant on exact declared paths. It leaves path aliases, undeclared writes, lock granularity and throughput open. If separate tickets need one manifest edit, assign that edit to one owner.

## What still needs proof

The fixture uses [Git reference transactions](https://git-scm.com/docs/git-update-ref) with an expected object ID. The protected effect is itself a ref creation. The tracker revision check is a hypothetical capability. GitHub's label removal by name cannot establish that a label still represents the original stop. Reconcile ambiguous replies before retrying. For a strict stop, serialize the hold and admission at one authority.

Only the initial claim creation races actual writers. The remaining interleavings, holder changes, exact file scopes and clock are scripted. Fresh readers start in empty directories on the same computer. Deleting a fixture directory simulates disk loss. A receipt simulates provider acceptance and says nothing about current health, safe termination or delivery. No actual provider, process launch under a lease, permission decision, quota, clock skew, power failure or distributed Git service was tested.

Use the [two-host acceptance cases](COORDINATION.md#first-acceptance-run) before relying on shared writes. Check provider lookup by key after permanent loss, denied reads, simultaneous host and account limits, retention and the cost of refreshing authoritative facts. The [separate publication experiment](../../audit/lease-race.md) also exercises disconnected local journals and lost replies.
