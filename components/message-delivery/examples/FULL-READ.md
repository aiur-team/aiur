# Count a full read after a ping or a hold

A ping says that a message waits. A hold says nothing. Neither carries the text. If the worker later fetches the message itself, [`deliver`](../receipts.ts) can count that read, but only with a witness for the exact turn.

**No provider route has such a witness today.** Without one, pass no `pulled` observation. The message then stays `held`, as before.

## What proves a read

| What the host has | What it proves | Pass `pulled`? |
| --- | --- | --- |
| A ping was sent or acknowledged | The worker was told | No |
| [Conversations](../../conversations/history.ts) returned a page | This reader may see it, and the host disclosed it | No |
| Codex App Server asked for a tool call and got a reply | That turn asked. The reply can still be cut or lost | No |
| Codex thread history | Nothing here. In the [offline exercise](../../group-runner/examples/NATIVE.md#read-the-three-results) the full history showed none of the two tool calls | No |
| A cursor moved, `message.show` ran, or another turn read it | Nothing about this turn | No |
| An authenticated observer saw the whole text in the input of this turn | The turn received it | Yes |

The last row needs an observer between the tool reply and the model, such as a model gateway that the host owns. Nobody has built or tested one here.

## What the witness reports

```ts
import type { Direction, Observation } from '@aiur/message-delivery/receipts'

/** `input` is the message text as it stood in the input of this turn, and `original` is the direction that was pinged or held. */
function witnessed(original: Direction, turn: { id: string, session: string, attempt: string, account: string },
  input: string, atMs: number, digest: (text: string) => string): Observation {
  const { session, account, attempt: targetAttempt } = turn
  return { kind: 'pulled', key: { ...original, session, account, targetAttempt }, turn: turn.id, atMs, received: digest(input) }
}
```

- **Who** · Take the account, session and attempt from the observed turn, never from the message. A replacement worker then has another key, and its read does not count.
- **What** · Compute `received` over the text that arrived. Use the same digest as the origin used for that message version. Never copy it from the message or the request. A preview, a part or a redacted excerpt has another digest.
- **When** · `atMs` is the time when the text was in the turn's input, on the clock of the delivery record. The time of the lookup would hide a late read or excuse an early one.
- **Route** · `key.route` stays the route of the original ping or hold. The read has no route of its own.
- **Access** · The origin checks access when it discloses the text. Losing access later hides the receipt but does not undo the read. `deliver` can also record a read while it answers `locked`.
- **Grant** · Set `readUntilMs` only from a grant for the exact original direction that is requested, also after a replacement. A grant for the new worker, session or message version is not enough. `deliver` cannot check this, because it still shows a saved direction when `origin` has changed.
- **Origin** · If `origin` does not match the requested direction, leave `readUntilMs` out. The answer is then `locked`. Never change the request or the saved key to make them match. `readReceipt` answers `locked` for a mismatch by itself.

Pass the observation to `deliver` with `operation: 'reconcile'`. It never sends.

## What changes

| Case | Result |
| --- | --- |
| Ping or hold at 5, full read at 6 | `consumed` by that turn, once |
| The same turn or a later one reads it again | The first saved turn stays |
| Two turns report the same first moment | `conflict`, with no turn |
| Read before the ping or hold, or after the present time | `held` |
| Read after the deadline | `consumed`, and `missed` stays true |
| A hold that was saved without a time | `held`. Do not fill in a time later |
| Read of a message whose body was sent | No change. The evidence of that delivery decides |
| A damaged record, for example an unsent preview with traces of a hold or a read | `unavailable`. It is not repaired, counted or sent |
| Read before the first decision | It neither counts nor stops the first send |

`accepted` stays a separate, explicit statement by the same turn. If it arrives before the proof of the read, it is not kept. Keep it yourself and pass it again together with the `pulled` observation or later. Never guess it from the read, and never wake the worker to get it again. Text in a turn does not show that anyone understood or started it. After a full read, no later setting, worker or retry sends the message.

## Limits

- The code compares what the host reports. It cannot see that a witness copied the digest, used the wrong clock or watched only a tool call. The [tests](../receipts.test.ts) show each of these mistakes breaking the promise.
- The store must keep `issued` and the other fields of a saved record intact. If `issued` is lost from a wake, nothing is sent again. If it is lost from a message that was queued without a wake, the record can look like a preview that was never sent, and the message can be sent twice.
- If an earlier read is reported after a later one was saved, the saved turn stays. Report all reads that you know together.
- An older version of this package reads the new record as `unavailable`. It does not send again.
- The [reference model](../../../docs/formal/BO-50.mts) leaves manual reads out. It says nothing about this rule.
- The turn, the witness, the clock and the policy are simulated in the tests and in the [installed case](../../../scripts/packages/cases/turn-receipt.handoff.test.mjs). No live agent or provider was used.
