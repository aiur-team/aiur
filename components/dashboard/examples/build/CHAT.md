# Did the worker read my reply?

**Sent** confirms publication. Check the [ticket transcript](TICKET.md) for delivery to that worker.

| Operator sees | Evidence |
| --- | --- |
| Delivery unconfirmed | The reply to the send went missing. Reopen the ticket and choose **Check & retry** to look up the original draft version. |
| Sent · transcript still unknown | The host found the message ID. The endpoint has not reported a queue receipt. |
| Operator · queued | The endpoint queued the message. |
| Operator · delivered | The endpoint confirmed delivery to the selected worker and attempt. The worker may still be waiting to read it. |
| Operator · consumed | A turn on that attempt read this message. This leaves any [Request](TICKET.md#answer-a-review) open. |

Message Delivery checks the session, direction and event time. On a `delivered` result the host includes `endpoint` with the message ID, worker, attempt and `observedMs`. Use the time the host checked that result for this reply reading. The original delivery may have happened earlier. A stale observation or a different recipient cannot advance the label.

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

[The check](verify-chat.mjs) drives the installed ticket panel and composer at 390 and 1440 pixels. The Node host calls Message Delivery for dispatch and reconciliation, then projects authorized Conversations entries into Ticket Details. It checks for one dispatch across a lost reply, a visible gap for restricted history and a rejected send when access ends mid-flight. An earlier event and a receipt from another session leave the reply queued until the matching delivery arrives.

The [operator demo](operator-ticket.ts) assumes queueing. Here the host simulates publication, storage, grants and endpoint reports separately. No live worker, Khala, registry or provider is required.
