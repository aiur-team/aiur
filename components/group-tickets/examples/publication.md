# One branch at pickup

Use the [supervised setup](https://github.com/aiur-team/aiur/issues/10103) after
Work Claims grants a writer the exact work scope. Read-only assignments skip
publication. The branch and comment convey progress. Neither grants ownership.

In the [#10115 handoff](https://github.com/aiur-team/aiur/issues/10115#issuecomment-8152320744)
a maintainer created the branch at the approved public commit and posted one link.
This was a supervised handoff, before this helper was written.

> Work branch · [aiur/10115-branch-notice](https://github.com/aiur-team/aiur/tree/aiur/10115-branch-notice) from [v1 at 98f43872](https://github.com/aiur-team/aiur/commit/98f43872a4b34270d4403c279cd9506b7c6aa9b6).

## Host handoff

Only the `@aiur/group-tickets/branch` entry needs the optional
`@aiur/work-claims` peer. Import `planBranch` for the public preview and
`publishBranch` for pickup or recovery. Both take a reviewed `BranchTask`.
Use GitHub's immutable repository and issue IDs alongside the owner/repo and
issue number. Keep the issue incarnation, work key and lease generation distinct.
Use the approved target and full commit ID, a short public slug and the project's
notice setting. Keep agent, account, machine, journal and prompt data private.

1. **Inspect.** `publishBranch(task, {})` returns a supervised plan for a writer.
   For GitHub, supply `{ observe }` to read the current assignment, ref and
   relevant comments. Independently verify the project, target, commit, original
   issue, claim, writer permission and policy each time. A supervisor must control
   all writes when the destination cannot fence them.
2. **Create.** When asked to create, the supervisor rechecks the grant and
   creates only the absent ref at that approved public commit. No placeholder
   commit, force, reset, takeover or default-branch update. Only use this route
   where this operation starts no CI and consumes no PR place.
3. **Announce.** Reconcile the ref first. When enabled, post just the proposed
   message on the original issue. Keep operation identity private. Verify the
   tracker, author authority, returned comment ID and exact body on readback.
4. **Recover.** Reuse the original task and each original operation. Bind the
   journal to the exact inputs before submission. A matching head or comment
   alone proves no origin. Supply an op only with independent provenance.
   Report `unknown` until the outcome is settled. Stop on a moved ref, conflicting
   evidence or an unresolved reply. Never retry a possibly successful post.
   Supervised `complete` describes the observations only.

Supply `transact` only for a destination that can atomically enforce Work Claims,
the current authorized task and the exact effect with its durable receipt.
The helper rechecks creation before posting and reads back both effects.
GitHub's separate checks and writes use the supervised route.

## Tested checkpoint before handoff

Commit a coherent scoped change locally after the relevant checks pass. Keep the
commit and evidence through handoff even when a push must wait. Report its ID,
the checks run, missing coverage and the hold reason. Leave empty, unrelated,
superseded, queued, running or already green work alone. Batch verified fixes.

For new work or a repair, follow the [managed push checks](../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/LANDING.md#before-a-managed-push).
Use `assessPublication` from `@aiur/group-tickets/publication` when reserving
or using a PR place. Recheck the actual base, expected head, evidence and
authority through the write. A successful pickup grants no push or PR permission.

### Save or resume one milestone

Use [`checkpoint(milestone, host)`](checkpoint.mts) from a trusted Node 24
supervisor. Start with a reviewed index in the assigned checkout. The example
reads Git locally. Only the host can commit or push.

1. Pin the original `BranchTask`, canonical checkout, parent, staged tree and
   exact changed paths. Include both names for a rename. Bind one private
   operation ID to this request, including the policy, recipe, environment,
   external inputs, expected upstream commit and PR number (`null` for no PR).
   Supply authenticated results for `checkpointDigest(milestone)` from Tests.
   Reuse those results on handoff. The digest carries no authority.
2. Under one writer lock, independently verify the repository identity,
   assignment, scope, live Work Claims grant and separate effect approvals.
   Commit exactly that tree with the checked parent. Disable user hooks,
   compare the old ref through the update and leave the index and edits alone.
3. Recheck the target, tests, complete review and queue evidence, CI budget
   and grant **after** saving. Without a PR this example requires a reserved
   publication place. For an open PR, submit a complete batch only on its
   current failing head once all jobs are idle, including optional ones.
   Fast-forward just the assigned upstream from the expected commit.
   Never open, approve or merge a PR here.
4. Keep a private durable journal outside the checkout. Persist intent before
   each write. The host's `record`, `commit` and `push` must finish synchronously
   under the lock and return `undefined`. The helper reads back each exact
   journal entry before continuing. The host guarantees durability. Stop on
   a missing or partial journal. On `held`, keep any reported commit and resolve
   the reason. Replay the identical request. After a lost reply the host must
   prove the original operation and the observed destination. Uncertainty
   blocks another submission. `published` records the confirmed advance.

The supervisor must fence all writers and enforce each precondition through
the effect. If it cannot, withhold approval. A local lock cannot fence GitHub.
Run `node --test components/group-tickets/examples/checkpoint.test.mts` to try
real commits and pushes to a disposable bare repository. The fixture simulates
permissions, claim and provider receipts, review state, CI and exclusive control.

Replay the simulated destinations and the tracker handoff from the repository root
with `node scripts/test-components.mts --selected components/group-tickets/src/branch.test.ts components/group-tickets/features.test.mts`.
