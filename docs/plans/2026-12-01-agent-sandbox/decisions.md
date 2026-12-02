# Agent Sandbox — Decisions

| ID | Decision | Status | Rationale | Rejected alternative |
|---|---|---|---|---|
| DEC-001 | Bubblewrap is the default Linux tier around the complete worker process. | accepted | The issue records option A as the result of the 2026-11-16 spike. | Per-tool command wrappers leave shells, subprocesses and REPL children outside the boundary. |
| DEC-002 | Put portable contracts and host-specific policy construction in a standalone `AgentSandbox` package. | accepted | Projects can pin it without depending on Aiur, Phoenix or a host app. | Keeping the API inside Aiur prevents reuse and couples the isolation core to the daemon. |
| DEC-003 | `AgentSandbox.Launcher` exposes one argv-wrapping callback shared by policy backends and adapters. | accepted implementation contract | The issue names these three spawn paths and says later VM tier uses the same launcher. | Three unrelated launch APIs make policy drift likely. |
| DEC-004 | Linux bubblewrap and macOS Seatbelt are supported jail implementations; unsupported hosts fail closed. | accepted direction; host details need validation | This matches the issue's tier list and default/fail-closed requirement. | Silent `none` fallback makes the default claim false. |
| DEC-005 | Put cgroup/memory and timeout limits at the worker/build-gate process boundary. | accepted | The 2026-12-01 incident shows a worker command can consume host memory; limits need to contain descendants. | Limiting only a test command misses builds, shells and subprocesses. |
| DEC-006 | Defer microVM, model proxy and broader credential-broker features to #5703/#5953/#5702, except the narrow daemon socket required by the jail acceptance. | accepted | Explicit issue boundary. | Folding VM/proxy roadmap into the first jail release prevents a finite first delivery. |

## Open gates

- **G-01 — host support matrix:** Executor verifies minimum supported Linux/bubblewrap and macOS/Seatbelt versions from CI and supported deployment targets before dispatching platform-specific tickets. Ticket AS-008 owns recording the tested matrix; absence of a supported primitive fails closed.
- **G-02 — network allowlist:** ticket AS-013 defines required model/provider endpoints from the configured worker types and tests deny-by-default. Unknown provider traffic remains denied; expanding the allowlist is a reviewable security decision within the ticket's explicit acceptance, not a silent fallback.
- **G-03 — resource defaults:** AS-006 selects conservative default memory and wall-clock caps from machine/build-gate limits and exposes test seams. Any operator-set config keys require docs in the same PR.
