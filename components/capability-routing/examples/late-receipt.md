# Reconcile a delayed send

A worker sends a blocker to a reviewer. Its connection drops. On another login the worker can reach the same reviewer through Khala. **Has the first send already reached the queue?**

## Replay the loss

Use this simulated [Message Delivery](../../message-delivery/) transcript offline. Cover the last two columns and apply [Choose a route](../SKILL.md#apply-chooseroute) to each row. Count actual submissions to the native route and Khala separately. Reading a receipt costs time but sends no message.

Keep the full original key for both lookups. Here `A/S1/M7` abbreviates project `demo`, login `A`, sender `builder`, native session `S1`, recipient `reviewer`, attempt `R1`, channel `review`, message `M7` and content digest `D7`. A trusted caller retains read access to that receipt.

| Elapsed | Login | New evidence | Decision or result | Native / Khala |
| --- | --- | --- | --- | --- |
| 0 ms | A | Both endpoints support text. Submit M7 once on S1. | native | 1 / 0 |
| 40 ms | A | No reply by the deadline. Submission outcome unknown. | checkReceipt | 1 / 0 |
| 50 ms | B | Khala is available. B's local history has no M7. | checkReceipt | 1 / 0 |
| 60 ms | B | Original lookup A/S1/M7 returns unknown after 10 ms. | checkReceipt | 1 / 0 |
| 90 ms | B | Next lookup A/S1/M7 returns accepted after 30 ms. | checkReceipt | 1 / 0 |

`checkReceipt` is the routing decision. The last lookup ends it. In this example the provider's `accepted` means Message Delivery can report `queued`. A consuming turn or reply still needs separate evidence. A receipt for B, another recipient or a replacement session cannot settle A's send. If the original receipt is unreadable, retain unknown and surface the missing read access.

## Change one fact

Start each case afresh. [Recheck the destination](../references/session-probes.md) before a new submission.

| What changed | Expected action | Native / Khala |
| --- | --- | --- |
| Native reports `unsupported` before submission. | Choose Khala as `authorizedBridge` only when scope, membership, content and return path all match. | 0 / 1 |
| Khala membership expired and no route remains. | Report `unavailable`. | 0 / 0 |
| The authority `refused` M7 before submission. | Stop. A different login cannot override the refusal. | 0 / 0 |
| Khala becomes available after timeout or acceptance. | Keep the original receipt. | 1 / 0 |

An approved Runner handle with equivalent controls could replace Khala in the first row. Use a single route.

## Compare the two paths

With the same synthetic clock, a direct caller that retained the key and a caller using the guide both spend 40 ms on receipt reads (10 + 30) and reach acceptance at 90 ms. A direct caller that stops at the timeout spends nothing on reads but leaves M7 unresolved. The guide adds no service or broker. These times illustrate the cost of lookup. They exclude human reading time and do not measure a provider.
