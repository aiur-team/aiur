# Can an unchanged claim still lose permission to publish?

**Offline TLC check, 20 December 2026.** Yes. The [earlier lease sketch](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/multi-gateway/notes/github-claims/lease-theory.md#L138-L157) proposed testing expiry and partitions. [ClaimTransfer](CLAIMS.md#model) checks replacement by a new generation. This separate [LeaseExpiry model](LeaseExpiry.tla) holds the owner and generation fixed.

A delayed request matches generation 4. Its caller still sees time 9. The authority can advance to 10, the exact expiry, before delivery. A partition can also leave the destination reachable but unable to validate the grant. For this protected write the destination needs an authoritative check at the effect and authority time strictly before expiry. A caller losing its own connection is a different event.

## Results

| Case | Expected observation | Generated / distinct / queued | Shortest observed trace after initialization |
| --- | --- | --- | --- |
| Guarded | `Authorized` holds | 30 / 19 / 0 | All reachable states exhausted |
| Use caller time | `Authorized` fails | 6 / 6 / 3 | Expire → Deliver writes at 10 under generation 4 |
| Trust a cached grant during partition | `Authorized` fails | 9 / 8 / 4 | Disconnect → Deliver writes at 9 without a current check |
| Forbid valid recovery | `NoRecovery` fails | 16 / 13 / 5 | Disconnect → Reconnect → Deliver writes at 9 after validation returns |

The final row deliberately challenges reachability. A blanket ban on writes would miss it. The original request arrives once, after reconnection. The model records the actual authority time and link at each accepted effect. A later partition or expiry preserves an earlier legitimate receipt. One-worker breadth-first TLC stops at the first violation in each failing run.

## Replay

Use OpenJDK 21. Set `TLA_JAR` to the absolute path of `tla2tools.jar` from the [official 1.8.0 release](https://github.com/tlaplus/tlaplus/releases/tag/v1.8.0). Run in a scratch directory containing a copy of `LeaseExpiry.tla`. The logs contain the individual transitions.

```bash
set -eu
echo "b6cd3c359d6b9f5ee8af6699fb8e0e87606cbbff644954fbe79fd8f4b68da6f7  $TLA_JAR" | sha256sum -c -
for test in guarded caller cached reach; do
  mode=$test
  extra=''
  if [ "$test" = reach ]; then mode=guarded; extra='INVARIANT NoRecovery'; fi
  printf 'CONSTANT Mode = "%s"\nINIT Init\nNEXT Next\nINVARIANT Authorized\n%s\n' "$mode" "$extra" > "$test.cfg"
  code=0
  java -Djava.io.tmpdir="$PWD" -Xmx384m -XX:+UseParallelGC -cp "$TLA_JAR" tlc2.TLC -workers 1 -config "$test.cfg" LeaseExpiry.tla > "$test.log" 2>&1 || code=$?
  printf '%s (exit %s)\n' "$test" "$code"
  grep 'states generated' "$test.log"
  case "$test" in
    guarded) test "$code" = 0; grep -F 'No error has been found.' "$test.log" ;;
    caller|cached) test "$code" = 12; grep -F 'Invariant Authorized is violated' "$test.log" ;;
    reach) test "$code" = 12; grep -F 'Invariant NoRecovery is violated' "$test.log" ;;
  esac
done
```

## Limits and package check

One granted operation, one possible expiry, one possible interruption and reconnection. The model assumes an atomic grant check, effect and receipt. It omits renewals, transfers, duplicate sends, lost replies and clock implementation. The partition counterexample violates the requirement for a current check while the grant is still live. It makes no claim of simultaneous ownership or duplicate publication.

For [Work Claims](../../2026-12-15-aiur-v1-component-review/implementation/components/BO-03.md#v1-03-c), block the real writer just before its conditional update at 9. Advance authority time to 10 without replacing the holder. Require no change and no receipt. Verify that waiting for the lock did not freeze the time used for admission. In a separate run restore access at 9, commit once and read the receipt after expiry.

If a remote target cannot enforce the condition, use a single authorized publisher that serializes transfers and effects and can reconcile an uncertain result, or report unattended publication unsupported. A prior lease read or waiting out the deadline cannot protect a separate GitHub call. A lost reply after possible dispatch stays uncertain until the original operation is resolved by key. Expiry alone grants no retry. See [coordinated effects](../../2026-12-15-aiur-v1-component-review/implementation/integration/COORDINATION.md).
