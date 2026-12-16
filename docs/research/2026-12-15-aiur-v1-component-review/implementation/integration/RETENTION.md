# Retire old workspaces without losing work

**16 December 2026 · BO-26 [Workspace Manager](../components/BO-26.md).** Give the existing cleanup operation a way to find missed work. One host owns its managed checkouts and their recovery records. A daily invocation and a pressure notification use the same operation. No new component, daemon, tracker state or per-workspace agent call.

## What exists in V0

| Mechanism | Trigger and coverage | Limit |
| --- | --- | --- |
| [Terminal cleanup][terminal] | On observed closure, save work and move the checkout to trash. Startup also checks for terminal workspaces. A replacement lease protects a new run. | Startup is conservative about dirty trees. Missed closure events and failed moves can leave directories behind. |
| [Scheduled retention][runner] | Optional catch-up. The daemon checks every five minutes. Default disabled, dry run, daily interval, pressure trigger off. Under continuous pressure, retries are at most hourly. | [Closed checkout selection][closed] handles ordinary daemon-local numeric GitHub ticket directories. Do not assume it covers SSH checkouts, other trackers or arbitrary clones. |
| [Trash sweeper][sweeper] | Separate startup, debounced and hourly checks, including configured SSH hosts. Age and allocated bytes apply per repository and host. | [V0 size pressure][storage] can prune large recorded output directories and then the oldest entries before the advertised age. |
| [Saved edits][wip] | The work-in-progress save has separate size, age and skip rules. The default save budget is 2 GiB across saves, with 14-day retention. | A saved patch does not prove that ignored renders or all untracked files survived. |

[Reported incident #8585](https://github.com/aiur-team/aiur/issues/8585) describes 1,889 workspaces and two fleets halted at 97% disk use. [#7481](https://github.com/aiur-team/aiur/issues/7481) describes two hours of lost renders. [#3017](https://github.com/aiur-team/aiur/issues/3017) explains why a clean checkout can still contain unpushed work.

The source history separates [bounded trash](https://github.com/aiur-team/aiur/pull/8346), [scheduled maintenance](https://github.com/aiur-team/aiur/pull/8416) and [closed-ticket catch-up](https://github.com/aiur-team/aiur/pull/8598). These merges establish source behavior. They do not establish a particular deployment's version or effective settings.

### Existing operator path

Start with [the two retention commands](../../../../../website/docs-app/reference/cli-operations.md#retention) on a running V0 project. Review any configured hook first. Even the report can invoke the project's report hook.

```sh
aiur retention report
```

To evaluate scheduled catch-up, merge the following fragment with the existing project settings. It enables scheduled reporting, with log and warm-base cleanup excluded. It does not disable the separate terminal and trash paths.

```yaml
retention:
  enabled: true
  mode: dry_run
  interval_hours: 24
  low_disk_percent: 90
  log_days: 0
  prewarm_days: 0
```

The [V0 settings](../../../../../website/docs-app/reference/configuration-daemon.md#retention) use hours and percent **used**. Zero disables each corresponding trigger. The [workspace settings](../../../../../website/docs-app/reference/configuration-daemon.md#workspace) separately default to `workspace.retention_days: 7` and `workspace.retention_bytes: 107374182400` (100 GiB).

Review ignored outputs, open PRs and recoverability first. The [V0 execution path][apply] needs both enabled and mode `apply` to mutate on `aiur retention apply`. That mode also arms the schedule. It can sweep shared trash immediately. An apply hook runs after the sweep, too late to protect outputs. Restore dry run to stop future scheduled moves.

If there are no candidates, inspect the actual host, tracker availability, numeric directory name, 24-hour activity window, owner, process and open PR. A skipped pass can look empty. Copy recoverable output from [closed workspace trash](../../../../../website/docs-app/concepts/workspaces.md#closed-workspace-trash) before its budget expires.

### Why a preview matters

[Local teardown](../../../../../src/lib/aiur/workspace/remove.ex#L267-L285) enters the work-in-progress preservation path. [Catch-up](../../../../../src/lib/aiur/retention/closed_tickets.ex#L105-L124) enters [trash directly](../../../../../src/lib/aiur/workspace/trash.ex#L37-L60) under a lock.

The [candidate check](../../../../../src/priv/workspace_retention/storage.cts#L187-L206) checks identity, age and location. I found no equivalent save or unpushed-commit check on that path. Verify unpublished work before opting in. V1 must apply the same protections to every path, including the final purge.

[Disk monitoring](../../../../../src/lib/aiur/config/schema/monitoring.ex#L16-L27) is independent. It warns at 90% and can hold new dispatch at 97% used or below 10 GiB free. A warning does not enable retention.

### Report versus actual selection

Run `node retention-probe.mjs` in this directory. The [fixture](retention-probe.mjs) runs the existing [storage code][storage] with a fixed clock, an in-memory filesystem and a recording replacement for removal. It uses one 8 KiB entry and a seven-day age. No daemon, actual workspace or disk cleanup is involved.

| Entry age | Byte cap | Entries in report | Entries selected by sweep |
| --- | ---: | ---: | ---: |
| One day | 8192 | 0 | 0 |
| One day | 4096 | 0 | 1 |
| Seven days | 8192 | 1 | 1 |

The second row is the gap. The report counts age-expired trash while the sweep also enforces a cap. Apply returns the earlier report. A same-volume rename can change the workspace count without freeing blocks. This experiment makes no claim about measured space savings.

## Proposed V1 process

**Level 5 for deciding and performing a move.** A skill may suggest a budget, explain a hold or help rescue files. Only the owning host can prove eligibility. The overall component keeps its existing level because the setup and choice of workspace remain separate decisions.

1. **Discover.** Inspect an ended attempt at release. Resume a bounded batch of managed receipts at startup, on a maintenance tick or under disk pressure. Rotate the cursor per host and repository. Use native scheduling or an existing trigger. A direct caller can submit a single receipt with no scheduler.
2. **Plan.** Deduplicate the wake-ups. Read host-local facts and one batched tracker snapshot per repository if relevant. Return proposed moves, purges and holds with reasons, timestamps, allocated bytes, policy revision and earliest purge. Use the same candidate selection for report and apply, including projected size pressure.
3. **Protect.** Require a terminal attempt, confirmed process-tree exit, exclusive ownership, unchanged registration and a restorable result. For tracked work also require fresh terminal state, no open PR or pending review and no active hold. Missing evidence protects the affected candidate. Keep independent hosts moving.
4. **Recheck and stage.** Take the existing host lock and revalidate the precise generation, canonical path, registration, identity and current policy immediately before a move. A new lease, reopened issue or new artifact cancels that action. Use a recoverable same-volume destination and a receipt outside the checkout.
5. **Restore or purge.** During grace, offer recovery to a fresh unused path with the correct Git registration. Recheck current ownership, output recoverability, grace and authorization before final removal. Refuse unsupported moves and removals. On uncertain completion inspect the old and new locations before retrying.
6. **Verify.** Record distinct counts and reasons for retained, staged, restored, purged, failed and unknown. Confirm disappearance and resample free space on the same volume. Report net change separately from estimates. Concurrent writes and hard links can affect the number.

An interrupted rename leaves a durable intent. Source only means recheck before retry. Destination only with a matching identity means reconcile the receipt. Both or neither without proof means preserve the evidence for inspection. Never reuse a pathname as deletion authority.

### Protected data

- Always exclude borrowed directories, live or unknown workers, active leases, protected paths, mounted descendants, unresolved symlinks, locks and changed ownership. Never enter a persistent output target.
- Hold dirty or untracked work, unexported ignored files, incomplete saves, stashes and local commits without a durable reachable copy. A clean Git status alone is insufficient. Inspect every local ref in a disposable clone. Check detached commits separately in a linked worktree.
- The embedding app can name required outputs such as a game render. Verify the external artifact and digest before treating a disposable copy as redundant. Missing proof means keep it. A host can add a hold but cannot waive the ownership checks.
- Use native worktree operations for registered trees. A general filesystem rename may break Git metadata. If a backend cannot stage and recover that kind of checkout, leave it in place. There is no force fallback.

### Proposed settings

These are V1 design names only. The V0 daemon does not implement this nested block. Project owners can change limits using configuration. Host policy can narrow cleanup authority. Taste, ticket text and an Executor cannot widen it.

```yaml
workspace:
  retention:
    mode: report
    idle_hours: 24
    interval_hours: 24
    pressure_percent: 90
    trash_days: 7
    trash_bytes: 107374182400
```

| Field | Proposed default and interpretation |
| --- | --- |
| mode | `report` for a managed fleet. `off` prevents automatic moves and purges. `apply` requires explicit host and project authorization. A standalone invocation installs no timer. |
| idle_hours | 24 complete hours since the later of termination and last activity. Positive integer. Unknown time or a future timestamp means hold. |
| interval_hours | 24. Zero disables the periodic backstop. Startup and terminal checks remain subject to mode. |
| pressure_percent | 90% used on the affected volume. Zero disables that trigger. Otherwise 1–100. Coalesce overlapping wakes and retry continuous pressure at most hourly. |
| trash_days | Seven days after staging. Positive whole days. A fixed 24-hour recovery floor also applies under the byte cap. |
| trash_bytes | 100 GiB of allocated blocks per host and repository. Positive integer. After grace, prefer the oldest fully recoverable entries until under budget. A protected entry can keep usage above target. |

Reject malformed or conflicting values before mutation. Resolve the project policy using [Configuration](../components/BO-21.md) or an equivalent supplied value. Record the source and revision. For a rollback set mode to report or off and recheck it before each change. A report-only invocation never schedules later deletion.

For example, 105 GiB in trash against a 100 GiB target with one eligible 8 GiB entry and 97 GiB still in grace selects only that entry. If the 8 GiB entry is newly protected, show the shortfall. Do not borrow another repo's budget. Limit new admissions on the affected volume if necessary and surface one actionable report.

## Build order and disproof

| Existing ticket | Smallest check |
| --- | --- |
| [#9158 · V1-26-C](https://github.com/aiur-team/aiur/issues/9158) | First, feed the same observations into report and apply. Refuse a reused path, unexported render and detached unpushed commit. On identical evidence the two modes select the same actions. Only apply can write. |
| [#9159 · V1-26-D](https://github.com/aiur-team/aiur/issues/9159) | Lose the acknowledgement after staging. Recover once on restart. Restore to an unused path. Demonstrate that moving data does not count as freed capacity. |
| [#9129 · V1-18-C](https://github.com/aiur-team/aiur/issues/9129) | Race scheduled and pressure wake-ups for one host. One reservation per due pass. A second host stays independent. |
| [#9137 · V1-21-A](https://github.com/aiur-team/aiur/issues/9137) | Explain the effective scope. A change to report mode takes effect before the next mutation. |
| [#9165 · V1-28-B](https://github.com/aiur-team/aiur/issues/9165) | Report fresh disk usage per volume. A stale sample cannot authorize cleanup or confirm reclaimed bytes. |

Build the first two locally with fake clocks, files and a tracker fixture. Other owners test their existing interfaces independently. Start the first fleet in report mode. Compare a bounded pass with terminal-only cleanup under a missed closure, a disconnected host, a reopened ticket and 1,889 synthetic records.

Reject the design on any protected selection, duplicate mutation, false recovery claim, per-directory GitHub polling or work on the interactive dispatch path. Measure oldest eligible backlog, allocated bytes retained by reason, net free space, tracker calls, pass time, operator rescues and time to verified delivery. No timing gain is assumed.

**Alternatives.** [Symphony](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/SPEC.md#L831-L849) suggests terminal and startup triggers. Add scheduled discovery only for missed events. [Gas City](https://github.com/gastownhall/gascity/blob/7b8fe12c52201372714904511380f9d423a01ca2/cmd/gc/bead_worktree_reaper.go#L46-L95) checks live borrowers and recoverability.

[Git worktree prune](https://git-scm.com/docs/git-worktree) clears stale administrative records. It cannot retire a live directory by age. A custom cleanup daemon would duplicate the owning host and timer. A host-native disposable workspace can replace this operation if it proves equivalent restoration and isolation.

[terminal]: ../../../../../src/lib/aiur/orchestrator/workspace_cleanup.ex#L161-L207
[runner]: ../../../../../src/lib/aiur/retention/runner.ex#L8-L105
[closed]: ../../../../../src/lib/aiur/retention/closed_tickets.ex#L12-L124
[sweeper]: ../../../../../src/lib/aiur/workspace/trash/sweeper.ex#L9-L45
[storage]: ../../../../../src/priv/workspace_retention/storage.cts#L387-L425
[wip]: ../../../../../src/lib/aiur/config/schema/workspace.ex#L44-L62
[apply]: ../../../../../src/lib/aiur/retention.ex#L19-L36
