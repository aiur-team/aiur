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
