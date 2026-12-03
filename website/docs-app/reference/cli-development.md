---
pageClass: cli-reference
---
# CLI development commands

## `aiurdev`, for developing Aiur itself

`scripts/aiurdev` builds and runs Aiur from a source checkout. The npm, bun, and Homebrew commands run packaged releases.

Apart from the commands below, `aiurdev` executes the same launcher engine as `aiur`; it is one CLI surface, not two products.

| Syntax | Default or important interaction | Runnable example |
| --- | --- | --- |
| `scripts/aiurdev build` | Rebuilds the local release before the next run. The installed `aiur` does not have this command. | `scripts/aiurdev build` |
| `scripts/aiurdev build --deps` | Rebuilds dependencies as part of the development build. | `scripts/aiurdev build --deps` |
| `aiur release-keeper` via `scripts/aiurdev release-keeper` | Runs one automatic upgrade check against the clean checkout's HEAD using staged restart, worker handoff and live dispatch proof. | `scripts/aiurdev release-keeper` |
| `aiur release-keeper --urgent` via `scripts/aiurdev release-keeper --urgent` | Opens an urgent attempt outside the routine windows. The busy hook and live dispatch proof still apply. | `scripts/aiurdev release-keeper --urgent` |
| `scripts/aiurdev upgrade` | Refuses because the development shim runs source from this checkout; install the npm CLI and use `aiur upgrade` instead. | `scripts/aiurdev upgrade` |
| `scripts/aiurdev --test` | Resets the first pinned sandbox ticket, then runs the foreground harness scoped to that ticket for startup cleanup and polling. It first stops the keyed live daemon and is blocked from agent workspaces. Test runs reopen closed sandbox tickets, cap at the pinned ticket count, ignore host load and CPU PSI gates, and bind a free dashboard port when the configured one is taken. | `scripts/aiurdev --test --force` |
| `scripts/aiurdev --test3` | Resets the pinned blocker-chain tickets, then runs scoped to those tickets for startup cleanup and polling. It stops the keyed live daemon, permits the remote scenario only in local mode, preserves logs unless `--clear` is added, and is blocked from agent workspaces. | `scripts/aiurdev --test3` |
| `scripts/aiurdev --allow-remote` | Permits the remote test scenario in local mode; hosted mode refuses this bypass. | `scripts/aiurdev --test3 --allow-remote` |
| `scripts/aiurdev --clear` | Requires debug mode; deletes only this instance’s log roots with a recorded, dead owner PID. Live, foreign, and unmarked roots are preserved. | `scripts/aiurdev --debug --clear` |
| `aiur pre-pr` / `scripts/aiurdev pre-pr` | Snapshots the configured base without merging it. Runs format, compile, structure, the shared CI lint guards (including Credo, specs and component boundaries), and focused tests. Installs the pinned component checker dependencies when needed. Requires a clean checkout and never pushes. | `aiur pre-pr` |

`aiurdev` refuses local invocations from an existing tmux session because Aiur starts its own tmux socket. Remote targets bypass local tmux and release checks. The shim pins the opencode binary selected by the release and preserves a complete existing release for local control commands, so a control command does not rebuild a daemon it is about to contact.

### Which checkout `aiurdev` targets

`aiurdev` resolves its target repository from its own path, following symlinks first, so a globally symlinked `aiurdev` works from any directory. Set `AIUR_REPO_ROOT` to name a target explicitly and that choice always wins.

When the script path and current directory point at different checkouts, command intent decides the outcome.

| Command type | Outcome |
| --- | --- |
| `build`, `restart`, `release-keeper`, or bare run | Refuses with exit code 64 and prints both roots plus the two ways to resolve the mismatch. |
| Control or RPC command, including `status`, `stop`, `watch`, `units`, and `executor-answer` | Runs against the script's checkout, names that checkout, and reuses its release without rebuilding. |

`AIUR_BUILD_STAMP` records the repository root, source commit, dirty-tree flag and build time. A commit mismatch marks the release stale after operations such as `git switch`; these fields identify its development build provenance.

`aiur` accepts a path to a workflow configuration as the final run argument. Every fresh `aiur` or `aiurdev` launch prints `Config: /absolute/path` after startup, naming the configuration selected by discovery or that explicit argument. An already-running background no-op does not load or print a configuration.

### Scheduled release keeper

Schedule `scripts/aiurdev release-keeper` every five minutes on a source
deployment using the same OS user, checkout, environment and run flags as the
daemon. Node.js 22.18 or later runs the TypeScript policy.

Pass startup options
after `--`, for example `scripts/aiurdev release-keeper -- --no-dashboard`.
Use one keeper per release directory. For a checkout that should follow main,
use a single cron entry to fast-forward and check, replacing the checkout path
and supplying the daemon's environment through the scheduler:

```cron
*/5 * * * * cd /srv/aiur && git -c pull.ff=only pull && scripts/aiurdev release-keeper
```

The keeper stages and verifies the chosen commit before touching the old
daemon. A window can start one routine swap and a day can start at most two.

The keeper checks for a free agent slot and a dispatchable ticket before
building and again before reserving a window. An idle or saturated fleet
defers without using a window. See the
[release configuration](./configuration-notes#release).

A new daemon has five minutes by default to start a provider for one new dispatch. Arrange
for a runnable ticket at swap time, with a free slot and a healthy tracker and
backend. Existing adopted workers do not count as a new dispatch. The keeper
retains the previous release until the proof arrives.

On a timeout with a free slot and a dispatchable ticket, the keeper restores
the previous release and creates one follow-up Command. If the fleet became
idle or saturated, the candidate stays running with validation pending.
Later keeper checks can accept its receipt or resume verification when work is
available.

If the candidate cannot prepare a second keep-agents handoff, recovery can
interrupt workers. The next scheduled check uses the swap journal and the
saved release to recover interrupted upgrades.

A rejected candidate is held for investigation. Deploy a new commit to try
again. A defer or already-installed candidate exits zero. Rollback exits
nonzero so the timer records the failed upgrade.

### Pre-PR evidence

`aiur pre-pr` prints a result block with the tested head and fetched base
SHAs. It also writes the block to `aiur-pre-pr/result.txt` in the checkout's
Git directory. The file shows `INCOMPLETE` during the run and `INTERRUPTED`
after INT, TERM or HUP. CI runs the checker self-tests, Build Order script
suite and full coverage partitions.

After running `aiur pre-pr`, hand the commit to the daemon with
`aiur_publish` action `publish`. The daemon writes the published head and
tested base SHA into the PR body. For the ready handoff, pass the complete
passing result block and refreshed local-test evidence to `aiur_publish`
action `ready`; the daemon updates and verifies the body before marking the PR
ready.

Aiur repository handoffs require the block to match the current PR head and
show `Result: PASS` and `PASS lint-guards`. A PR-level lint failure sends the
ticket back to rework with the available guard output.
