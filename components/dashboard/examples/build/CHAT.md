# Did the worker read my reply?

**Sent** confirms publication. Check the [ticket transcript](TICKET.md) for delivery to that worker.

| Operator sees | Evidence |
| --- | --- |
| Delivery unconfirmed | The reply to the send went missing. Reopen the ticket and choose **Check & retry** to look up the original draft version. |
| Sent · transcript still unknown | The host found the message ID. The endpoint has not reported a queue receipt. |
| Operator · queued | The endpoint queued that message. A turn from another attempt cannot confirm a read. |
| Operator · consumed | The selected session and attempt reported the consuming turn. This leaves any [Request](TICKET.md#answer-a-review) open. |

## Run the installed check

Use Node 24 with the [local browser tools](README.md#offline-browser-check). Set `tools` to their absolute directory and `AIUR_TYPESCRIPT` to the reviewed TypeScript compiler. From a trusted V1 checkout, create a disposable consumer.

```bash
work="$(mktemp -d)"
consumer="$work/consumer"
mkdir "$consumer" "$work/out"
node scripts/packages/pack.mts "$work/out" dashboard ticket-details conversation-widget message-delivery conversations
printf '%s\n' '{"private":true,"type":"module"}' > "$consumer/package.json"
(cd "$consumer" && npm install --offline --ignore-scripts --no-audit --no-fund "$work/out"/aiur-*.tgz)
(cd "$consumer" && node --input-type=module - "$consumer" "$tools") < components/dashboard/examples/build/verify-chat.mjs
```

[The check](verify-chat.mjs) drives the installed ticket panel and composer at 390 and 1440 pixels. The Node host calls Message Delivery for dispatch and reconciliation, then projects authorized Conversations entries into Ticket Details. It checks for one dispatch across a lost reply, a visible gap for restricted history, and a rejected send when access ends mid-flight.

The [operator demo](operator-ticket.ts) assumes queueing. Here the host simulates publication, storage, grants and endpoint reports separately. No live worker, Khala, registry or provider is required.
