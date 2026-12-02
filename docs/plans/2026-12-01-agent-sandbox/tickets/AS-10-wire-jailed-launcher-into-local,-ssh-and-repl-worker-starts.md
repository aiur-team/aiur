# Wire jailed launcher into local, SSH and REPL worker starts

**Kind:** executable  
**Provenance:** planned in plan v1  
**Complexity:** 4 — One bounded security boundary and its executable evidence.  
**Issue phase:** 1  
**Phase hint:** 3
**Depends on:** AS-006, AS-008, AS-009  
**Risk:** high  
**Requirements:** ASR-008  
**Researched at:** aa6db13097b1f0c983545675249350d48f3312ba
**Capabilities:** Elixir, security review

## Outcome

Wire jailed launcher into local, SSH and REPL worker starts is delivered with an independently reviewable contract and automated evidence.

## Context and evidence

Implements R8 from [requirements](../requirements.md) under decisions [DEC-001 through DEC-006](../decisions.md). Research snapshot: `aa6db13097b1f0c983545675249350d48f3312ba`; implementation notes below are refreshable at pickup.

## Scope

- All three spawn paths wrap whole worker argv using the shared policy.
- Default tier is jail where host support is established; unsupported hosts fail closed.
- None tier requires explicit operator configuration and emits an auditable reason.

## Non-goals

- Do not silently downgrade isolation or broaden credentials/network access.
- Do not implement microVM, model proxy or unrelated sandbox features in this ticket.

## Existing owner and reuse target

Extend the listed existing modules and the standalone `AgentSandbox` package introduced by AS-001. Do not create a parallel launcher or policy path.

## Contract and invariants

- Fail closed on absent, malformed or unsupported isolation policy.
- No daemon-held secret crosses the worker boundary except through a named, scoped broker contract.
- Preserve a tested path for the worker's declared workspace and required provider operations.

Consume the AS-001 launcher facade at all spawn points:

```elixir
AgentSandbox.Launcher.wrap(tier, platform, request) ::
  {:ok, wrapped_argv} | {:error, reason}
```

## Refreshable implementation notes

At researched commit `aa6db13097b1f0c983545675249350d48f3312ba`, candidate owner files are:

- `src/lib/aiur/app_server/adapter.ex`
- `src/lib/aiur/app_server/relay_port.ex`
- `src/lib/aiur/claude/repl/launcher.ex`
- `src/lib/aiur/agent_environment/workspace_env.ex`
- `src/test/aiur/app_server/`
- `src/test/aiur/claude/repl/`

These paths are starting points, not permission to widen scope. Re-check ownership and public seams against current `main`. Boundary example: the local `Port.open`, SSH remote command and REPL tmux pane each start the agent under the jail launcher argv; with `agent.sandbox` unset on a supported host the jail is used, and an unsupported host fails closed instead of falling back to `none`.

## Acceptance and verification

**Agent gate:**

- All three spawn paths wrap whole worker argv using the shared policy.
- Default tier is jail where host support is established; unsupported hosts fail closed.
- None tier requires explicit operator configuration and emits an auditable reason.
- Tests must fail when the production behavior under test is reverted; perform the repository's required isolated revert check for every new test.

**At-merge gate:** focused package/Aiur suites and current CI pass; docs for any changed operator-facing surface ship in the same PR.

**Human/manual evidence:** real supported-host CLI/TUI smoke is owned by the Executor. If the issue workspace cannot run it, record exact `Post-deploy check:` steps and the required host/operator in the PR body.

## Failure, security, migration, and accessibility cases

Fail closed on unsupported hosts and ensure error output never includes credential values.

## Surfaces

- Reads: worker launch identity and policy.
- Writes: Wire jailed launcher into local, SSH and REPL worker starts behavior and focused tests.
- Contracts: Wire jailed launcher into local, SSH and REPL worker starts contract.

## Sibling boundaries and open gates

The capstone owns integrated acceptance. Resolve G-01/G-02 where referenced; do not expand into deferred VM/model proxy work.
