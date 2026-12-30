# Resolve routine waits

A creator permits an Executor to answer routine layout questions. Keep visual sign-off, a spending stop and a manual hold visible. A new login sees the same decisions.

| Owner | Responsibility |
| --- | --- |
| Host | Authenticate the person and the Executor. Resolve current grants, protections, reminder times and route health under the Request writer's lock. |
| [Request](../request-service/waits.ts) | Show that person's blocking decisions. Recheck each revision and record an authorized choice through [respond](../request-service/respond.ts). |
| [Attention Inbox](../../attention-inbox/src/inbox.ts) | Combine scoped references with other work. Read a question only through its owner. |
| [Message Delivery](../../message-delivery/receipts.ts) | Keep the original recipient and one receipt for each scheduled reminder. |
| Workflow | Decide which step, if any, a saved Command releases. |

## Check one person’s waits

```ts
import { applyStanding, listWaits, type WaitAuthority } from '@aiur/request-service/waits'

declare const host: WaitAuthority
const page = listWaits(host)
const results = typeof page === 'object' && page.complete
  ? page.items.filter(wait => wait.decision === 'covered').map(wait => applyStanding(host, wait))
  : []
```

Pass the page directly to the Inbox requests reader for this project. A route can be unreachable or unknown. Keep the question visible. The default is to stay blocked. Optional feedback remains in the [general Request list](../request-service/open.ts).

## Supply the facts

- Bind the host to one authorized user and project. Check read or response permission on every transaction. Keep any signing delegation separate from read access.
- Resolve each policy against the exact opening receipt. Use a current explicit instruction for one choice, executor, step, revision, evidence and set of options. An expired instruction, broad preference, missing history or silence cannot grant consent.
- Retry a lost reply with the same reference. A matching authorized retry recovers the Command. A human answer that already won stays in place. Re-read after a conflict.
- Treat `reminderDue` as a hint. At dispatch, recheck the schedule, recipient, access and open revision under the same lock. A route becoming available does not prove delivery. Never send an answered reminder from a cached page.
- If a review no longer matches its saved choices or answer, show it as incomplete. Reconcile the original record before reminding anyone.
- A retry receipt or notification for a missing answer blocks a new choice and any reminder. Request checks the retained records once per list. If the host loses every trace, it must mark the gap.

## Run the example

```sh
node --test components/request/request-service/waits.test.ts
node components/verify/tools/check.mts 9117
node scripts/packages/check.mts request-service attention-inbox message-delivery
```

The [installed example](../../../scripts/packages/cases/standing-decisions.handoff.test.mjs) uses the three packages above with a simulated host, clock, storage and endpoint.

- Lose one of two routine replies. A new authorized session recovers the saved answer without a second notification.
- Answer, revoke access or lose the route between planning and dispatch. Each blocks the ping.
- Restore the route and retry from another session. One ping is recorded.

The host keeps the final read and dispatch in one synchronous transaction. Live delivery and cross-process locking remain untested.
