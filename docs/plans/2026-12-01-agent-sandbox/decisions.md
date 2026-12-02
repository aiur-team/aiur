# Agent Sandbox — Decisions

| ID | Decision | Status | Rationale | Rejected alternative |
|---|---|---|---|---|
| DEC-001 | Bubblewrap is the default Linux tier around the complete worker process. | accepted | The issue records option A as the result of the 2026-11-16 spike. | Per-tool command wrappers leave shells, subprocesses and REPL children outside the boundary. |
| DEC-002 | Put portable contracts and host-specific policy construction in a standalone `AgentSandbox` package. | accepted | Projects can pin it without depending on Aiur, Phoenix or a host app. | Keeping the API inside Aiur prevents reuse and couples the isolation core to the daemon. |
| DEC-003 | `AgentSandbox.Launcher` exposes one argv-wrapping callback shared by policy backends and adapters. | accepted implementation contract | The issue names these three spawn paths and says later VM tier uses the same launcher. | Three unrelated launch APIs make policy drift likely. |
| DEC-004 | Linux bubblewrap and macOS Seatbelt are supported jail implementations; unsupported hosts fail closed. | accepted direction; host details need validation | This matches the issue's tier list and default/fail-closed requirement. | Silent `none` fallback makes the default claim false. |
| DEC-005 | Put cgroup/memory and timeout limits at the worker/build-gate process boundary. | accepted | The 2026-12-01 incident shows a worker command can consume host memory; limits need to contain descendants. | Limiting only a test command misses builds, shells and subprocesses. |
| DEC-006 | Defer microVM, model proxy and broader credential-broker features to #5703/#5953/#5702, except the narrow daemon socket required by the jail acceptance. | accepted | Explicit issue boundary. | Folding VM/proxy roadmap into the first jail release prevents a finite first delivery. |
| DEC-007 | The default jail lets model traffic reach only the exact HTTPS origins configured for the dispatched provider. The daemon validates them before the worker starts and denies every unknown origin. | accepted: operator decision `dec_1b71c285a245ec22` (2026-12-02) | Resolves G-02 without a fixed host list. | A fixed built-in host list goes stale and admits providers nobody configured. |
| DEC-008 | Jailed workers reach GitHub (`git push`, `gh`) only through a daemon-held broker. | accepted (Executor review, 2026-12-02) | AS-011 hides the agent-token along with `~/.aiur`, so the token must stay outside the sandbox. | Mounting the token file gives every worker the daemon's GitHub credential. |

## Open gates

- **G-01 — host support matrix:** Executor verifies minimum supported Linux/bubblewrap and macOS/Seatbelt versions from CI and supported deployment targets before dispatching platform-specific tickets. Ticket AS-008 owns recording the tested matrix; absence of a supported primitive fails closed.
- **G-02 — network allowlist (resolved by DEC-007):** AS-013 allows model traffic only to the exact configured HTTPS provider origins, validated before worker start. Everything else is denied by default, and its tests show an unconfigured origin is denied.
- **G-03 — resource defaults:** AS-006 selects conservative default memory and wall-clock caps from machine/build-gate limits and exposes test seams. Any operator-set config keys require docs in the same PR.
