# A missing worker can still start

**Offline model check · 19 December 2026.** For [Agent Runner recovery](../../2026-12-15-aiur-v1-component-review/implementation/tickets/V1-01-C.md), an empty read cannot authorize a fresh launch while the original submission might still arrive. Preserve the original attempt and return uncertainty unless the provider can deduplicate the same intent at the point of acceptance or conclusively exclude the original.

[The TLA+ model](RunnerRecovery.tla) starts after one submission under a fixed reservation, payload and provider. Two independent readers may each reconnect once. Each lookup can be exact or unavailable. A request may arrive late, start work without a receipt or disappear. Every sent copy can be delivered or lost once. A reader can learn that work started. All submitted copies share one key. Time, cancellation, provider failover, key expiry, result recovery and conflicting payloads are outside this model.

| Recovery rule | TLC observation |
| --- | --- |
| Only look up the original | All 15 reachable states checked. At most one start. A reader cannot confirm a nonexistent start. |
| Resubmit with atomic provider deduplication | Same invariants in all 38 reachable states. This assumes the provider enforces the key across the whole interval. |
| Blind retry on unavailable lookup | Counterexample. The original starts, lookup fails, another submission starts. |
| Retry only on exact absence | Counterexample. The original is in flight, lookup finds nothing, retry starts, then the original starts. |
| Insist that observing alone always starts work | Counterexample. Lose the original request and exhaust both readers. Nothing started. |

The successful checks exhausted these finite state spaces with a single worker and no depth cutoff. No fairness or eventual progress is claimed. The last check challenges a terminal-state assertion, not a general liveness theorem. The keyed case assumes atomic acceptance by construction. It tells us **what to test at the real provider**.

[Checker comparison](TYPESCRIPT.md#separate-the-checker-from-the-translation) reproduces these five outcomes on a second engine and distinguishes them from checking TypeScript source.

## Replay with TLC

Use OpenJDK 21 and the [official 1.8.0 release](https://github.com/tlaplus/tlaplus/releases/tag/v1.8.0) `tla2tools.jar`. Set `TLA_JAR` to the local path. The three deliberate failures must be invariant violations, never setup errors.

```bash
set -eu
tmp=$(mktemp -d)
cp "$TLA_JAR" docs/research/2026-12-17-reuse-options/probes/RunnerRecovery.tla "$tmp/"
cd "$tmp"
echo 'b6cd3c359d6b9f5ee8af6699fb8e0e87606cbbff644954fbe79fd8f4b68da6f7  tla2tools.jar' | sha256sum -c -
for m in observe keyed blind missing stalled; do
  mode=$m
  extra=''
  if [ "$m" = stalled ]; then mode=observe; extra='INVARIANT AlwaysStarted'; fi
  printf 'CONSTANT Mode = "%s"\nINIT Init\nNEXT Next\nINVARIANT AtMostOne HonestLookup\n%s\n' "$mode" "$extra" > "$m.cfg"
  code=0
  java -Xmx384m -XX:+UseParallelGC -cp tla2tools.jar tlc2.TLC -workers 1 -config "$m.cfg" RunnerRecovery.tla > "$m.log" 2>&1 || code=$?
  case "$m" in
    observe|keyed) test "$code" = 0; grep '0 states left on queue' "$m.log" ;;
    blind|missing) test "$code" = 12; grep 'Invariant AtMostOne is violated' "$m.log" ;;
    stalled) test "$code" = 12; grep 'Invariant AlwaysStarted is violated' "$m.log" ;;
  esac
done
```

In the [provider exercise](../../2026-12-15-aiur-v1-component-review/implementation/launch/PROVIDER.md#smallest-discriminating-exercise), hold the first send at a controllable barrier. Let a clean reader observe absence before releasing it. Assert a single effect at the provider and look up the original attempt from a second client. A successful lookup alone says nothing about the final answer or verified artifact. Run the same scenario without the guarantee and require an explicit uncertain result. This study used no provider and made no launches.
