# Agent workspaces

Aiur gives each issue an isolated checkout at `<workspace.root>/<repo>/<issue-id>/`.

## Closed workspace trash

When a ticket closes, Aiur runs the usual workspace removal hook and moves the
checkout to `~/.aiur/trash/<repo>/<issue>-<timestamp>-<id>/workspace` on the host
that held it.

If the home trash is on another filesystem, Aiur uses
`.aiur-trash` beside the checkout so it can still move it atomically. Copy
artifacts you want to rescue out of that directory.

This cleanup requires Node.js 18 or newer on the daemon and any SSH worker.
If the move fails, Aiur keeps the original checkout and logs the failure.
CLI test runs use separate trash under the test state directory and on SSH workers.

Terminal cleanup requires an open-PR check for code-host workspaces, including Linear. If unavailable, Aiur keeps the workspace. The memory tracker has no external PR state.

Before moving a checkout with large untracked or ignored output, Aiur comments
on the ticket with the trash entry, paths, sizes, and scheduled purge date.
If Aiur cannot post the warning, it keeps the checkout in place.

The trash expires after seven days by default and is also capped at 100 GiB
per repository per host. If it exceeds the size cap, a sweep prunes the largest
untracked directories first and then the oldest remaining checkouts. That
can purge files before the scheduled date.

Both limits apply at startup, after a move, and hourly while Aiur runs.
Sizes use allocated disk blocks and
count hard-linked files once across the trash, as `du` does.

During local provisioning, Aiur moves an unrecognized leftover directory with
no Git metadata into the same trash and builds a fresh workspace. If the move
fails, Aiur keeps the directory in place and reports its path in an Executor
attention. Fix the path and requeue the ticket to resume work.

## Find missed workspaces

On a running V0 project, check the configured [retention hook](/reference/configuration-daemon#retention) first.
Even a report can run that project executable. Then inspect candidates with

```sh
aiur retention report
```

On Linux, this catch-up pass checks numeric GitHub ticket directories on the daemon host.
It skips a checkout with an open ticket or PR, an active process or lock, or changes within 24 hours.
Missing GitHub state can also yield an empty result. Check the owning host before assuming the fleet is clear.

Scheduled catch-up is off by default. To get a daily report and another at 90% disk **used**,
merge these settings into the project's existing `.aiur/config`. The zeroes exclude session logs and warm bases.

```yaml
retention:
  enabled: true
  mode: dry_run
  interval_hours: 24
  low_disk_percent: 90
  log_days: 0
  prewarm_days: 0
```

The first pass is due at the first five-minute check after startup. The log shows aggregate bytes.
Run the report manually for details. Sustained pressure on the fullest watched volume can trigger another pass after an hour.
Set `retention.enabled` to `false` to stop scheduled passes. Terminal cleanup and the trash sweeper run separately.

::: warning Before enabling automatic moves
The report counts expired trash. The size cap can also remove younger entries missing from that count.
A local sweep can move Executor media to trash. A timed-out save on ticket closure can contain only a manifest.
Check unpushed commits and copy untracked or ignored outputs to durable storage first.
Moving files to trash on the same disk frees no space by itself.

`aiur retention apply` requires both `enabled: true` and `mode: apply`. Those settings also arm the schedule.
A pass can sweep trash immediately, before the apply hook runs. Switch back to `dry_run` for future reports.
:::

Review [trash limits](/reference/configuration-daemon#workspace) separately.
The [V1 retention proposal](/components/workspace-manager#workspace-retention) uses different settings.

## Persistent outputs

Use `workspace.persistent_paths` to link a checkout-relative path to an existing
absolute directory outside the workspace namespace on the worker host. Aiur
installs the links after checkout creation and validates them before dispatch. It refuses to replace existing
files or redirect a link through a symlink in its parent path.

For a sandboxed agent, authorize the target in the agent's writable roots. Files written
through these links stay at the target when Aiur purges the workspace. Cite the
absolute target path in a PR that delivers a Gitignored artifact.

See [workspace configuration](/reference/configuration-daemon#workspace) for
the retention limits and warning threshold.

## Temporary files

Agent processes receive `TMPDIR`, `TMP`, and `TEMP` pointing to
`.aiur-runtime/tmp` inside their workspace. Zsh's `TMPPREFIX` uses the same
directory. This keeps temporary files from colliding through the host's shared
`/tmp`; the private directory is created at launch when needed and disappears
with the workspace.

Codex's standard `workspaceWrite` policy also excludes direct access to
`/tmp`. Tools that honor the temporary-directory environment variables keep
working. A command that hardcodes `/tmp` for writes must use the provided temp
directory or another writable workspace path instead.
