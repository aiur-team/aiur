# BO-26 · Can Git handle one local workspace?

**Use Git directly for a trusted local task at a known commit.** A shell recipe can create a detached checkout and confirm its revision. No independent workspace service is needed for that operation.

The [current PR checkout](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/workspace/checkout.ex#L53-L64) can fall back to a branch at the copied HEAD if a fetch fails. The [fallback test](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/workspace/checkout_test.exs#L82-L87) checks the branch name. A caller requesting a specific commit needs a stronger guarantee. Compare `git -C "$path" rev-parse HEAD` with the requested full SHA after `git worktree add --detach "$path" "$sha"`. Stop before setup on a mismatch.

## Reproduce offline

```sh
node docs/research/2026-12-15-aiur-v1-component-review/studies/shell/worktree.mts
```

The [fixture](worktree.mts) uses a temporary local repository with two commits, no remote and two linked worktrees. Node drives the assertions. Git performs the operations. A disposable shell writes one tracked edit and one untracked log, then kills itself before returning. The harness removes its temporary directory after inspection.

Three consecutive runs on Linux with Git 2.56.1 and Node 24.22.3 on December 16, 2026 produced the same results.

| Probe | Observed outcome |
| --- | --- |
| Request the earlier commit in two paths containing spaces | Both resolved to the requested SHA. Only the interrupted checkout held the edit. |
| Request an absent commit | Git refused. No third linked worktree or directory remained. |
| Retry the occupied path and request normal removal | Both calls failed. The original checkout remained registered. |
| Remove the clean sibling | The interrupted checkout retained its SHA, edit and log. |

In disposable copies, substituting the latest HEAD for the requested SHA failed the revision check. Forcing dirty removal failed the refusal check. The original passed again.

## Where a wrapper earns its cost

Git protects modified files during ordinary removal. A clean directory can still belong to another caller. For unattended work, record ownership before setup and reconcile the path, revision and attempt on retry. Leave borrowed or ambiguous paths untouched. Use a small TypeScript adapter if callers need this policy, consistent with the [language rule](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/CONTRIBUTING.md#L36-L44). Retain the existing [log preservation cases](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/workspace/materialize_test.exs#L116-L141).

This [BO-26 probe](../round-1-run.md#bo-26) covers interruption after checkout. It leaves mid-checkout failure, concurrent writers and remote isolation open. Worktrees share repository metadata. No speed comparison or Rust implementation was attempted. Before adding a manager, interrupt setup before its receipt is saved and present a clean borrowed path at the same SHA. A recovery tool must preserve that path and identify the missing ownership proof.
