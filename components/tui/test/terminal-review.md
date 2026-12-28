# Return to the graph

A reply disappears after the operator chooses a layout for `repo-a/42`. Keep the ticket marked while the Request pane closes. Look up the original choice once the connection returns.

## Try it offline

1. Open the [saved order](../SKILL.md#try-a-saved-order). Find the single row for `repo-a/42` in `r7`. In less, press `m` then `a` to mark it. Leave the pager open.
2. In a separate terminal, from the trusted V1 root, run the exercise below. It uses the real Request service with an in-memory project. The account, signed-in connection and sleeping worker are simulated.
3. Close just the exercise pane. In less, press `g`, then `'` and `a`. Check the row still says `waits for repo-a/7`. If a mark is unavailable, reopen that same authorized revision and match the exact key again.

```bash
node scripts/test-components.mts --for tui
```

## What to check

| Moment | Expected result |
| --- | --- |
| Before sending | Save the account, project, Request `layout`, revision `1`, choice `compact` and key `k3` with the caller. |
| Lost reply | `request.respond` records one Command. The pane disconnects before receiving its receipt. |
| Reconnect | Reauthorize. Call `request.read` on the same revision with `{ choice: 'compact', key: 'k3' }`. Accept the original Command receipt only on `submission === 'matched'`. |
| Changed key or account | An ordinary visible answer cannot prove this submission. Leave an unknown outcome unresolved. A different account cannot recover or repeat the answer. |
| Return | One worker stays asleep. The saved graph still shows the blocker. A receipt alone cannot resume the step. |

The [exercise](terminal-review.test.mts) runs without a provider or tmux. It uses a local pager in noninteractive mode where available. Check the keyboard mark manually. [Request](../../request/request-service/open.ts) owns the answer and receipt. No terminal process needs its own copy of either.
