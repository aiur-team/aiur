# Can a former holder still write?

**No, within the assumptions below.** Once a claim generation is `Over` in the model, no later request changes the list of its writes. `Over` means that a newer generation exists or that the store has saved a time at or after the end. No theorem shows which step produces `Over`. That a transfer, a release or a seen end does so is read from the definitions and checked by the replay. This holds for any clock samples and any retries. An exact retry can still return the old write receipt, but only for a write that landed before the end. A repeated acquire can also return its old grant. That gives no authority.

Two more theorems support this. `reachable_inv`: claims that are live at the last saved time never share a file, and each operation is written at most once. `generation_has_one_holder`: a generation keeps one holder, and generations never go back.

| Evidence | Result at `fe1a9760` |
| --- | --- |
| Lean proof of [the model](claims-fence.lean) | Five theorems. No bound on works, holders, generations, operations or steps. No `sorry`. |
| [Replay](claims-replay.mjs) of the installed package against [the same functions](claims-explore.lean) | 73,017 states × 75 events, 5,476,275 comparisons, 0 differences |
| [Six faulty copies](claims-mutate.mjs) | All caught. The existing component tests also catch each one. |

The TypeScript is compared with a proved model on a small fixed domain. It is not itself proved.

**Assumptions.** One store decides and saves each step together and never loses leases, receipts or its saved clock. The destination decides and writes in one transaction, on the same lease and clock record as the claim store. A destination with its own copy or clock is outside the proof. Holders are authenticated and file names are canonical. The model takes each request's file list as already sorted and without duplicates, which the source does first.

**Limits**
- Expiry counts from the latest time the store *saved*. If nobody contacts the store after the end and its clock then steps back, the former holder can still write. No successor exists at that point.
- The model covers the decision inside `commitEffect`, not its wrapper: a write that throws or returns a promise, a destination that changes the answer, or one without `transactEffect`. The replay uses only a well-behaved destination.
- No theorem catches a release that changes nothing. The replay and the component tests do.
- `nothing_before_first_sample` covers leases and receipts. It says nothing about saved effects.
- The replay never has two live claims at once, because both works want the same file. A package that refuses every second live claim gives 0 differences. The component test `cross-ticket publication scope is all or nothing` catches it.
- The replay never uses a wrong holder with the right generation, or a file list other than the claim's own. The model has these checks. Without the holder or file check in `commitEffect`, the holder or complete-list check in `changeHolder`, or the holder check in a release, it still shows 0 differences. Component tests catch all five. Without the complete-list check in a release, it also shows 0 differences. At `2eb81228` none of the 37 component tests caught that. Since [#10687](https://github.com/aiur-team/aiur/issues/10687) one does.
- Child grants are not modeled. The replay omits `place`, a changed digest under a used key, the overflow limit and malformed input.
- The replay uses an in-memory transaction. No database, GitHub destination or crash is tested.

## Why each control fails

The replay judges harm from the grants and clock alone, without asking the model. Counts are for one of the four shards.

| Faulty copy | Differences | Harm it found |
| --- | --- | --- |
| rollback: a clock that steps back is accepted | 650,310 | An ended lease revived, an ended write accepted, one file held twice |
| anyGeneration: a write with another generation is accepted | 4,352 | A write without a grant, a superseded write |
| sameGeneration: a transfer keeps the generation | 3,550 | Two holders of one generation |
| lateRenewal: renewal after the end is accepted | 7,812 | An ended lease revived, one file held twice |
| lastInstant: a write at the exact end is accepted | 3,106 | An ended write accepted |
| shorterRenewal: a renewal can shorten the lease | 86 | None. A lease that ends early breaks the contract, not the fence |

No Lean control weakens one of the five theorems.

## Run

Use Node 24 and Lean 4.37.1. Install the [CI tools](../../../TESTING.md#check-the-changed-components) first. `PACK`, `CALLER` and `OUT` are new, empty folders. Use absolute paths for `PACK` and `CALLER`, because the steps change folders.

```bash
here=$PWD/docs/research/2026-12-31-worker-verification   # from the trusted V1 root
node scripts/packages/pack.mts "$PACK" work-claims
(cd "$CALLER" && echo '{"private":true,"type":"module"}' > package.json &&
  npm install --offline --ignore-scripts --no-fund --no-audit "$PACK"/*.tgz)
bash "$here/claims-run.sh" "$LEAN_BIN" "$CALLER" "$OUT"
```

It takes about a minute on four cores. It stops unless each of the five named theorems is accepted exactly once with standard axioms. It also stops on an incomplete table, a shard that is missing or run in place of another, a difference, a faulty copy that is missing or not caught, any text that a replay writes to stderr, or another version of Lean or Node.
