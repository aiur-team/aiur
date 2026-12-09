# Restrict mounted profiles and daemon-private paths

**Kind:** executable  
**Provenance:** planned in plan v1  
**Complexity:** 3 — One bounded security boundary and its executable evidence.  
**Issue phase:** 1  
**Phase hint:** 4
**Depends on:** AS-008, AS-010  
**Risk:** medium  
**Requirements:** ASR-009  
**Researched at:** aa6db13097b1f0c983545675249350d48f3312ba
**Capabilities:** Elixir, security review

## Outcome

Restrict mounted profiles and daemon-private paths is delivered with an independently reviewable contract and automated evidence.

## Context and evidence

Implements R9 from [requirements](../requirements.md) under decisions [DEC-001 through DEC-008](../decisions.md). Research snapshot: `aa6db13097b1f0c983545675249350d48f3312ba`; implementation notes below are refreshable at pickup.

## Scope

- Sandbox cannot read `~/.aiur`, daemon cookie/token files or unrelated model profiles.
- Only the selected dispatched model profile is mounted read-only where possible.
- Tests cover symlinks, path traversal, absent profiles and multiple profile layouts.
- Denial tests name `~/.aiur/.env` and `~/.aiur/github-budget/agent-token` explicitly.
- The worker environment no longer carries the agent-token file path; GitHub access goes through the AS-013 broker instead.

## Non-goals

- Do not silently downgrade isolation or broaden credentials/network access.
- Do not implement microVM, model proxy or unrelated sandbox features in this ticket.

## Existing owner and reuse target

Extend the listed existing modules and the standalone `AgentSandbox` package introduced by AS-001. Do not create a parallel launcher or policy path.

## Contract and invariants

- Fail closed on absent, malformed or unsupported isolation policy.
- No daemon-held secret crosses the worker boundary except through a named, scoped broker contract.
- Preserve a tested path for the worker's declared workspace and required provider operations.

## Refreshable implementation notes

At researched commit `aa6db13097b1f0c983545675249350d48f3312ba`, candidate owner files are:

- `src/lib/aiur/agent_sandbox/`
- `src/lib/aiur/agent_environment/workspace_env.ex`
- `src/test/aiur/agent_sandbox/`
- `src/test/aiur/agent_environment/`

These paths are starting points, not permission to widen scope. Re-check ownership and public seams against current `main`. Boundary example: inside the jail, reads of `~/.aiur/.env`, `~/.aiur/github-budget/agent-token`, the BEAM cookie and another profile's directory all fail, and the dispatched model profile is readable.

## Acceptance and verification

**Agent gate:**

- Sandbox cannot read `~/.aiur`, daemon cookie/token files or unrelated model profiles.
- Only the selected dispatched model profile is mounted read-only where possible.
- Tests cover symlinks, path traversal, absent profiles and multiple profile layouts.
- Denial tests name `~/.aiur/.env` and `~/.aiur/github-budget/agent-token` explicitly.
- The worker environment no longer carries the agent-token file path; GitHub access goes through the AS-013 broker instead.
- Tests must fail when the production behavior under test is reverted; perform the repository's required isolated revert check for every new test.

**At-merge gate:** focused package/Aiur suites and current CI pass; docs for any changed operator-facing surface ship in the same PR.

**Human/manual evidence:** real supported-host CLI/TUI smoke is owned by the Executor. If the issue workspace cannot run it, record exact `Post-deploy check:` steps and the required host/operator in the PR body.

## Failure, security, migration, and accessibility cases

Fail closed on unsupported hosts and ensure error output never includes credential values.

## Surfaces

- Reads: worker launch identity and policy.
- Writes: Restrict mounted profiles and daemon-private paths behavior and focused tests.
- Contracts: Restrict mounted profiles and daemon-private paths contract.

## Sibling boundaries and open gates

The capstone owns integrated acceptance. Resolve G-01/G-02 where referenced; do not expand into deferred VM/model proxy work.
