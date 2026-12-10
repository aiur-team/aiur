# Agent Sandbox — Requirements and evidence

**Feature:** `agent-sandbox` — Confine workers by default, as a reusable package  
**Ticket prefix:** `AS`  
**Plan version:** 1  
**Planning branch:** `aiur/8047-agent-sandbox-confine-workers`  
**Researched commit:** `aa6db13097b1f0c983545675249350d48f3312ba` (2026-12-01)  
**Approval:** not yet approved; no GitHub promotion requested or performed.

## Authority and permissions

- Source precedence: explicit issue decisions and acceptance criteria; this requirements record; implementation notes refreshed at the researched commit; live tracker/runtime state queried by the later Executor.
- Commit/push permission: not stated; planning files are local draft artifacts only.
- GitHub ticket-promotion permission: not granted. The Executor owns creation and queue placement.
- Boundary: planning only. This pack does not deliver sandbox implementation or mark issue #8047 complete.

## Problem and finite boundary

Aiur workers execute under the daemon user's identity and can reach credentials and host resources. A real test command consumed 19 GB RSS in 19 minutes, exhausting host memory. The accepted direction is a reusable, host-independent Elixir package and a Linux bubblewrap jail around whole workers by default, with macOS Seatbelt, fail-closed behavior, and a later VM tier behind the same launcher contract.

The later implementation run ends when supported local worker spawn paths are jailed by default, daemon-originated Git and agent environment are hardened, credential and identity reach is closed, and bounded resources/egress are enforced with automated evidence. Unsupported host/platform combinations must fail closed with an operator-actionable reason. A manual host smoke is owned by the Executor and recorded as a post-deploy check if the worker workspace cannot perform it.

## Requirements

| ID | Requirement | Disposition |
|---|---|---|
| ASR-001 | `packages/elixir/agent_sandbox` is a standalone `:agent_sandbox` package with no Aiur/Phoenix/host-app dependency, registered as `agent-sandbox-core`, usable by another project pinned to a commit with sparse checkout, and shipped with an isolation check and standalone CI. | AS-001 |
| ASR-002 | Host Git operations against agent-written checkouts use hardened config: no fsmonitor or hooks and no `protocol.file`. | AS-002 |
| ASR-003 | Agent process environments are allowlisted; daemon secrets, credentials, SSH agent sockets, dashboard credentials, cookies and tokens are absent unless explicitly passed through a narrow broker contract. | AS-003 |
| ASR-004 | The Claude REPL hook endpoint requires a per-agent bearer token and rejects missing, malformed and incorrect credentials. | AS-004 |
| ASR-005 | Review-thread actions authorize only the agent's own PR using server-side ticket/PR identity. | AS-005 |
| ASR-006 | Per-agent work and build processes have memory and wall-clock limits; overruns terminate the process tree and report a bounded failure. | AS-006 |
| ASR-007 | Ticket-branch scripts do not execute as host-workspace hooks. | AS-007 |
| ASR-008 | A shared launcher contract wraps argv for local ports, SSH remote commands and REPL tmux panes. Linux uses bubblewrap; macOS uses Seatbelt; unsupported/missing jail support fails closed. | AS-008, AS-009, AS-010 |
| ASR-009 | Jail profiles hide `~/.aiur`, daemon cookie, token files and other profiles; only the dispatched model profile is mounted. | AS-011 |
| ASR-010 | Merge authorization is decided in the daemon from server-side identity, not agent-writable environment or branch files. | AS-012 |
| ASR-011 | Egress is denied by default through a proxy boundary; the worker receives only a narrow daemon socket. | AS-013 |
| ASR-012 | Shared caches are read-only in the jail and writes land in per-sandbox overlays. | AS-014 |
| ASR-013 | Executor uses an `executor`-scoped HTTP token; the BEAM cookie remains operator break-glass only. | AS-015 |
| ASR-014 | The later VM tier can be added behind the same launcher contract; microVM implementation is deferred to #5703/#5953, model proxy to #5702. | Deferred with explicit external references |

## Implementation phases

These product phases preserve the issue's order; graph `phase_hint` values in `build-order.json` are topological waves within those phases, not replacements for them.

- **Phase 0 — standalone and boundary hardening:** AS-001 through AS-007.
- **Phase 1 — jail foundation and default spawn wiring:** AS-008 through AS-011.
- **Phase 2 — daemon identity, egress, cache and Executor boundaries:** AS-012 through AS-015, followed by capstone AS-016.
- **Deferred Phase 3:** VM tier (#5703/#5953) and model proxy (#5702).

## Settled decisions

- **DEC-001 — Linux jail:** bubblewrap around the whole agent is the default Linux isolation tier (accepted in the 2026-11-16 spike and reiterated in #8047).
- **DEC-002 — reusable boundary:** the isolation core is a standalone pinned Elixir package, not Aiur-specific code.
- **DEC-003 — future tier:** `vm` is a later optional tier behind the common launcher, not a prerequisite for the jail.
- **DEC-004 — fail closed:** if a configured isolation tier is unavailable, worker launch is refused rather than silently downgraded.

## Evidence

- Issue #8047 description and acceptance order, captured in this run; issue URL: https://github.com/aiur-team/aiur/issues/8047.
- Issue comment dated 2026-12-01: worker test command reached 19 GB RSS in 19 minutes; evidence is preserved as rationale for hard process limits. It is not a performance claim by this plan.
- Repository snapshot `aa6db13097b1f0c983545675249350d48f3312ba`; implementation pointers in ticket drafts are refreshable against this commit.
- The referenced 2026-11-16 spike artifact was not present in the workspace; DEC-001 through DEC-004 are grounded in the accepted issue text, not reconstructed spike notes.

## Deferred findings ledger

Empty at plan approval. During execution, acceptance blockers return to their owning ticket; review findings return to that ticket; unrelated improvements are recorded here for Executor triage. Do not grow scope without changing plan version and approval.
