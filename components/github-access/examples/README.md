# A worker disappears during a GitHub call

One host slot and one request budget have different recovery rules.

| Observation | Host Capacity | GitHub Access |
| --- | --- | --- |
| The caller stops replying | Keep the grant | Keep both request charges |
| Confirmed reboot | Retire only the old grant | Reopen the same ledger |
| Another worker takes over | Give it a fresh grant | Consult each resource’s allowance |
| The old reply arrives | Ignore an old release | Settle once against the original request or reject an expired reply |

GitHub Access charges each operation. There is no background lease to renew. Keep the original request ID through a lost response. A new ID represents a new request.

## Repeat the local check

Use the [Node 24 tools](../../../TESTING.md#check-a-package) in a trusted checkout.

```bash
node scripts/packages/check.mts github-access host-capacity
```

[API-07](../../../scripts/packages/cases/github-restart.handoff.test.mjs) stops a real Node worker after admission. Two fresh clients then compete for the next probe on the same SQLite file. Expect one admission. Reopening a blank ledger would let the second client send early.

The host sample, boot IDs, clock and GitHub responses are fixtures. This check makes no GitHub requests and exercises no native process manager.
