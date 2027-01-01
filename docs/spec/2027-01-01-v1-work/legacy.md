# Earlier release CI

[Plan](../../plans/2027-01-01-v1-work/README.md) · [Order and roles](../../plans/2027-01-01-v1-work/order.md) · [Live queue](../../product-review/queue/README.md)

**Research specification · January 1, 2027**

## Isolate earlier CI observations

Keep #9820 and #10107 with the earlier release owner. Record the failing job revision, event sequence, assertion and the first durable fact the check failed to observe. The second call on #9820 failed before readback. On #10107 elapsed time exceeded the limit before the journal assertion ran. The cause of each delay remains open. Reconcile the intended target or durable write before proposing a change to any time limit. Neither issue can validate V1 CI or trigger an experiment. The current V1 verification plan is [separate](quality.md).

## Issue index

The following questions belong to the existing order. Each reference opens the evidence, dependencies and individual checks. These decisions require the designated owner.

### Issue 9820

[#9820 · V0 Listener CI](../../plans/2027-01-01-v1-work/tickets/9820.md) · [Study](../../research/2027-01-01-v1-work/9820.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/9820.md#worked-examples-and-acceptance)

**Main owner** · Preserve the seed. Distinguish the failed call from readback.

### Issue 10107

[#10107 · V0 lifecycle CI](../../plans/2027-01-01-v1-work/tickets/10107.md) · [Study](../../research/2027-01-01-v1-work/10107.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/10107.md#worked-examples-and-acceptance)

**Main owner** · Separate elapsed time from the unreached journal assertion.
