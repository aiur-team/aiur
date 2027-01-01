# Earlier release CI

[Plan](../../plans/2027-01-01-v1-work/README.md) · [Order and roles](../../plans/2027-01-01-v1-work/order.md) · [Live queue](../../product-review/queue/README.md)

**Research specification · January 1, 2027**

## Isolate earlier CI observations

Keep #9820 and #10107 with the earlier release owner. Record the failing job revision, event sequence, assertion and the first durable fact the check failed to observe. The second call on #9820 failed before readback. On #10107 elapsed time exceeded the limit before the journal assertion ran. The cause of each delay remains open. Reconcile the intended target or durable write before proposing a change to any time limit. Neither issue can validate V1 CI or trigger an experiment. The current V1 verification plan is [separate](quality.md).
