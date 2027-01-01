# Review and repair after interruption

[Plan](../../plans/2027-01-01-v1-work/README.md) · [Order and roles](../../plans/2027-01-01-v1-work/order.md) · [Live queue](../../product-review/queue/README.md)

**Research specification · January 1, 2027**

## One correction to the current writer

Preserve the review source and version. The publisher can confirm publication. An authorized finding owner confirms the current finding. Tickets establishes the current wait and writer. Triggers coordinates an observation or sweep. Workflow and Runner own the step and destination. Listeners discover events. Message Delivery checks the matching endpoint receipt. Runner must verify the terminal state of every earlier attempt before replacement is considered.

- #10775 follows readiness after restart. A ready record cannot supply a permitted reader. #10380 must identify that reader for a returned draft. A directly written review is a candidate. Keep an unconfirmed one visible without dispatching a repair.
- #10708 lets a third finding wait behind an unread second one. #10751 distinguishes the same finding at head H1 and later at H2. Each wait needs a separate receipt. Confirming the third finding alone cannot acknowledge the second.
- #10437 joins the event to an independent sweep. #10461 tests a missing receipt after interruption. #10413 asks what saved fact permits replacement when a previous notice may have arrived. Reconcile against the original destination. Changing writers cannot settle delivery.

Lose the reply after the endpoint accepts a notice. Restart from saved state. Require one effective delivery, an exact receipt, an unresolved status while evidence is absent and a distinct record for a new wait. Distinguish the host transaction and recipient observation from a fixture reply.

[Confirmation rule](https://github.com/aiur-team/aiur/issues/10437#issuecomment-8291300584) · [Independent reading](https://github.com/aiur-team/aiur/issues/10437#issuecomment-8291125140)

## Issue index

The following questions belong to the existing order. Each reference opens the evidence, dependencies and individual checks. These decisions require the designated owner.

### Issue 10413

[#10413 · Repair notice](../../plans/2027-01-01-v1-work/tickets/10413.md) · [Study](../../research/2027-01-01-v1-work/10413.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/10413.md#worked-examples-and-acceptance)

**Host owner** · Identify a separate read of the message and ticket.

### Issue 10708

[#10708 · Third repair finding](../../plans/2027-01-01-v1-work/tickets/10708.md) · [Study](../../research/2027-01-01-v1-work/10708.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/10708.md#worked-examples-and-acceptance)

**Lead** · Retain the third-finding result for #10437.

### Issue 10751

[#10751 · Reused finding on a new wait](../../plans/2027-01-01-v1-work/tickets/10751.md) · [Study](../../research/2027-01-01-v1-work/10751.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/10751.md#worked-examples-and-acceptance)

**Lead** · Carry the new-wait receipt check into #10437.

### Issue 10775

[#10775 · Review after restart](../../plans/2027-01-01-v1-work/tickets/10775.md) · [Study](../../research/2027-01-01-v1-work/10775.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/10775.md#worked-examples-and-acceptance)

**Lead** · Bring the ready event to #10380. Identify a live reader.

### Issue 10461

[#10461 · Repair delivery](../../plans/2027-01-01-v1-work/tickets/10461.md) · [Study](../../research/2027-01-01-v1-work/10461.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/10461.md#worked-examples-and-acceptance)

**Host owner** · Identify a receipt independent of the simulated endpoint.

### Issue 10437

[#10437 · Repair transfer](../../plans/2027-01-01-v1-work/tickets/10437.md) · [Study](../../research/2027-01-01-v1-work/10437.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/10437.md#worked-examples-and-acceptance)

**Review lead** · Trace a third finding and new wait through #10380.

### Issue 10380

[#10380 · Review events](../../plans/2027-01-01-v1-work/tickets/10380.md) · [Study](../../research/2027-01-01-v1-work/10380.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/10380.md#worked-examples-and-acceptance)

**Review lead** · Identify a confirmed live finding and authorized correction.
