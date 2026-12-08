# Quick start

The [Aiur agent guide](https://aiur.team/llms.txt) points coding agents to `aiur-about` for product questions, `aiur-init` for first-time setup, and `aiur-run` for operating each session.

## Install

Install the npm package with Node.js (the hosted quick-start uses Node 20):

```bash
npm install -g aiur-cli
```

Run `aiur skills install` to link the bundled skills into `~/.claude/skills`,
`~/.codex/skills`, and `~/.agents/skills`. The command preserves existing
entries and reports any name collisions. Start a new agent session if the
skills are missing from the current session's skill list.

## Prerequisites

| Tool | Why you need it |
| --- | --- |
| Node.js | Runs the `aiur-cli` npm package. |
| `gh` (GitHub CLI) | Provides git push/PR credentials. Local daemon auth can also use the keyring after `gh auth login`; hosted/container daemon auth requires a GitHub App unless `AIUR_GITHUB_ALLOW_PAT=1` opts into a PAT. |
| `tmux` | The launcher runs each Aiur daemon in its own detached tmux session. |
| A tracker repository | The repository `aiur init` is pointed at, with issues carrying `agent:todo`. |

`python3` is required for `claude-repl` agents to durably spool lifecycle hooks. For other agents it is optional: it powers the local budget broker, and without it the daemon runs GitHub requests unmetered. See [Optional Optimizations](/reference/optional-optimizations) for other optional features.

### Codex on Linux

Codex needs a working Linux command sandbox before Aiur can dispatch Codex workers. Install Bubblewrap on Linux or WSL2 (`sudo apt install bubblewrap` on Ubuntu/Debian, or `sudo dnf install bubblewrap` on Fedora). On Ubuntu 24.04, a restricted user namespace may also require the packaged AppArmor profile:

```bash
sudo apt update
sudo apt install apparmor-profiles apparmor-utils
sudo install -m 0644 /usr/share/apparmor/extra-profiles/bwrap-userns-restrict /etc/apparmor.d/bwrap-userns-restrict
sudo apparmor_parser -r /etc/apparmor.d/bwrap-userns-restrict
```

Run `codex sandbox -- /bin/pwd` on the worker host. It should print the current directory and exit successfully. `aiur init` runs the same bounded probe when Codex is selected and shows the command's failure output if it fails.

A successful prewarm build runs outside the worker sandbox and does not establish that Codex commands can run. See [Codex's sandbox prerequisites](https://learn.chatgpt.com/docs/sandboxing) for other distributions and current recovery steps.

## Initialize

Run `aiur init` once for your first setup. Choose **global** to store reusable defaults in `~/.aiur/config`; any project without local config can reuse them.

With global defaults already present, run `aiur` in another GitHub repository without running `init` there. Aiur announces the fallback, infers the target from `origin`, and ensures workflow/marker and complexity labels before dispatch.

It does not create model, effort, or alias labels; models and complexity routing come from config. Existing model overrides remain supported.

Keep reusable credentials in `~/.aiur/.env` (outside Git), or use configured GitHub App credentials or `gh auth login`. Missing labels require Issues read/write permission; startup stops with an actionable error if setup fails. When required labels already exist, no label writes are made.

Omit `tracker.github.repo` from portable global defaults; a different explicit repo is rejected rather than modifying the wrong repository. Global branch and agent settings still apply, so use local `aiur init` when a repository needs different settings.

A repository-local `.aiur/config` takes precedence; use `init` for repository-specific configuration.

Each repository needs an authorized dispatch operator and the configured base branch with accepted prerequisites. Establish `.github/CODEOWNERS` with the approved human owner, or use explicit `tracker.github.allowed_users`; missing fallback trust denies dispatch.

Worker pushes and PR publication need Write access in addition to issue reads. See [GitHub permissions](/apis/github) for credential setup; the Executor reports access or setup blockers before describing workers as active.

The wizard offers these setup steps:

| Setup step | Result |
| --- | --- |
| Detect tools | Finds available agent toolchains. |
| Scaffold | Writes `.aiur/config`, `.aiur/hooks`, `.aiur/prompt.md`, and `.aiur/alerts`. |
| Prepare state | Creates the repository state node and optional `.aiur/prewarm`. |
| GitHub auth | Local setup defaults to `GITHUB_TOKEN` and offers GitHub App setup. Hosted/container setup defaults to the GitHub App; `AIUR_GITHUB_ALLOW_PAT=1` is required to opt into `GITHUB_TOKEN`. |
| Recreate | `aiur init --force` refreshes config while preserving sibling scaffold files. |
| Route agents | Collects backends, models, limits, readiness, and lifecycle labels. |

Add `agent:todo` to the issues you want worked. For hosted/container deployment, configure the [GitHub App](/apis/github-auth#github-app-authentication) and its required permissions and webhook events.

GitHub Free does not expose rulesets or classic branch protection for private repositories. When GitHub reports that plan limit during CI-readiness setup, `aiur init` shows GitHub's explanation and continues without saving a full readiness assessment. Make the repository public or upgrade its plan to enable that verification.

For native Muse, install and authenticate its CLI before selecting `muse` in the wizard. Workspace trust is a separate opt-in that lets Muse load the installed skills and repository rules; see [Muse configuration](/reference/configuration-agent#agent-backend-configs-muse).

## First run

The bare `aiur` command discovers `.aiur/config`, starts a foreground run when this repository has no live session, attaches to its directory-scoped tmux session when one is already running, and leaves `aiur run` as the explicit launch form.

| Dashboard mode | Requirement |
| --- | --- |
| No credentials | The loopback listener binds but every dashboard request is refused until `AIUR_DASHBOARD_USERNAME` and `AIUR_DASHBOARD_PASSWORD` are set (a writable dashboard issues a basic-auth challenge; a read-only one returns `503` naming both variables). A dashboard bound beyond loopback refuses to start at all. |
| Writable (default) | `observability.dashboard_writable: true` (the default) and both `AIUR_DASHBOARD_USERNAME` / `AIUR_DASHBOARD_PASSWORD`, including on loopback. |
| Read-only | `observability.dashboard_writable: false`; both credentials are still required to view the dashboard. |
| Listener disabled | `--no-dashboard`; no URL is printed. |

Continue with the [GUI](/guide/gui) guide.

## Core subcommands

| Command | What it does |
| --- | --- |
| `aiur --bg` | Start a headless detached run with the dashboard enabled. |
| `aiur --bg --no-dashboard` | Start a lean detached run without the dashboard. |
| `aiur status` | Show a table of active agents and their running, paused, or idle state. |
| `aiur agents` | Show per-agent activity with runtime and current activity. |
| `aiur watch` | Show a one-shot board of tickets, state, and what each agent is doing; add `--interval <secs>` to refresh continuously. |
| `aiur pause <ids…>` / `aiur pause --all` | Cooperatively pause agents by issue id. |
| `aiur resume <ids…>` / `aiur resume --all` | Resume paused agents by issue id. |
| `aiur redispatch <ids…> [--backend <backend>]` | Restart a live ticket on current routing or pin it to an exact configured backend name, keeping its workspace, branch, PR, and workpad. The old session stops immediately, so save important output into the workspace first; unsaved output held only in that session is lost. |
| `aiur stop` | Stop this instance's session (BEAM + tmux). |
| `aiur restart` | Stop the session, refresh the release, and start it again detached. Add `--no-build` to bounce on the release already on disk. |
| `aiur --max-agents <n>` | Override the concurrent-agent cap at launch. |
| `aiur set max-agents <n>` | Change the concurrent-agent cap while the run is active. |
| `aiur message <id> "<text>"` | Queue an Executor message on the agent’s native queue. It reports whether the agent claimed the message or it is still queued. |
| `aiur --todo <ids…> [--only]` | Queue selected tickets; `--only` dequeues other pending tickets. |

See [CLI and control commands](/reference/cli) for the complete operational surface.

After any pull request review, send its findings to the ticket's worker with
`aiur message <ticket> "<findings>"`, including when the worker is still
`agent:in-progress`. For a comment-only review to trigger rework, begin the
request with an explicit `Blocking:` line.

Trusted review submissions, including `COMMENTED` reviews, are relayed to a
running in-progress worker unless they are benign approval or “looks good”
passes. Plain PR conversation comments are relayed only when their body has an
explicit blocking line.

## Running two daemons against one repository

Set shared `AIUR_LEASE_DATABASE_URL`. `primary` instances are equally eligible
to lead; `secondary` instances skip repository-wide services but still dispatch
tickets and handle CI. Role changes apply after restart. The lease holder runs
repository services until expiry; the dashboard and `aiur status` show its ID
and lease age.

Each instance heals labels for tickets in its own tracker view, so split label
prefixes do not depend on the repository leader. Use distinct
`tracker.github.label_prefix` values to split dispatch between instances.

Use `instance.owns` to reserve selected tickets without changing their labels.
For example, `instance.owns: [{label: "build-lane:voice"}]` sends matching work
to the NUC while it is live and dispatching; when it stops or pauses, matching
tickets return to the shared pool.

When `AIUR_LEASE_DATABASE_URL` is configured, `aiur status` also prints the
shared instance roster with each heartbeat's observation age, host kind,
version, public URL, capacity, running tickets, and held tickets. Leadership
comes from the current shared lease; missing metadata is shown as unknown.

Open `/instances` on any instance's dashboard to see the roster and ticket rows
with their observation ages. Expired heartbeats are stale during the retention
window, then disappear.

`instance.pool: false` keeps a daemon on its owned tickets only. These rules
require the shared `AIUR_LEASE_DATABASE_URL`.

`aiur status` shows ownership rules for this instance and other live ones.

`instance.ignore` remains available for static installations and per-ticket
watcher filtering. Its `label_prefixes: [nuc]` and `tickets: [4121]` entries do
not affect dispatch; use `instance.owns` for live rule-based dispatch.

Register each daemon in `~/.aiur/remote-instances.yaml` as described under
[Remote instances](/reference/cli-options#remote-instances). From the Executor
machine, use `aiur --instance nuc status` (or another control command) to
operate the named daemon without starting a second local Aiur run.

### Migrate split label prefixes to durable ownership

Use a maintenance window. Run `aiur pause` on both daemons and wait for active workers to finish. Keep
a copy of both workflow configs, including any `instance.ignore` entries.
Keep the configured `tracker.github.label_prefix` values in place and use them as the map keys. On OGM core, these are `pc` on the PC and `agent` on the NUC.

Migration matches state labels. It leaves the labels intact and applies ownership claims using budget-paced compare-and-set writes. The JSON plan lists tickets with multiple mapped prefixes as ambiguous and tickets with a different owner gateway ID or daemon key as conflicts.

Peer targets must be pinned and have reported their daemon key and the current repository within ten minutes. Refresh that information with [`aiur gateway status <peer>`](/reference/cli-gateways) before migrating.

1. From the PC's checkout of the shared repository, run `aiur status` to
   confirm the local daemon and run `aiur gateway status nuc` to observe the
   peer daemon that serves the same repository. Set `PC_ID` and `NUC_ID` to
   the two gateway IDs.
2. On OGM core, run `aiur ownership migrate --map "pc=$PC_ID" --map "agent=$NUC_ID" --json`.
   Confirm zero writes. Investigate any warning about unmatched prefixes before
   proceeding. Resolve any ambiguous state labels, owner conflicts,
   or unreadable ownership records before proceeding. Check for open tickets
   that have only prefix markers such as `pc:parked`. Give each a state label
   under its intended owner prefix while dispatch is paused. Keep its hold marker.
3. Repeat the command with `--apply`. Verify there were no lost or unknown
   outcomes. Run the dry run again and confirm that all tickets with mapped
   state labels are already owned. Use `aiur ticket owner <number>` to check
   the gateway and daemon key for individual tickets.
4. Set `instance.ownership: github` on both daemons. Set `instance.role: primary`
   on the NUC and `instance.role: secondary` on the PC. Remove ignore entries
   that only duplicated the migrated ownership split. Restart both daemons,
   run `aiur resume` on both, then use a controlled ticket eligible under the local prefix with a foreign
   durable owner to confirm dispatch declines it with `ownership_not_owner`.

Each claim is an expiring lease on the ownership ref: the owning daemon renews
it every 15 minutes while the ticket runs, and it expires 30 minutes after the
last renewal. Any gateway that dispatches a ticket whose lease has expired
reclaims it at the next epoch. Only one of two racing gateways wins the
compare-and-set. The old owner's fence then stops its agent and keeps the
workspace. `aiur ticket owner <number>` shows the lease expiry.

5. Retire the split prefixes. For one release, another prefix's active state
   label on a ticket with no lease still holds that ticket, so unmigrated
   tickets stay safe. After migration, move each open ticket's prefixed
   state label to the shared prefix, for example `nuc:todo` to `agent:todo`.
   Point both daemons' `tracker.github.label_prefix` at that prefix, delete the
   old label family, and confirm that no open issue still carries it.

To roll back, drain and pause dispatch, set `instance.ownership: off` on both
daemons, and restore the previous roles and ignore entries. Restart both
daemons before resuming dispatch. Existing ownership refs remain in GitHub
and can be checked with a dry run before enabling ownership again.
