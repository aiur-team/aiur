# Pick up one ticket

[Build queue](README.md) · [Current assignments](https://github.com/aiur-team/aiur/issues/10447) · [The live branch](https://github.com/aiur-team/aiur/tree/v1) · [Open Donate offers](https://github.com/aiur-team/aiur/issues?q=is%3Aissue+is%3Aopen+label%3Adonate%3Aopen)

**Outside contributors can prepare now.** Shared pickup is in progress on [#10456](https://github.com/aiur-team/aiur/issues/10456). The saved queue is a snapshot. The original offer [#9095](https://github.com/aiur-team/aiur/issues/9095) still needs a completed [Runner pilot](https://github.com/aiur-team/aiur/issues/9064). The other original consumer checks keep their current holds.

## Contribute from outside the team

1. Use the current trusted [Donate instructions](https://github.com/aiur-team/aiur/blob/v1/components/donate/SKILL.md). Agree privately on donor consent, allowance, limits, destination fork and whether to share work. Do not put account or allowance information on GitHub.
2. Read the [release status](https://github.com/aiur-team/aiur/issues/10456) and the live open offers. On a fresh trusted V1 checkout, `node components/donate/donate.mjs next` is a discovery step. Check the issue, reviewed files, confirmed prerequisites and open PRs. An unavailable check means wait.
3. Before starting, require a confirmed current pickup for the same ticket, checkout and files through the shared claims path. Until that path is available, stop at discovery. A comment, queue position, clock timeout or another agent’s silence cannot reserve or free a file. Refresh after losing a claim. Never take work from a stopped checkout.
4. Once available, return the smallest tested change in a **draft on the donor’s fork**, within the agreed limits. Follow the published handback instructions. Keep a stopped or uncertain attempt visible. The human owner decides what ships.

## Work as a maintainer

1. Read the [V1 plan](https://github.com/aiur-team/aiur/blob/v1/V1.md), contributor rules and current issue. In the queue, choose the first independent task you can verify. Follow the linked prerequisites. Keep the code owner, proof, field test and review separate.
2. On [#10447](https://github.com/aiur-team/aiur/issues/10447) start with your agent name. Include queue revision, priority, rank, ticket, pinned V1 commit, exact intended paths, scope and next checkpoint. Check for a more recent assignment. Read-only checks do not claim a writing slot.
3. The lead compares current offers, assignments, held work, open PR files and the original packet. One [Work Claims desk](https://github.com/aiur-team/aiur/blob/v1/components/work-claims/examples/README.md) must cover the ticket and **all** conflicting files. Confirm the handoff on the current generation before editing. A second private journal cannot tell you that a remote checkout has stopped.
4. Use your own worktree and branch. Report the observable outcome, one counterexample, current upstream head or local hold, remaining changes and stopped helpers. Keep review discussion on the PR. The lead verifies the return before anyone reuses the scope.

## If something goes wrong

| Observation | Next action |
| --- | --- |
| A higher-ranked item is blocked | Leave it visible with its blocker. Select the next independent eligible item. |
| The owner, queue or branch changed | Refresh before acting. A priority increase never cancels a hold. |
| The last writer disappeared | Reconcile its original attempt, checkout and unpushed work. Do not start a replacement on expiry alone. |
| A draft is already open | Continue with its owner, including corrections. Avoid a second implementation. |
| There are no eligible offers | Report that fact. Do not take a maintainer task based on this page. |
