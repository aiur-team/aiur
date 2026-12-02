# Bound worker and build process resources

**Kind:** executable  
**Provenance:** planned in plan v1  
**Complexity:** 3 — One bounded security boundary and its executable evidence.  
**Issue phase:** 0  
**Phase hint:** 2
**Depends on:** AS-001  
**Risk:** medium  
**Requirements:** ASR-006  
**Researched at:** aa6db13097b1f0c983545675249350d48f3312ba
**Capabilities:** Elixir, security review

## Outcome

Bound worker and build process resources is delivered with an independently reviewable contract and automated evidence.

## Context and evidence

Implements R6 from [requirements](../requirements.md) under decisions [DEC-001 through DEC-006](../decisions.md). Research snapshot: `aa6db13097b1f0c983545675249350d48f3312ba`; implementation notes below are refreshable at pickup.

## Scope

- Each worker tree has a configurable finite memory ceiling and wall-clock timeout, with safe defaults.
- Timeout or memory exhaustion terminates descendants and yields a typed, bounded failure.
- Tests exercise wrapper argv and timeout cleanup through injection seams; do not require host systemd.
- Each worker tree also has a pid/tasks ceiling next to the memory and wall-clock limits; a fork loop is stopped by that ceiling.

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

- `src/lib/aiur/agent_sandbox/resource_limits.ex`
- `src/lib/aiur/app_server/adapter.ex`
- `src/lib/aiur/app_server/relay_port.ex`
- `src/lib/aiur/claude/repl/launcher.ex`
- `src/lib/aiur/workspace/hooks.ex`
- `src/test/aiur/app_server/`
- `src/test/aiur/claude/repl/`
- `src/test/aiur/workspace/`

These paths are starting points, not permission to widen scope. Re-check ownership and public seams against current `main`. Boundary example: a worker running a fork loop hits the pid/tasks ceiling and a test allocating past the memory ceiling (a 19 GB test run occurred on 2026-12-01) is killed with all descendants, and the ticket gets a typed resource-limit failure.

## Acceptance and verification

**Agent gate:**

- Each worker tree has a configurable finite memory ceiling and wall-clock timeout, with safe defaults.
- Timeout or memory exhaustion terminates descendants and yields a typed, bounded failure.
- Tests exercise wrapper argv and timeout cleanup through injection seams; do not require host systemd.
- Each worker tree also has a pid/tasks ceiling next to the memory and wall-clock limits; a fork loop is stopped by that ceiling.
- Tests must fail when the production behavior under test is reverted; perform the repository's required isolated revert check for every new test.

**At-merge gate:** focused package/Aiur suites and current CI pass; docs for any changed operator-facing surface ship in the same PR.

**Human/manual evidence:** real supported-host CLI/TUI smoke is owned by the Executor. If the issue workspace cannot run it, record exact `Post-deploy check:` steps and the required host/operator in the PR body.

## Failure, security, migration, and accessibility cases

Fail closed on unsupported hosts and ensure error output never includes credential values.

## Surfaces

- Reads: worker launch identity and policy.
- Writes: Bound worker and build process resources behavior and focused tests.
- Contracts: Bound worker and build process resources contract.

## Sibling boundaries and open gates

The capstone owns integrated acceptance. Resolve G-01/G-02 where referenced; do not expand into deferred VM/model proxy work.
