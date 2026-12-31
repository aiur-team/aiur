# Explain why a ticket moved back

Use [`commitQueue`](../src/commit.ts) with a complete reviewed order and current access to the queue and its private receipts. Suppose P owns A and B while Q owns X and Y. Moving from `X A Y B` to `X B Y A` leaves Q's slots alone. Within P, A moves from **0 to 1** and B from **1 to 0**. These zero-based ranks differ from the full queue indices that [`restoreRank`](../src/restore.ts) uses.

## Review and save

```ts
import { commitQueue } from '@aiur/group-queue/commit'

const result = commitQueue({
  queue: 'main', expected: 'r4', key: 'urgent', actor: 'maintainer',
  preview: false, change: 'order', order: ['X', 'B', 'Y', 'A'],
  holds: [], weights: { P: 2, Q: 1 }, weeklyBps: {},
  priority: {
    project: 'P', reason: 'Urgent release repair',
    prior: {
      A: { generation: 'a1', decision: 'pA' },
      B: { generation: 'b1', decision: 'pB' },
    },
  },
}, writer)
```

Supply the exact prior generation and decision for every key changing project rank. Review a reason safe for every affected recipient. Keep private details and other ticket names out of it. The client never chooses recipients. Include current group membership when reordering grouped work. For a named group keep the full [`previewGroupMove`](../src/queue.ts) proposal, including `groups`, with `preview: false`, the actor and the same kind of priority review. A priority edit cannot add or remove work.

The writer needs one transaction covering the queue, grant, receipt and protected priority owner.

1. Bind `actor` to the authenticated editor. Check access to the full queue and its historical decisions through `allowed`, including at replay. A partial viewer cannot edit.
2. Implement `priorities(project, work)` with one current row per requested work key. Each row names `project`, `work`, `generation`, `decision` and the prior `setter`. Return `undefined` on an incomplete or ambiguous read. Changing the setter requires a new decision.
3. In `save`, preserve the complete private receipt including `priorityDigest` with the new document. For each `receipt.priority.changes` row, advance that generation's setter and decision to `receipt.actor` and `receipt.revision` in the same transaction. Keep the previous decision and setter in the receipt. Roll back everything on failure. Store order only in the queue.

After `unavailable`, retry the original request with the same key. After a lost r5 reply and a later r6 edit, an authorized retry still returns r5. A different reason under the same key conflicts. Review a conflict again at the current revision with a new key. A denial exposes no receipt. A malformed or out-of-project edit is invalid.

Queue checks the saved request digest, revision, decision and notices together. Missing or mismatched `priorityDigest` makes a priority retry `unavailable`. Recover the original record from trusted history. Never recreate the check from partial data or today's queue. A consistent rewrite or rollback of the store can pass this check. The host must verify continuity before allowing edits or delivery.

## Raise a confirmed repair once

The [Tickets check](../../group-tickets/examples/ACCEPTANCE.md#finish-a-repair) can find the same failure from several reports. Pass its exact `key` to [`raiseRepair`](../src/raise.ts). A work key, a message or an editor's private receipt cannot identify a repair.

```ts
import { raiseRepair } from '@aiur/group-queue/raise'

if (repair.state === 'open' && repair.confirmed) {
  const outcome = raiseRepair({ project, queue, actor, key: repair.key }, writer)
}
```

Suppose D moves from project rank 3 to 2. Its editor loses the reply. A second eligible login gets `applied` for that occurrence even if an operator has moved D back. D stays where the operator put it. A new failure after verified recovery has a different key.

| Writer input | Source under the same lock |
| --- | --- |
| `allowed`, `grant` | Bind the editor to full queue access and a current permission generation for this project's repair, including replay. Change the generation on every grant change. |
| `effect` | Look up only the protected pair of project and repair key, even after moving queues. Return `null` only for known absence. A missing store is `undefined`. |
| `review` | Read the original occurrence and current ticket generation. Run Tickets' `repair` again. Bind that answer to its original project and work, the current queue revision, a positive slot limit and a shareable reason. Withhold uncertain or conflicting facts. |
| `atOpen`, `explicit` | Supply the explicit order decision at opening and the latest one on this work. Use a stable initial value, then a never-reused name for each instruction. A neighbour passing D changes its private priority row only. |
| `policy` | Use `hold` for a pause and `ordered` for a standing instruction, including an earlier one. Only `allow` permits a move. |
| `saveRaise` | Save a unique effect and any supplied queue change together. Pass the change tuple to the normal writer above, including its priority updates and notices. Roll back on any failure. |

A held item in the span means `held`. Check again when released. A named group in the span requires a new review. A newer instruction records `superseded`. Rank zero records `applied` without moving anything. Neither outcome grants a second increase. After `unavailable`, retry the same occurrence. After a conflict or stale result, refresh the facts. A denial reveals no history.

The [installed case](../../../scripts/packages/cases/repair-raise.handoff.test.mjs) uses a local SQLite transaction, synthetic permissions and saved check results. Run `node scripts/packages/check.mts group-queue group-tickets`. The [bounded model](../../../docs/formal/BO-29.mts) checks competing decisions separately. A distributed host must still serialize this operation and preserve the protected history across restarts.

Check access before reading the repair history, including on a retry. Commit an operator’s order and its decision marker in the same transaction. A failed write must roll both back. If only the reply is lost, the next reader sees the new instruction before attempting the first automatic move.

In this example D is a synthetic queue slot. The [integrated check](https://github.com/aiur-team/aiur/issues/10236) must bind the occurrence to a newly filed repair or current attached work and its generation under the same lock. Keep the original closed ticket intact.

## Hand off one notice

On success, only A has an entry in `result.priority.demotions`. Use just that entry's work, generation, project, ranks, actor and reason to explain the change to A's prior setter. Never send the internal receipt, the order or another entry. Queue saves this notice without sending it.

For [Message Delivery](../../message-delivery/receipts.ts), retain the entry's `messageId` and `recipient` with a fixed source, original authorized channel and route, and the digest of the exact rendered text. Under Delivery's lock recheck that generation, recipient access, route and send permission. Withhold on a change or unknown evidence. A historical receipt cannot authorize a send to a reopened ticket or a new setter. Reconcile a lost reply at the original direction.

Omitting `priority` preserves the existing digest and records no setter history. In a queue tracking setters, reserve that path for automatic reorders or invalidate the affected setter records in the same transaction as a manual reorder. Withhold further priority changes for those keys until the owner can supply fresh evidence. Never infer a setter from queue position.

The [SQLite test](../src/priority.test.ts) exercises mixed manual edits and restart with simulated grants in one process.

## Try an interrupted delivery

Run `node scripts/packages/check.mts group-queue message-delivery` with the [local toolchain](../../../TESTING.md). The [installed caller](../../../scripts/packages/cases/priority-notice.handoff.test.mjs) pins the route for A during the edit. A second edit makes somebody else the current setter. The first notice still goes to A’s original setter or stays withheld.

| Interruption | Safe next step |
| --- | --- |
| No reply to the queue edit | Replay the original request. Check access and the approved direction again under the guard. |
| Issuance saved, endpoint response missing | Reconcile at the same address. The host may have stopped before or after submitting. Keep the outcome unknown without evidence. |
| Endpoint confirms delivery | Show delivered. Count a read only on evidence from the exact recipient turn. |
| Grant, generation or route changes | Withhold the notice and its status. Never redirect a historical notice to a replacement. |

The notice host requires both read and send permission even for a status check. Check both deadlines under the lock before passing evidence to Delivery. A delivery record can otherwise change even when the caller cannot read it. Compare the ticket’s current project and generation with the saved notice. Use the original setter even if a later edit changed who sets priority now.

The example serializes a local SQLite writer and a simulated endpoint. A real host must keep authority current through submission. This shows at most one attempt. It cannot guarantee arrival, human attention or progress on the request. Field checks remain open in [#10235](https://github.com/aiur-team/aiur/issues/10235).
