# Admit one independent reviewer

Use `@aiur/group-tickets/reconcile` for the [two-round review](../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/REVIEW-CYCLE.md) of a trusted internal PR. Keep the writer’s claim and saved wait. Only Workflow can resume that writer.

1. Set the same stable `repoId` on the ticket journal and the writer’s current `requestReview` grant. Have the code host confirm the open, non-draft PR at its current base and head before reporting `readyForReview`. Withhold the grant for an unknown origin, outside work, disabled review or incomplete reads.
2. Save the request with `reconcileTicket`. After a lost reply, retry the same wake against the original journal. Pass the returned `notification` to Workflow. A preview, a repair notice and an older notice without a repository ID cannot admit a reviewer. Leave old receipts unchanged.
3. At the destination, authenticate the independent reviewer. Read the ticket, writer grant, Workflow round and reviewer grant together under the reservation lock. Use the host’s clock for `ticket.atMs`. Pass `null` for any missing grant or unavailable handoff.

```ts
import { reviewerKey } from '@aiur/group-tickets/reconcile'

const key = reviewerKey(ticket, writerGrant, reviewGrant, currentHandoff, requested)
```

`requested` is the original Workflow handoff. `currentHandoff` comes from the Workflow owner on each attempt. The authority issues `reviewGrant` with the authenticated `actor`, `role: 'review'`, `readOnly: true`, `expiresAtMs` and the exact approved `handoff`. Use canonical actor IDs. Never derive this grant from the request.

| Head | Receiving decision |
| --- | --- |
| H1, ready | The named reviewer gets the Workflow run key. The writer is stopped or parked on the recorded wait. |
| H2, only F1 fixed | F2 still needs an answer. A changed contribution alone cannot settle it. A held Workflow round supplies no handoff, even if the ticket preview requests review. |
| H3, both addressed | Workflow verifies all answers, prior reviewer stop and complete pages. Save a new notice for H3 and check that round afresh. A delayed H1 request fails. |

On `null`, offer nothing. Otherwise use the key as the Workflow run ID and reserve once at the destination. Workflow must keep the reviewer, key and definition stable for the round. Recheck the same facts, holds, capacity and limits at actual admission, including on retry. The check reads only. It neither launches an agent nor grants publication or merge rights.

## Admit the writer after a pause or a finding

The [installed caller](../../../scripts/packages/cases/resume.test.mjs) shows why an earlier `mayStartStep` result cannot authorize admission. A pause can commit between a Workflow offer and the call to Runner.

1. Reserve the intent with Runner. Keep the original key and attempt for retries.
2. Take the ticket authority's writer lock. In the example, both the operator and the admitting caller use `BEGIN IMMEDIATE` on separate connections to the same authority file. Read the current ticket and grant under that lock. Sample the trusted clock there. Check the actor, ticket generation, claim, holds and prerequisites for the exact step. A first start needs the start right. A repair also needs the saved wait, current PR and finding, and the matching notice to this writer.
3. Pass the fresh decision to Runner as `holdsClear`. Keep the lock through `reserveAttempt`. Runner writes to **its own database**. Asking a second connection to write to the locked authority file would contend with the caller itself.

A pause committed first prevents admission. A later pause cannot undo a committed admission. Read the original receipt after an interrupted call. Only a new admission can authorize a start, and a receipt alone cannot tell you whether a worker ran.

The example uses real local SQLite locks and simulated grants, time and host capacity. It includes a deliberately early unlock that admits work after a pause. The host must keep all relevant authorities current through admission and check them again at the actual effect. Separate databases provide no joint rollback. This exercise does not establish distributed coordination, process launch or provider recovery.
