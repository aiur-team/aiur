# AgentSandbox

`AgentSandbox` is a host-independent Elixir package for preparing confined
worker processes. Pin it to a repository commit and sparse-check out only this
directory:

```elixir
{:agent_sandbox,
 git: "https://github.com/aiur-team/aiur.git",
 sparse: "packages/elixir/agent_sandbox",
 rev: "<commit-sha>"}
```

The package has no dependency on Aiur, Phoenix or an application host. It
provides hardened Git arguments, explicit environment filtering, and Linux and
macOS jail launcher adapters. Aiur's daemon composes these primitives with its
workspace, profile and credential policy. `:vm` is reserved and unsupported.

## Harden Git in an untrusted checkout

Pass the returned arguments to an argv-based process API; do not interpolate
them into a shell command:

```elixir
System.cmd("git", AgentSandbox.Git.argv(["-C", workspace, "status", "--short"]))
```

The prefix disables fsmonitor hooks, sets the hooks directory to `/dev/null`,
and denies the local-file transport. Apply it to every daemon Git invocation
whose working tree may contain agent-written files.

## Filter inherited environment

Supply the exact names the child needs. The module does not choose a broad
default allowlist because each host has different runtime and credential
requirements:

```elixir
child_env = AgentSandbox.Env.allowlist(System.get_env() |> Enum.to_list(), ["PATH", "HOME", "LANG"])
```

The host supplies the environment snapshot and exact allowed names. Unknown
variables are dropped. Jail launchers clear inherited values before setting the
supplied entries.

## Launch through the jail

`AgentSandbox.Policy.backend(:jail, :linux)` selects Bubblewrap;
`AgentSandbox.Policy.backend(:jail, :darwin)` selects Seatbelt. Both accept an
argv vector, workspace, filtered environment, and explicit mount tuples of
`{host_path, sandbox_path, :ro | :rw}`. They do not invoke a shell. Network
access is disabled; hosts that need egress must provide an explicitly brokered
path. `AgentSandbox.Launcher.wrap/3` also adds Linux systemd cgroup limits for
memory and process count plus a wall-clock timeout. It fails closed when
`systemd-run` or `timeout` is unavailable.

## Package checks

```sh
mix deps.get
mix compile --warnings-as-errors
mix format --check-formatted
mix test
```
