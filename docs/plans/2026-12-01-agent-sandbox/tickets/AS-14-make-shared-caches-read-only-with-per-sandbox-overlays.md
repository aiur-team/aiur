# Make shared caches read-only with per-sandbox overlays

**Kind:** executable  
**Provenance:** planned in plan v1  
**Complexity:** 3 — One bounded security boundary and its executable evidence.  
**Issue phase:** 2  
**Phase hint:** 4
**Depends on:** AS-010  
**Risk:** medium  
**Requirements:** ASR-012  
**Researched at:** aa6db13097b1f0c983545675249350d48f3312ba
**Capabilities:** Elixir, security review

## Outcome

Make shared caches read-only with per-sandbox overlays is delivered with an independently reviewable contract and automated evidence.

## Context and evidence

Implements R12 from [requirements](../requirements.md) under decisions [DEC-001 through DEC-006](../decisions.md). Research snapshot: `aa6db13097b1f0c983545675249350d48f3312ba`; implementation notes below are refreshable at pickup.

## Scope

- Shared package caches are mounted read-only.
- Each worker writes through an isolated overlay that is cleaned up with workspace lifecycle.
- Concurrent workers cannot observe or alter another worker’s overlay.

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

- `src/lib/aiur/agent_environment/`
- `src/lib/aiur/agent_sandbox/`
- `src/test/aiur/agent_environment/`
- `src/test/aiur/agent_sandbox/`

These paths are starting points, not permission to widen scope. Re-check ownership and public seams against current `main`. Worked boundary example: a worker environment containing `AIUR_SUPERVISOR_TOKEN`, `AIUR_DASHBOARD_PASSWORD`, `SSH_AUTH_SOCK`, and `AIUR_ERLANG_COOKIE` must launch with none of those names present; a valid worker-only broker socket is separately scoped.

## Acceptance and verification

**Agent gate:**

- Shared package caches are mounted read-only.
- Each worker writes through an isolated overlay that is cleaned up with workspace lifecycle.
- Concurrent workers cannot observe or alter another worker’s overlay.
- Tests must fail when the production behavior under test is reverted; perform the repository's required isolated revert check for every new test.

**At-merge gate:** focused package/Aiur suites and current CI pass; docs for any changed operator-facing surface ship in the same PR.

**Human/manual evidence:** real supported-host CLI/TUI smoke is owned by the Executor. If the issue workspace cannot run it, record exact `Post-deploy check:` steps and the required host/operator in the PR body.

## Failure, security, migration, and accessibility cases

Fail closed on unsupported hosts and ensure error output never includes credential values.

## Surfaces

- Reads: worker launch identity and policy.
- Writes: Make shared caches read-only with per-sandbox overlays behavior and focused tests.
- Contracts: Make shared caches read-only with per-sandbox overlays contract.

## Sibling boundaries and open gates

The capstone owns integrated acceptance. Resolve G-01/G-02 where referenced; do not expand into deferred VM/model proxy work.
