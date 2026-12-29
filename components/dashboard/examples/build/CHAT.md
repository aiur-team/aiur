# Did the worker read my reply?

**Sent** confirms publication. Check the [ticket transcript](TICKET.md) for delivery to that worker.

| Operator sees | Evidence |
| --- | --- |
| Delivery unconfirmed | The composer saved a pending version. Publication may have succeeded or the ticket may have closed before the host received it. |
| Sent · transcript still unknown | The host found the message ID. The endpoint has not reported a queue receipt. |
| Operator · queued | The endpoint queued the message. |
| Operator · delivered | The endpoint confirmed delivery to the selected worker and attempt. The worker may still be waiting to read it. |
| Operator · consumed | A turn on that attempt read this message. This leaves any [Request](TICKET.md#answer-a-review) open. |

Message Delivery checks the session, direction and event time. On a `delivered` result the host includes `endpoint` with the message ID, worker, attempt and `observedMs`. Use the time the host checked that result for this reply reading. The original delivery may have happened earlier. A stale observation or a different recipient cannot advance the label.

## Find your place in a conversation

On a wide ticket, the map on the right shows the current page. Short marks on the right are operator replies. Longer marks on the left follow the agent’s side of the conversation. Activity appears in the middle. The shaded band shows what you can see. Hover over a mark for its position on this page.

When the page scrolls, click or drag the map, or Tab to **Conversation map**. Use the up and down arrows for small steps, Page Up and Page Down for larger steps, and Home and End for the page boundaries. **Earlier** and **Newer** change pages. The map never requests more history. **New messages** takes you back to the latest reply.

On a narrow screen the transcript and composer use the full width. You can still scroll the transcript and use the same paging buttons.

## Recover a pending reply

Reopen the ticket with the same access and worker. Reopening sends nothing. Review your words, then choose **Check & retry** when you are ready to send. It checks the original draft ID and version first.

- **Published.** The composer clears only the accepted version and never resends it.
- **Definitely refused.** That click can send the saved words once as a new version.
- **Unknown.** A missing remote receipt, lost answer or denied lookup keeps the original version pending. Editing the text cannot authorize a second send.

If you edited the draft before clicking, the click can send your newer version once the earlier outcome is known. Edits made during the check stay in the composer.

The [offline operator](README.md#offline-operator-demo) publishes by adding the reply to its private transcript synchronously. That record supplies every receipt. Nothing can still be in transit, so this session can confirm a refusal when an authorized lookup finds the exact pending version only in its drafts. Ending access clears both the transcript and the drafts.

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

[The check](verify-chat.mjs) drives the installed ticket panel and composer at 320, 390 and 1440 pixels. The Node host calls Message Delivery for dispatch and reconciliation, then projects authorized Conversations entries into Ticket Details. It checks for one dispatch across a lost reply, a visible gap for restricted history and a rejected send when access ends mid-flight. An earlier event and a receipt from another session leave the reply queued until the matching delivery arrives.

The desktop check starts with six visible messages, then adds enough replies to fill two pages. It checks the map with the mouse and keyboard, resizes the dialog while reading, and checks that access loss removes the map and its hint.

The [operator check](verify-operator.mjs) closes the ticket immediately before and after publication and reopens it in the same session. The [demo](operator-ticket.ts) assumes queueing. The separate chat check simulates storage, grants, publication and endpoint reports, including missing, denied and lost lookups after an interruption. No live worker, Khala, registry or provider is required.
