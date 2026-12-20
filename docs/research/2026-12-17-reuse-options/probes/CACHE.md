# Can a late cache fill survive an edit?

**Offline TLC check, 20 December 2026.** [GitHub Access #9066](../../2026-12-15-aiur-v1-component-review/implementation/components/BO-02.md#v1-02-b) needs two protections. Remember an unresolved edit across restart. When a reply arrives, check the generation it started under before making its contents reusable. Losing either protection let the earlier reply repopulate the cache.

[CacheFill.tla](CacheFill.tla) begins with a saved result and a second read of the same generation in flight. Admitting an edit clears the reusable entry. Its acknowledgement is lost. The broker restarts, confirms the edit, advances the generation again and requests one new fill. A delayed response from another worker can arrive at any point. The model checks the reusable entry against an independent history of the edit. During uncertainty it must be empty. After settlement only the new generation may be reused.

## Results

| Run | Expected result | Generated / distinct / queued | Shortest observed trace after initialization |
| --- | --- | --- | --- |
| Guarded | `Current` holds throughout | 15 / 10 / 0 | All reachable states exhausted |
| Forget unresolved edit on restart | `Current` fails | 8 / 7 / 2 | Admit → Restart → Reply(old) |
| Accept any generation after settlement | `Current` fails | 10 / 8 / 1 | Admit → Restart → Reconcile → Reply(old) |
| Forbid renewal in the guarded model | `NoRenewal` fails | 13 / 10 / 1 | Admit → Restart → Reconcile → Reply(old) → Reply(new) |

The last run deliberately forbids finishing both reads with a fresh entry. Its counterexample rules out a cache that simply rejects everything. TLC used breadth-first search with one worker. Failure counts stop at the first violation. The guarded search includes either reply order after settlement.

## Replay

Use OpenJDK 21 and set `TLA_JAR` to the absolute path of the [TLC 1.8.0 distribution](https://github.com/tlaplus/tlaplus/releases/tag/v1.8.0) file `tla2tools.jar`. Run from a scratch directory containing only a copy of `CacheFill.tla`. Inspect the log files for the traces.

```bash
set -eu
echo "b6cd3c359d6b9f5ee8af6699fb8e0e87606cbbff644954fbe79fd8f4b68da6f7  $TLA_JAR" | sha256sum -c -
for test in guarded forget unchecked reach; do
  mode=$test
  extra=''
  if [ "$test" = reach ]; then mode=guarded; extra='INVARIANT NoRenewal'; fi
  printf 'CONSTANT Mode = "%s"\nINIT Init\nNEXT Next\nINVARIANT Current\n%s\n' "$mode" "$extra" > "$test.cfg"
  code=0
  java -Djava.io.tmpdir="$PWD" -Xmx384m -XX:+UseParallelGC -cp "$TLA_JAR" tlc2.TLC -workers 1 -config "$test.cfg" CacheFill.tla > "$test.log" 2>&1 || code=$?
  printf '%s (exit %s)\n' "$test" "$code"
  grep 'states generated' "$test.log"
  case "$test" in
    guarded) test "$code" = 0; grep -F 'No error has been found.' "$test.log" ;;
    forget|unchecked) test "$code" = 12; grep -F 'Invariant Current is violated' "$test.log" ;;
    reach) test "$code" = 12; grep -F 'Invariant NoRenewal is violated' "$test.log" ;;
  esac
done
```

## Limits and package check

One resource, one fixed visibility scope, one edit and one restart. Invalidation and reply installation are atomic model steps. Reconciliation is assumed authoritative. This checks a safety property and one reachable success. It establishes no eventual recovery, storage durability, permission enforcement, TTL behavior or traffic reduction.

On the real broker use a recording fake GitHub transport. Pause an old fill across an edit with a lost reply. Restart and release the old reply before and after reconciliation in separate runs. Include a late 304. Require no revived entry, no reuse after permission revocation and a successful fresh read under a current grant. Apply the [age and call-count checks](../../2026-12-15-aiur-v1-component-review/implementation/integration/FRESHNESS.md#acceptance-before-any-claim) separately.
