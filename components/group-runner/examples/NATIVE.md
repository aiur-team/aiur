# Recover a Codex turn offline

Can a new client recover a result whether the first client receives or loses the start reply? This exercise uses an installed App Server, the [same caller](./delegate.mts) and a scripted service on loopback. No login, live model or provider spend is needed.

You need a trusted V1 checkout with Node 24, npm, [the pinned TypeScript toolchain](../../../TESTING.md#check-the-changed-components) and an installed native Codex executable, version `0.172.0-alpha.2` or `0.180.0`.

## Select the client before the first command

Asking a launcher for its version already runs it. Some launchers download packages first. So never start with `codex --version`. Prepare the host in this order.

1. **Close the network.** Use a disposable environment with an empty home, loopback only and no credentials. The example does not create this boundary.
2. **Find the native program without running it.** It is the platform binary, not the `codex` command, a shim or `bin/codex.js`. In the npm package it is under `vendor/<target>/bin/codex` in the platform package.
3. **Compare its SHA-256 with the digest you approved** when you reviewed the installation, using `sha256sum` or `shasum -a 256`. A digest taken now from an unreviewed file only names that file. It does not make it trusted.
4. **Keep the file unchanged.** Mount it read-only, or let another account own the file and its folders, for the whole exercise.

```sh
export AIUR_CODEX_EXECUTABLE='/absolute/resolved/path/to/native/codex'
export AIUR_CODEX_SHA256='<approved 64-character lowercase digest>'
node components/group-runner/examples/native.test.mts --offline
```

The example has no default and never looks for Codex on PATH. It checks the path, file type and digest again before the version step, the writer and each reader. A missing setting, a relative or linked path, a script, a file that cannot run or different bytes stop with `approved native Codex executable required` before Codex starts. The selection and the version are checked before anything is compiled or installed.

This check reads the file and then starts it by path. It cannot detect a replacement between those two steps, and it does not cover libraries or helper programs beside the executable. The unchanged, trusted host covers both.

Ordinary CI installs the local Runner package in a clean project, imports the copied client
and reads back a saved decision without launching Codex. The explicit flag runs the installed client. The version check pins the experimental dynamic tools and legacy history format. A version match only permits the experiment. Check all four rows on the intended host before considering a [supervised trial](./SUPERVISED.md). Other versions stop before the exercise. The example packs and installs just Runner in a private temporary project. It never reads your Codex profile. It removes the project on normal exit or a handled failure.

The writer uses the [transactional session store](./README.md#share-a-session-between-processes)
on the same private database as admission. The recovery process opens a separate read-only
connection in `observe` mode. Missing history stops the check. It never creates a replacement table.

## Distinguish a delivered reply from a lost one

Run both paths with the same installed client and fixed task. The writer keeps a private copy of the native result. It checks the [first-turn reply contract](./README.md#what-the-start-promise-means) independently of Runner. Both IDs must match the first `turn/started` event on the original thread. The event and reply can arrive in either order. A mismatch prevents saving proof.

- **Delivered** forwards the original result unchanged. Before closing the writer, a separate read-only SQLite connection must see the committed turn on the exact attempt and thread. Each fresh reader repeats that check.
- **Finished, cancelled and deadline** drop the reply before Runner sees it. Only the exercise keeps the private copy. The [supervised trial](./SUPERVISED.md) still uses the finished case alone.

Both routes require recovery. Acknowledgement alone never proves completion. Readers receive the independent observation and have no access to the raw reply.

## Check the offline tool declarations

Each request must declare exactly one `run_trim` function and one `write_report` function. The responder also accepts one optional question declaration. Version `0.172.0-alpha.2` declares `request_user_input` as a function. Version `0.180.0` places that same function alone in the `message_user` namespace. Both forms together, extra tools, nested namespaces and malformed declarations fail the exercise.

The responder checks names, types and membership. It ignores the contents of parameter schemas. The scripted turn calls only `run_trim` and `write_report`, then sends its fixed final message. It never asks a question or runs supplied commands.

## Read the four results

Each row identifies the CLI version and synthetic source digest, with elapsed time for the writer and both readers. Each row requires one submission, one attempt, one observed writer exit and two independent reads. A second submission, a different turn, an unexpected tool or any responder request from a reader fails the exercise.

| Scenario | Expected native status | Host actions | Publication | Caller result |
| --- | --- | ---: | ---: | --- |
| Finished | Completed | 2 | 1 | Verified |
| Cancelled | Interrupted | 0 | 0 | Unverified |
| Deadline | Interrupted | 0 | 0 | Unverified |
| Delivered | Completed | 2 | 1 | Verified |

1. **Start.** One fresh thread receives the fixed task. The original App Server stays up to finish or receive `turn/interrupt`. Each turn has a timer from dispatch. Expiry interrupts the known turn even if the request is still pending. An unknown turn or a missing acknowledgement after three seconds stops the isolated process and fails the check.
2. **Observe.** The host runs one fixed failing test and accepts only its exact report. The subject must fail. The writer must exit cleanly. No command from a response is executed. The host saves the attempt, turn, exit, deadline and publication evidence separately from the native history.
3. **Recover.** Each new client starts its own App Server without submission rights, opens the original attempt store read-only and calls `thread/read` once. The caller checks the report bytes and unchanged source. For completion and cancellation, require the original terminal receipt, attempt and exit. Only completion has an answer. A wrong client or partial turn must lose that receipt. A writer exiting past its deadline instead returns an uncertain lookup. It cannot prove recovery. Removing the exit or output digest separately leaves the completed turn without a verified outcome.

**Compare the completed rows.** Each must show three synthetic exchanges, two host actions and the same report digest. In the delivered row require `savedTurn: true` and `attempts: 1`. Each reader also checks copies of its single read without another App Server or responder call. Even with the same final answer, changing the original text, removing the caller's observation or substituting another turn ID consistently in both history and observation must fail. Expect `wrongInputRefused`, `missingObserverRefused` and `wrongTurnRefused` each to be 1.

The offline exercise removes its temporary store even on failure. In a [supervised trial](./SUPERVISED.md), keep the reservation and reconcile without retrying.

**Observed limit.** The completed turn returned zero dynamic tool items in full history even though the host handled two calls. Keep the independent observation. A thread or final answer alone cannot establish that the work happened.

The grant, model replies, allowance and workspace are fixtures. This checks both delivery paths with an intact observer. Process loss mid-write, shared accounts, provider billing and live execution still need separate evidence. [Runner acceptance](https://github.com/aiur-team/aiur/issues/9064) stays open.
