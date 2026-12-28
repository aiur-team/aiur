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

Replay the simulated destinations and the tracker handoff from the repository root
with `node scripts/test-components.mts --selected components/group-tickets/src/branch.test.ts components/group-tickets/features.test.mts`.
