# Recover a Codex turn offline

Can a new client recover a result when the first client loses the start reply? This exercise uses an installed App Server, the [same caller](./delegate.mts) and a scripted service on loopback. No login, live model or provider spend is needed.

From a trusted V1 checkout with Node 24, npm, [the pinned TypeScript toolchain](../../../TESTING.md#check-the-changed-components) and an eligible `codex` on PATH (`0.172.0-alpha.2` or `0.180.0`), run the example.

```sh
node components/group-runner/examples/native.test.mts --offline
```

Ordinary CI runs the fixture tests without launching Codex. The explicit flag runs the installed client. The version check pins the experimental dynamic tools and legacy history format. A version match only permits the experiment. Check all three rows on the intended host before considering a [supervised trial](./SUPERVISED.md). Other versions stop before the exercise. Use a disposable environment with loopback and no provider access. The example packs and installs just Runner in a private temporary project. It never reads your Codex profile. It removes the project on normal exit or a handled failure.

## Check the offline tool declarations

Each request must declare exactly one `run_trim` function and one `write_report` function. The responder also accepts one optional question declaration. Version `0.172.0-alpha.2` declares `request_user_input` as a function. Version `0.180.0` places that same function alone in the `message_user` namespace. Both forms together, extra tools, nested namespaces and malformed declarations fail the exercise.

The responder checks names, types and membership. It ignores the contents of parameter schemas. The scripted turn calls only `run_trim` and `write_report`, then sends its fixed final message. It never asks a question or runs supplied commands.

## Read the three results

Each row identifies the CLI version and synthetic source digest, with elapsed time for the writer and both readers. Each row must show one submission, one observed writer exit and two independent reads. A second submission, a different turn, an unexpected tool or any responder request from a reader fails the exercise.

| Scenario | Expected native status | Host actions | Publication | Caller result |
| --- | --- | ---: | ---: | --- |
| Finished | Completed | 2 | 1 | Verified |
| Cancelled | Interrupted | 0 | 0 | Unverified |
| Deadline | Interrupted | 0 | 0 | Unverified |

1. **Start.** One fresh thread receives the fixed task. The transport drops the successful `turn/start` reply before Runner sees it. The original App Server stays up to finish or receive `turn/interrupt`. Each turn has a timer from dispatch. Expiry interrupts the known turn even if the request is still pending. An unknown turn or a missing acknowledgement after three seconds stops the isolated process and fails the check.
2. **Observe.** The host runs one fixed failing test and accepts only its exact report. The subject must fail. The writer must exit cleanly. No command from a response is executed. The host saves the attempt, turn, exit, deadline and publication evidence separately from the native history.
3. **Recover.** Each new client starts its own App Server, opens the original attempt store read-only and calls `thread/read`. The caller checks the report bytes and unchanged source. For completion and cancellation, require the original terminal receipt, attempt and exit. Only completion has an answer. A wrong client or partial turn must lose that receipt. A writer exiting past its deadline instead returns an uncertain lookup. It cannot prove recovery. Removing the exit or output digest separately leaves the completed turn without a verified outcome.

**Observed limit.** The completed turn returned zero dynamic tool items in full history even though the host handled two calls. Keep the independent observation. A thread or final answer alone cannot establish that the work happened.

The grant, model replies, allowance and workspace are fixtures. This checks a lost acknowledgement with an intact observer. Process loss mid-write, shared accounts, provider billing and live execution still need separate evidence. [Runner acceptance](https://github.com/aiur-team/aiur/issues/9064) stays open.
