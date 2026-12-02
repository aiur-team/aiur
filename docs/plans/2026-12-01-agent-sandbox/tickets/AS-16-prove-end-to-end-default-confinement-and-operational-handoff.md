# Prove end-to-end default confinement and operational handoff

**Kind:** capstone  
**Provenance:** planned in plan v1  
**Complexity:** 3 — One bounded security boundary and its executable evidence.  
**Issue phase:** 2  
**Phase hint:** 6
**Depends on:** AS-002, AS-003, AS-004, AS-005, AS-006, AS-007, AS-010, AS-011, AS-012, AS-013, AS-014, AS-015  
**Risk:** medium  
**Requirements:** ASR-014  
**Researched at:** aa6db13097b1f0c983545675249350d48f3312ba
**Capabilities:** Elixir, security review

## Outcome

Prove end-to-end default confinement and operational handoff is delivered with an independently reviewable contract and automated evidence.

## Context and evidence

Implements R1–R13 from [requirements](../requirements.md) under decisions [DEC-001 through DEC-006](../decisions.md). Research snapshot: `aa6db13097b1f0c983545675249350d48f3312ba`; implementation notes below are refreshable at pickup.

## Scope

- Automated Linux CI demonstrates default jail, denial of daemon credentials, bounded process resources, constrained egress and scoped socket.
- Required Elixir package and Aiur integration suites pass on current main.
- Executor records a real CLI/TUI host smoke; when unavailable to workspace, PR body carries exact `Post-deploy check:` steps and required operator/host.
- Operator-facing setup, supported hosts, failure behavior and break-glass documentation match shipped behavior.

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

- `scripts/check-agent-sandbox-isolation.sh`
- `.github/workflows/agent-sandbox-standalone.yml`
- `docs/manual-testing.md`
- `website/docs-app/guide/`

These paths are starting points, not permission to widen scope. Re-check ownership and public seams against current `main`. Worked boundary example: a worker environment containing `AIUR_SUPERVISOR_TOKEN`, `AIUR_DASHBOARD_PASSWORD`, `SSH_AUTH_SOCK`, and `AIUR_ERLANG_COOKIE` must launch with none of those names present; a valid worker-only broker socket is separately scoped.

## Acceptance and verification

**Agent gate:**

- Automated Linux CI demonstrates default jail, denial of daemon credentials, bounded process resources, constrained egress and scoped socket.
- Required Elixir package and Aiur integration suites pass on current main.
- Executor records a real CLI/TUI host smoke; when unavailable to workspace, PR body carries exact `Post-deploy check:` steps and required operator/host.
- Operator-facing setup, supported hosts, failure behavior and break-glass documentation match shipped behavior.
- Tests must fail when the production behavior under test is reverted; perform the repository's required isolated revert check for every new test.

**At-merge gate:** focused package/Aiur suites and current CI pass; docs for any changed operator-facing surface ship in the same PR.

**Human/manual evidence:** Executor-owned check on a supported Linux host with bubblewrap: `Post-deploy check: From the Aiur repository root, run scripts/aiurdev with the normal configuration (no --test flags); dispatch a disposable ticket using the default jail; open its agent chat in the real TUI; ask the agent to create sandbox-smoke.txt in its assigned checkout and check whether $HOME/.aiur is readable; confirm the workspace write succeeds and the private path check is denied; then stop the worker and Aiur session (operator: Aiur Executor on a supported Linux host with bubblewrap).` Put this exact step under `## Local tests` in the PR body if the issue workspace cannot perform it. Do not claim the check ran in the workspace.

## Failure, security, migration, and accessibility cases

Fail closed on unsupported hosts and ensure error output never includes credential values.

## Surfaces

- Reads: worker launch identity and policy.
- Writes: Prove end-to-end default confinement and operational handoff behavior and focused tests.
- Contracts: Prove end-to-end default confinement and operational handoff contract.

## Sibling boundaries and open gates

The capstone owns integrated acceptance. Resolve G-01/G-02 where referenced; do not expand into deferred VM/model proxy work.
