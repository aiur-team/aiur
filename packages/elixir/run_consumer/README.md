# Run a ticket in a standalone Mix project

This example depends on the two sibling Mix libraries, `aiur_agent_runner` and
`aiur_orchestration`. It applies the same ticket-state dispatch gate as Aiur,
then starts a backend session, runs a prompt, and stops the session. The test
backend uses no external service. Run the example with Elixir 1.19 and OTP 28.

```sh
mix deps.get
mix test
```

From the Aiur checkout, run `scripts/check-run-consumer.sh` to repeat CI's
check on the committed source. The script archives just the two libraries and
this example into a temporary directory before compiling and testing.

## Import blockers and their boundaries

| Blocker from the [U8 report](../../../docs/research/2026-12-02-u8-acceptance.md) | Standalone implementation |
| --- | --- |
| Single-app compilation | Both libraries compile as independent Mix path dependencies with no third-party dependencies. Aiur imports the same modules. |
| Process and session ownership | `Aiur.AgentRunner.Session.run/3` starts the session, runs the supplied work in the calling process, and invokes cleanup after a successful start. The host supplies the backend, workspace, resume options, task supervision and transcript handling. In Aiur, the workspace guardian still owns containment and cleanup proof. |
| Boot ordering and orchestration state | `Aiur.Orchestrator.DispatchPolicy.IssueStates.dispatch_decision/3` accepts the current ticket state and normalized active and terminal sets as values. It starts no services. The Aiur host supplies tracker reads, dependency and capacity checks, leases, retries and dispatch task ownership. |

These imports cover the runner's session lifecycle and orchestration's
state-based dispatch policy. Full daemon workflows still run through
`Aiur.AgentRunner` and `Aiur.Orchestrator`.
