# Create standalone AgentSandbox package contracts

**Kind:** executable  
**Provenance:** planned in plan v1  
**Complexity:** 3 — One bounded security boundary and its executable evidence.  
**Issue phase:** 0  
**Phase hint:** 1
**Depends on:** none  
**Risk:** medium  
**Requirements:** ASR-001  
**Researched at:** aa6db13097b1f0c983545675249350d48f3312ba
**Capabilities:** Elixir, security review

## Outcome

Create standalone AgentSandbox package contracts is delivered with an independently reviewable contract and automated evidence.

## Context and evidence

Implements R1–R3 from [requirements](../requirements.md) under decisions [DEC-001 through DEC-006](../decisions.md). Research snapshot: `aa6db13097b1f0c983545675249350d48f3312ba`; implementation notes below are refreshable at pickup.

## Scope

- AgentSandbox.Git applies `core.fsmonitor=`, `core.hooksPath=/dev/null`, and no `protocol.file` for host Git calls into agent-written checkouts.
- AgentSandbox.Env returns only explicitly permitted variables.
- AgentSandbox.Policy and Launcher define tiers none/jail/vm and argv wrapping without Aiur imports.
- Component is registered exactly as `agent-sandbox-core`; a consumer project can pin the package by commit and sparse-checkout its package path without pulling in Aiur/Phoenix. Standalone CI and isolation check pass without the host app.

## Non-goals

- Do not silently downgrade isolation or broaden credentials/network access.
- Do not implement microVM, model proxy or unrelated sandbox features in this ticket.

## Existing owner and reuse target

Extend the listed existing modules and the standalone `AgentSandbox` package introduced by AS-001. Do not create a parallel launcher or policy path.

## Contract and invariants

- Fail closed on absent, malformed or unsupported isolation policy.
- No daemon-held secret crosses the worker boundary except through a named, scoped broker contract.
- Preserve a tested path for the worker's declared workspace and required provider operations.

The backend behavior and Aiur-facing launcher facade are:

```elixir
@callback available?() :: boolean()
@callback wrap(request :: AgentSandbox.Launcher.request()) ::
            {:ok, [binary()]} | {:error, term()}

AgentSandbox.Launcher.wrap(tier, platform, request) ::
  {:ok, wrapped_argv} | {:error, reason}
```

The backend receives argv, workspace, filtered env and explicit mounts in `request`; the facade resolves the backend, applies it, then applies process limits. The returned argv is passed directly to the target spawn mechanism and must not introduce a shell unless that target API requires one.

## Refreshable implementation notes

At researched commit `aa6db13097b1f0c983545675249350d48f3312ba`, candidate owner files are:

- `packages/elixir/agent_sandbox/`
- `components/agent-sandbox-core.json`
- `.github/workflows/agent-sandbox-standalone.yml`
- `scripts/check-agent-sandbox-isolation.sh`

Existing local entry points: `Aiur.AppServer.Adapter.run_turn/5`, `Aiur.AppServer.RelayPort.start/4`, `Aiur.Claude.Repl.Launcher.start_session/2`; SSH remote execution is `Aiur.SSH.run/3`, `run_script/3`, and `remote_shell_command/1`. These callers consume the AS-001 callback verbatim.

These paths are starting points, not permission to widen scope. Re-check ownership and public seams against current `main`. Worked boundary example: a worker environment containing `AIUR_SUPERVISOR_TOKEN`, `AIUR_DASHBOARD_PASSWORD`, `SSH_AUTH_SOCK`, and `AIUR_ERLANG_COOKIE` must launch with none of those names present; a valid worker-only broker socket is separately scoped.

## Acceptance and verification

**Agent gate:**

- AgentSandbox.Git applies `core.fsmonitor=`, `core.hooksPath=/dev/null`, and no `protocol.file` for host Git calls into agent-written checkouts.
- AgentSandbox.Env returns only explicitly permitted variables.
- AgentSandbox.Policy and Launcher define tiers none/jail/vm and argv wrapping without Aiur imports.
- Component is registered exactly as `agent-sandbox-core`; a consumer project can pin the package by commit and sparse-checkout its package path without pulling in Aiur/Phoenix. Standalone CI and isolation check pass without the host app.
- Tests must fail when the production behavior under test is reverted; perform the repository's required isolated revert check for every new test.

**At-merge gate:** focused package/Aiur suites and current CI pass; docs for any changed operator-facing surface ship in the same PR.

**Human/manual evidence:** real supported-host CLI/TUI smoke is owned by the Executor. If the issue workspace cannot run it, record exact `Post-deploy check:` steps and the required host/operator in the PR body.

## Failure, security, migration, and accessibility cases

Fail closed on unsupported hosts and ensure error output never includes credential values.

## Surfaces

- Reads: worker launch identity and policy.
- Writes: Create standalone AgentSandbox package contracts behavior and focused tests.
- Contracts: Create standalone AgentSandbox package contracts contract.

## Sibling boundaries and open gates

The capstone owns integrated acceptance. Resolve G-01/G-02 where referenced; do not expand into deferred VM/model proxy work.
