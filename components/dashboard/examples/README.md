# Refresh the public V1 pull request chart

The [Build panel](../pulls.ts) shows merges and open pull requests for `aiur-team/aiur` on `v1`. It counts drafts and work outside the 285-ticket plan. The chart reads a frozen [Analytics result](../../group-delivery/src/pulls.ts). Opening it makes no GitHub request.

## Collect once

From a trusted V1 checkout, use Node 24.2+, Bash, an authorized GitHub CLI and jq. Set the exclusive UTC cutoff **before the first request**. Only the `gh` command reads GitHub. Keep all pages outside the checkout.

```bash
set -euo pipefail
umask 077
work=$(mktemp -d)
example=components/dashboard/examples/activity.mts
query=$(node "$example" --query)
cutoff=$(date -u +%Y-%m-%dT%H:%M:00Z)
gh api graphql --paginate -f query="$query" | jq -s . > "$work/pages.json"
node "$example" "$cutoff" < "$work/pages.json" > "$work/activity.json"
printf 'Review %s/activity.json through %s (exclusive)\n' "$work" "$cutoff"
```

The query requests public PR numbers, branch, dates, state and lifecycle events. It includes every state. Use the same cutoff when replaying the saved pages offline. The pages cannot establish when they were fetched.

## Check before publication

Run `node --test components/dashboard/examples/activity.test.mts`. Independently reconcile all 72 hours with the saved events. Start with PRs open immediately before the window. For each hour include the start and exclude the end. Add creations and reopens, subtract unmerged closures and merges. Verify each hourly merge count and ending balance. The last balance is the open count at the cutoff.

Use `mergedAt` once. GitHub records a merge followed by a close. Both events and `closedAt` may lag the merge by one second. Later events still need to agree with the fetched state, even though the chart excludes them.

A failed command leaves the previous snapshot in place. Check for an incomplete page, more than 30 relevant events on one PR, inconsistent dates or a changed base. Recollect a complete history before replacing the snapshot. The branch filter cannot reveal PRs already retargeted away from `v1`. Check for those separately if branch membership changed.

Publish only the reviewed `activity.json` aggregate with its UTC cutoff and branch. Keep raw pages private.
