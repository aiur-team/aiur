# Can a former holder still write?

**No, within the assumptions below.** Once a claim generation is superseded, released or seen expired by the store, no later request changes the list of its writes. This holds for any clock samples and any retries. An exact retry can still return the old receipt, but only for a write that landed before the end.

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
- Child grants are not modeled. The replay omits `place`, a changed digest under a used key, the overflow limit and malformed input.
- The replay uses an in-memory transaction. No database, GitHub destination or crash is tested.

**Run** with Node 24 and Lean 4.37.1. Install the [CI tools](../../../TESTING.md#check-the-changed-components) first. Use absolute paths to new, empty folders for `PACK`, `CALLER` and `OUT`.

```bash
here=$PWD/docs/research/2026-12-31-worker-verification   # from the trusted V1 root
node scripts/packages/pack.mts "$PACK" work-claims
(cd "$CALLER" && echo '{"private":true,"type":"module"}' > package.json &&
  npm install --offline --ignore-scripts --no-fund --no-audit "$PACK"/*.tgz)
bash "$here/claims-run.sh" "$LEAN_BIN" "$CALLER" "$OUT"
```

It takes about a minute on four cores. It stops on a failed or missing theorem, an incomplete table, a missing comparison, a difference, a faulty copy that is missing or not caught, or another version of Lean or Node.
