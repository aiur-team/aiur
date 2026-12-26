# Check without sending

Use this page to collect the evidence that [Choose a route](../SKILL.md) needs about one session. Read listings and saved receipts only. Never send a test message, wake a peer, start a worker, change a listener mode or ask for new permission to find out what works.

## Read the listing

1. **Account and session.** Read the signed-in account from the client's own status view and the session ID from the current session. Record the client version. A model name, host name or channel name identifies none of these.
2. **Operations.** Open the tool list that this session shows now. For each operation you need, record its name, major version, accepted inputs and permission. A connected server or a familiar tool name is not enough.
3. **Destination.** Read the exact recipient, its channel, its state and its listener mode (Steer, Sync, Async or Mute). If the listing does not show one of these, record it as unverified.
4. **Delivery.** Record separately whether a message can reach a running turn and whether it can start an idle one. A queue, or a tool that can wait, proves neither.
5. **Return channel.** Check the reverse direction from the recipient's side, or name a separate way to read the result. A reply address alone is not a route back.
6. **Time.** Record when the listing was observed and when it expires.

If the client has no read-only view for a fact, the answer is **unverified**. Do not test it by sending. [Who can message whom](../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/CLOUD.md#who-can-message-whom) lists the first route to look for between providers. It is a starting point, not evidence about your session.

## When a listing expires

Stop using a listing as soon as any of these is true. Read a new one before deciding.

- The current time has reached its expiry, or no expiry or freshness policy is known.
- The account, session, client version, grant or destination changed. A reconnect counts, even under the same account.
- A newer listing exists for the same session. It replaces the whole older one, including operations it no longer shows.
- The listener mode or channel membership changed. Recheck both immediately before acting.

An expired listing does not undo a send. If an earlier message was accepted or its outcome is unknown, query the receipt for its original ID on its original route.

## Two recorded responses

Both are **synthetic**. The field names are examples, not a provider's format. They show one session before and after a client upgrade.

Listing A:

```json
{
  "account": "P", "session": "S1", "client": "3.1",
  "observedAt": "10:00", "expiresAt": "10:05",
  "operations": {
    "send": { "major": 1, "inputs": ["text", "image"], "reaches": ["runningTurn"] },
    "read": { "major": 1 }
  },
  "targets": {
    "R1": { "channel": "A", "state": "running", "mode": "async", "canReply": true },
    "R2": { "channel": "A", "state": "idle", "mode": "sync", "canReply": false },
    "R3": { "channel": "B", "state": "idle", "mode": "mute", "canReply": true }
  }
}
```

Listing B, after the upgrade:

```json
{
  "account": "P", "session": "S1", "client": "4.0",
  "observedAt": "10:03", "expiresAt": "10:08",
  "operations": {
    "send": { "major": 2, "inputs": ["text"], "reaches": ["runningTurn", "idleTurn"] },
    "read": { "major": 1 }
  },
  "targets": {
    "R1": { "channel": "A", "state": "running", "mode": "async", "canReply": true },
    "R2": { "channel": "A", "state": "idle", "mode": "sync", "canReply": false },
    "R3": { "channel": "B", "state": "idle", "mode": "mute", "canReply": true }
  }
}
```

Every answer below comes from the listings alone. None needs a message.

| Listing | Time | Need | Target | Answer |
| --- | --- | --- | --- | --- |
| A | 10:02 | send v1 text | R1 | available |
| A | 10:02 | send v1 image | R1 | available |
| A | 10:02 | send v1 text, wake | R2 | missing wake |
| A | 10:02 | send v1 text, reply | R1 | available |
| A | 10:02 | send v1 text, wake, reply | R2 | missing wake, reply |
| A | 10:04 | send v1 text | R1 | replaced by B |
| B | 10:04 | send v1 text | R1 | missing send v1 |
| B | 10:04 | read v1 | R1 | available |
| B | 10:04 | send v2 image | R1 | missing image |
| B | 10:04 | send v2 text, wake | R2 | available |
| B | 10:04 | send v2 text, wake | R3 | muted |
| B | 10:08 | read v1 | R1 | expired |

The client in A works only within a turn, so it cannot wake R2. In B the client can wake a peer. R2 is on Sync, so a message from an agent must name R2 to wake it. R3 is muted and stays quiet. Seeing R1 in another channel does not change that. The upgrade removed send v1 and left read v1 usable, so keep the read and report the send as unavailable.

"Available" describes support. The caller still checks its grant and the destination before acting.

## Cases that look like support

| What you see | What to report |
| --- | --- |
| S1 could send and accept images. The same account is now S2 with text only and no send. The task needs a screenshot. | Discard S1's listing. Report missing `send` and image input. Ask for a description if that is enough. Never say you inspected the image. |
| One session has a GPU. Another may write to the repository. | Neither fits a task that needs both. Do not add the two listings together. |
| A local Claude session can message a Claude Code cloud session. | One direction only. The cloud session cannot reply through the same tool. Name an approved way to read the result, or say before sending that no reply will come. |
| A Codex queue command returned success. | The text was queued. That does not show that the thread woke, read it or acted on it, and gives no control of an unrelated cloud task. |
| A tool can wait for an event. | The session may be blocked while it waits. Report background work and wake as unverified unless each is listed. |
| Live prompts work, but nothing can wake the session later. | Offer the recovery route the host already has, or say that someone must resume it by hand. Never promise an automatic restart. |
| Release notes, or one direct reply, suggest that a bridge is no longer needed. | Treat it as one lead. Keep the bridge until access, delivery, replies and recovery are each shown for this account. |

## Report

Return the account, session, target, observation time and expiry. List what is available, what is missing and what is unverified for each direction. Include any earlier operation ID that still needs its receipt checked. Then use the [decision table](../SKILL.md#apply-chooseroute). This page chooses no route and grants no permission.
