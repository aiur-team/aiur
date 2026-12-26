# What can the first two packages expose?

**V1 design only.** The [catalog](../integration/interfaces.json) names a proposed operation and a packet that exercises it. The [work graph](../graph.json) assigns a file and symbol. A consumer can exercise an operation without owning its implementation. Check the effective scope with `node docs/v1.mts 9064` or the relevant issue number. The [path rule](../tools/graph.mts) permits an adjacent test for each source or example below. The existing test in #9119 gets no additional file.

## Agent Runner

[BO-01](../components/BO-01.md#interfaces) · Paths relative to `components/group-runner/`. B and C each need A. D needs both.

A person or another agent supplies the prompt. An authorized caller supplies the workspace, provider, tools, limits and any role. No factory or ticket is needed to delegate one task.

| Direction | What crosses the boundary |
| --- | --- |
| Caller to Runner | Start once. Reconnect by key and cursor to catch up on that same run. Request cancellation within the current grant and confirm the worker actually stopped. |
| Runner to caller | Report ordered progress events. Incoming messages use optional [Message Delivery](../components/BO-50.md). Reconnecting never sends another prompt. |
| Agent in workspace | Carry out the task, for example run a test and write the permitted report. Keep files where the work occurred. Access to status alone grants no file access. |
| End of run | Record the output reference or digest, any written summary and the exit status separately. An answer can arrive before exit. An exit alone proves neither the expected change nor verification. |

For a reviewer, the proposed `agent.resolveRole` check can show which instructions and tools the role requires and what is missing. It grants no powers. Only the actual session can confirm which instructions it received and which tools it can use.

| Proposed surface or step | Actual assignment in the plan | Smallest check and limit |
| --- | --- | --- |
| Reserve before launch | [A · #9061](../components/BO-01.md#v1-01-a) · `src/attempt.ts` → `reserveAttempt` | Repeat one key and intent. Expect one reservation, zero launches. Changed intent conflicts. |
| `openSession` provider binding | [B · #9062](../components/BO-01.md#v1-01-b) · `src/session.ts` → `openSession` | A fake session missing a required tool receives zero turns. Require current receipts before each prompt. |
| Profiled worker | [B · #9613](DELEGATION.md#profiled-worker) · `src/profile.ts` → `runProfiledTurn` | Load the approved role and required skill graph before a ticket. Withhold a required child and require zero turns. |
| `agent.resolveRole` preview | B checks the supplied role. No independent export is assigned. | Preview missing tools without opening a session. A preview cannot attest delivery or grant access. |
| Recover the original attempt | [C · #9063](../components/BO-01.md#v1-01-c) · `src/recovery.ts` → `recoverAttempt` | After cursor 4, return 5 once for events 4, 5, 5. Lost authority returns `uncertain` without relaunch. |
| `agent.run` public operation ID · `aiur agent run` | [D · #9064](../components/BO-01.md#v1-01-d) · `examples/delegate.mts` → `reproduceFailure` · example only | From outside the package, recover the same attempt after disconnect. Count one launch. Exit zero with a missing output fails verification. |

`run` is a hypothetical native adapter export. None of A–D owns it. D may compose reviewed exports. If a named adapter cannot support the caller, follow the [conditional correction](PROVIDER.md#conditional-scope-correction). Keep live recovery unverified while only fixtures pass.

## Request

[BO-15](../components/BO-15.md#interfaces) · Paths relative to `components/request/`. Start with A and B. C needs A. D needs B, C and [V1-04-D](../components/BO-04.md#v1-04-d).

| Proposed surface | Actual assignment in the plan | Smallest check and limit |
| --- | --- | --- |
| `request.open` · `aiur request open` | [A · #9116](../components/BO-15.md#v1-15-a) · `request-service/open.ts` → `request.open` | An agent with `request:open` repeats the same revision and key. Expect one notification intent. |
| `request.respond` · `aiur request respond` | [B · #9117](../components/BO-15.md#v1-15-b) · `request-service/respond.ts` → `request.respond` | Check `request:respond` and the user or delegated Executor at commit. An identical authorized retry returns the same Command receipt. |
| `request.read` · `aiur request show` | A requires scoped readback. [D exercises recovery](../integration/reviews/14-26.md#v1-15-d). No separate export assigned. | Before a reply, show the required effect and designated responder within scope. After host loss, recover the actual signer, choice, revision and evidence digest without resubmitting. Credit a submission only for matching actor, key, revision and payload. |
| `request.list` · `aiur request list` | [A checks discovery](../integration/reviews/14-26.md#v1-15-a). No separate export assigned. | With no IDs, page through two unresolved P references one at a time. Exclude Q and resolved items. Report gaps. |
| `renderRequest` view | [C · #9118](../components/BO-15.md#v1-15-c) · `request-widget/card.ts` → `renderRequest` | Inject the service client. Preview, notes and stale evidence produce zero submissions. Only explicit confirmation delegates a response. |
| Host reconciliation | [D · #9119](../components/BO-15.md#v1-15-d) · `test/request-host.test.ts` → `resumeReview` · test only | Fake CLI and HTTP ports lose the widget reply. Retry through the CLI after restart and recover one receipt. |

## Where clients stop

[Host rules](../integration/INTERFACES.md#what-parity-means) put validation in BO-04 declarations, typed bindings in BO-44 and selected commands in BO-45. Optional BO-46 [write examples](../integration/INTERFACES.md#four-library-examples) use `POST /requests` and `POST /requests/{id}/commands`. BO-48 can mount the widget. Neither package enters the MCP pilot. These examples assign no production routes, global commands or dashboard actions to the eight units.

**If a real caller lacks an entry**, check existing exports, active claims and PRs first. Record one failing direct call, such as an authorized inbox listing its second page. [Request the smallest scope correction](../requirements.md#when-a-prerequisite-is-missing) in the owning package for precisely that binding and test. Confirm the reviewed scope before editing. Verify it directly and through the caller. Pause only the dependent handoff. Keep fixtures usable and report the unproven behavior separately.
