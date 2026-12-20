# BO-01 · Recovering a result after the caller dies

A successful exit cannot establish delivery. On December 16, the [offline fixture](run-recovery.mts) recovered a zero exit code in all three scenarios. Only the attempt with the expected file passed verification. This exercises the [first run study](../studies/round-1-run.md#bo-01) with synthetic processes. BO-01’s independent readiness remains unchanged.

## Repeat the experiment

Run from the repository root on Linux with Node 24. The harness uses a fresh temporary directory per attempt. It starts its own caller and detached worker and sends SIGKILL only to its caller. It makes no provider, GitHub or daemon requests.

```sh
node docs/research/2026-12-15-aiur-v1-component-review/audit/run-recovery.mts
```

| When the caller dies | Output | Exit evidence recovered | Verified |
| --- | --- | --- | --- |
| Before the worker can finish | Expected file | Worker’s terminal marker reports 0 | Yes |
| Before the worker can finish | Missing file | Worker’s terminal marker reports 0 | No |
| After the worker exits, before the caller returns | Missing file | Worker’s marker and the caller’s OS exit observation agree on 0 | No |

Three consecutive runs reproduced every row on Node 24.22.3. The command fails on any unexpected result, including a missing marker after ten seconds.

## What the reader checks

1. Capture the attempt ID, worker PID and caller PID before killing the caller. In the first two cases, withhold permission to finish until the caller’s death is confirmed. In the third, wait for the caller to record the child’s exit.
2. Read the worker’s terminal file after the interruption. Match the original identity and verify the expected bytes independently. Reading the result twice must return identical evidence. A different attempt or worker must fail the match.
3. Overwrite the good file after completion. The unchanged receipt can no longer establish delivery. In disposable copies, accepting exit zero alone or forcing the missing-file case to deliver caused assertions to fail. The original passed on rerun.

## Implications for Aiur

The [dispatcher](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/dispatcher/launch.ex#L212-L219) launches an [issue-bound runner](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_runner.ex#L22-L41). Its [session resume logic](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_runner/session_resume.ex#L12-L38) looks up a local provider handle. The [event log](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_event_log.ex#L1-L40) records diagnostics. Neither a resumable conversation nor an exit event establishes that the requested artifact survived and passed acceptance.

The first two scenarios recover a self-reported exit marker. Only the third also observes the operating system’s exit result. The harness controls both processes and the verifier. It tests repeated reads. Duplicate launch prevention, side-effect deduplication, power loss, independent attestation and production cleanup remain open.

For a real provider, repeat these failure points with the same task and verification command. Let an independent observer retain termination evidence, bind the artifact digest to the attempt and recheck the bytes on retrieval. If native delegation already returns that evidence and enforces requested limits, retain it. Otherwise isolate the missing guarantee before adding a supervisor. No relative performance conclusion follows from these fixtures.
