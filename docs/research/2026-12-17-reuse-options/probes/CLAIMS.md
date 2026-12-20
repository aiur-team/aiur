# Can the previous owner still overwrite a result?

**V1 decision for [Work Claims #9071](https://github.com/aiur-team/aiur/issues/9071)** · [Rule](../../2026-12-15-aiur-v1-component-review/implementation/integration/COORDINATION.md#required-revisions-to-the-earlier-sketches) · [Two-worker replay](GRAPHS.md#when-two-workers-see-the-same-work)

**Require the destination to reject a superseded generation when it commits the result and its receipt.** Checking ownership earlier, even inside the same SQL statement against a different row, allowed a stale write. For local Postgres effects prefer a conditional update of the row that stores the active generation. Use a locked grant row in the same transaction where many effects share one authority. If a target cannot enforce the contract, report the protected operation as unsupported.

This recommendation applies to a **coordinated** publication. A local agent editing a disposable preview need not install a database. A test of one Postgres design does not justify making Postgres a general factory prerequisite.

## One counterexample, two checks

A worker observes generation 4. A transfer makes generation 5 current. The new owner publishes its result. The old worker finishes late. Each publication has a distinct identity, so even perfect duplicate elimination would allow both. Success means the visible result is still 5 and there is no receipt for the late action from 4. Legitimate earlier receipts survive the transfer.

### Model

[ClaimTransfer.tla](ClaimTransfer.tla) models two writers with one attempt each, one replacement, a result and a receipt set. A transfer can interleave between reading the grant and committing. The model records the active generation at each commit to distinguish a late result from an earlier legitimate one.

| TLC run | Observation |
| --- | --- |
| Check the active generation at commit | All 15 reachable states explored. Every receipt agreed with its owner at commit. A published result from 5 never reverted. |
| Use the earlier observation | Observe 4 → transfer → commit 4 violates the receipt rule. |
| Check for visible reversion separately | Observe 4 → transfer → observe 5 → commit 5 → commit 4 overwrites the newer result. |
| Try to disprove progress by forbidding any result from 5 | The guarded model reaches a result from 5. This rules out a vacuous solution that rejects every write. It does not establish eventual delivery. |

### Database

[Two connections and four conditions](claim-store.mjs) · [Captured results](claim-store.txt) · [Postgres Read Committed](https://www.postgresql.org/docs/16/transaction-iso.html#XACT-READ-COMMITTED) · [Row locks](https://www.postgresql.org/docs/16/explicit-locking.html#LOCKING-ROWS)

Test the same visible order using two clients at Read Committed. B holds the transfer and publication of 5 open in one transaction. A submits its old write while generation 4 is still visible. Wait until Postgres confirms A is blocked by B, then commit B. Verify the old write count, visible result and complete receipt set. Reset the synthetic tables for each trial. In every case the receipt is inserted only from the rows the publication actually changed.

| How A checks generation 4 | Stale writes on 16.16 | Stale writes on 19.0 | Final result | Receipts |
| --- | ---: | ---: | ---: | --- |
| Earlier read alone | 10/10 | 10/10 | 4 | 4 and 5 |
| One update with an ordinary `EXISTS` on a separate grant row | 10/10 | 10/10 | 4 | 4 and 5 |
| Same grant lookup with `FOR UPDATE` | 0/10 | 0/10 | 5 | 5 |
| Condition on the destination row's own generation | 0/10 | 0/10 | 5 | 5 |

An updating statement can recheck its changed target while still seeing an older snapshot of a different row. Putting a read in the same SQL text therefore falls short of the model's atomic condition. The locked case waits for the grant row and rechecks the generation after B commits. The colocated case compares against the updated destination row. Both assume transfer and publication use the same authority and that every writer honors that protocol. Ten repeats check the forced schedule. They give no production failure rate.

## Acceptance boundary

1. **Work Claims** supplies a scoped holder and generation. **Workflow Engine** retains the original operation identity across recovery. **The effect owner** compares the active generation at the destination and returns the durable receipt or a definitive rejection. A lost answer with no conclusive lookup stays unresolved.
2. At the selected destination, pause the old writer, transfer ownership and finish the new write. Resume the old one. Inspect the stored value and both receipts. Repeat with the **same source revision** and different owners. A revision match alone cannot detect ownership transfer.
3. Run the inverse order. Accept the earlier legitimate action, transfer, then recover the earlier receipt without reapplying it. Verify duplicate delivery and changed input independently. A transfer must preserve that history.
4. With separate rows, agree on one lock order and test cancellation and contention. Never hold a database transaction while an agent thinks or waits for a person. For a remote provider, a local transaction cannot condition its external write. Require an equivalent destination guarantee or one publisher that serializes transfer and publication and reconciles uncertain writes.

**Limits.** No production adapter was implemented. This transfer model omits lease time, process death, partitions and duplicate delivery. The [separate expiry check](LEASE.md) holds the generation fixed and varies time and access to the authority. The SQL test combines transfer and the new publication in one transaction. A target that separates them needs both interleavings tested. See the [lost-reply tests](GRAPHS.md#durable-workflow-recovery) for the separate question of replay.

## Reproduce offline

Use Node 24, the two package trees from [the graph experiments](GRAPHS.md#reproduce) and the pinned [TLC release](RUNNER.md#replay-with-tlc). The SQL comparison only needs `durable` for the pg driver and `db` for local Postgres. The workflow trace comparison also needs `langdb`. Define `G` and `TLA_JAR` as absolute paths. Use a separate empty scratch directory for each run. No credentials, network services or model calls are needed after acquiring the dependencies.

```bash
set -eu
P=docs/research/2026-12-17-reuse-options/probes
node "$P/claim-store.mjs" "$G"
node "$P/graph-race.mjs" "$G" > "$G/claim-workers.txt"
diff -u "$P/graph-race.txt" "$G/claim-workers.txt"
```

For the second server version repeat with the same dependency versions and replace only `@embedded-postgres/linux-x64@19.0.0-beta.20` with `@embedded-postgres/linux-x64@16.16.0-beta.19` in the isolated database install. Apply the same package symlink setup. Both servers reproduced the [two-worker transcript](graph-race.txt).

```bash
set -eu
scratch=$(mktemp -d)
cp "$P/ClaimTransfer.tla" "$scratch/"
cd "$scratch"
for case in guarded observed reverted reachable; do
  case "$case" in
    guarded)   check=TRUE; rules="CurrentWhenCommitted NoReversion"; expected=0 ;;
    observed)  check=FALSE; rules=CurrentWhenCommitted; expected=12 ;;
    reverted)  check=FALSE; rules=NoReversion; expected=12 ;;
    reachable) check=TRUE; rules=NoNewResult; expected=12 ;;
  esac
  printf 'SPECIFICATION Spec\nCONSTANT AtCommit = %s\nINVARIANT %s\nCHECK_DEADLOCK FALSE\n' "$check" "$rules" > "$case.cfg"
  code=0
  java -Xmx256m -XX:+UseParallelGC -cp "$TLA_JAR" tlc2.TLC -workers 1 -config "$case.cfg" ClaimTransfer.tla > "$case.log" 2>&1 || code=$?
  echo "$case: $code"
  grep -E 'distinct states found|Error:|No error has been found' "$case.log" | tail -3 || true
  test "$code" -eq "$expected" || { tail -20 "$case.log"; exit 1; }
  if [ "$expected" -eq 12 ]; then grep -Fq "Invariant $rules is violated" "$case.log"; fi
done
```
