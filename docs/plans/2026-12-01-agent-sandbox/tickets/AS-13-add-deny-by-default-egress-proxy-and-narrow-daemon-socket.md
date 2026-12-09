# Add deny-by-default egress proxy and narrow daemon socket

**Kind:** executable  
**Provenance:** planned in plan v1  
**Complexity:** 4 — One bounded security boundary and its executable evidence.  
**Issue phase:** 2  
**Phase hint:** 5
**Depends on:** AS-010, AS-011  
**Risk:** high  
**Requirements:** ASR-011  
**Researched at:** aa6db13097b1f0c983545675249350d48f3312ba
**Capabilities:** Elixir, security review

## Outcome

Add deny-by-default egress proxy and narrow daemon socket is delivered with an independently reviewable contract and automated evidence.

## Context and evidence

Implements R11 from [requirements](../requirements.md) under decisions [DEC-001 through DEC-008](../decisions.md). Research snapshot: `aa6db13097b1f0c983545675249350d48f3312ba`; implementation notes below are refreshable at pickup.

## Scope

- Jailed worker has no unrestricted network route; model traffic reaches only the exact HTTPS origins configured for the dispatched provider (DEC-007), and any other origin is denied.
- Worker receives one scoped daemon socket exposing only approved operations.
- Denied destinations, DNS rebinding/alternate address forms and socket operation authorization are tested.
- Before worker start, the daemon validates the exact HTTPS origins configured for the dispatched provider and refuses to start on a malformed or non-HTTPS origin.
- Jailed workers reach GitHub (`git push`, `gh`) through a daemon broker that holds the token; the agent-token never enters the sandbox.
- DNS resolves through the proxy or a jail-local resolver that answers only allowlisted names; direct DNS to other servers is denied.
- With `HTTP_PROXY`, `HTTPS_PROXY` and `ALL_PROXY` unset, traffic still goes through the proxy or is denied.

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
- `src/lib/aiur/agent_environment/`
- `src/test/aiur/agent_sandbox/`
- `src/test/aiur/agent_environment/`

These paths are starting points, not permission to widen scope. Re-check ownership and public seams against current `main`. Boundary example: with `HTTP_PROXY`/`HTTPS_PROXY` unset, a direct connection to an unconfigured origin, a raw IP address or a DNS-rebound name is denied; the configured provider origin and the brokered GitHub path still work.

## Acceptance and verification

**Agent gate:**

- Jailed worker has no unrestricted network route; model traffic reaches only the exact HTTPS origins configured for the dispatched provider (DEC-007), and any other origin is denied.
- Worker receives one scoped daemon socket exposing only approved operations.
- Denied destinations, DNS rebinding/alternate address forms and socket operation authorization are tested.
- Before worker start, the daemon validates the exact HTTPS origins configured for the dispatched provider and refuses to start on a malformed or non-HTTPS origin.
- Jailed workers reach GitHub (`git push`, `gh`) through a daemon broker that holds the token; the agent-token never enters the sandbox.
- DNS resolves through the proxy or a jail-local resolver that answers only allowlisted names; direct DNS to other servers is denied.
- With `HTTP_PROXY`, `HTTPS_PROXY` and `ALL_PROXY` unset, traffic still goes through the proxy or is denied.
- Tests must fail when the production behavior under test is reverted; perform the repository's required isolated revert check for every new test.

**At-merge gate:** focused package/Aiur suites and current CI pass; docs for any changed operator-facing surface ship in the same PR.

**Human/manual evidence:** real supported-host CLI/TUI smoke is owned by the Executor. If the issue workspace cannot run it, record exact `Post-deploy check:` steps and the required host/operator in the PR body.

## Failure, security, migration, and accessibility cases

Fail closed on unsupported hosts and ensure error output never includes credential values.

## Surfaces

- Reads: worker launch identity and policy.
- Writes: Add deny-by-default egress proxy and narrow daemon socket behavior and focused tests.
- Contracts: Add deny-by-default egress proxy and narrow daemon socket contract.

## Sibling boundaries and open gates

The capstone owns integrated acceptance. Resolve G-01/G-02 where referenced; do not expand into deferred VM/model proxy work.
