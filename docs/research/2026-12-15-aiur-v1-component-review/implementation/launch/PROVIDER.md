# Who supplies the first runnable adapter?

**Decision before #9064.** Ask for an exact candidate name, version, exported entry, build source and independent method of finding the original attempt. Accept an existing adapter that passes. If no candidate qualifies, keep the live claim unverified. The consumer example can still reject unsafe results offline.

[Back to the pilot](PILOT.md) · [Agent Runner contract](../components/BO-01.md#interfaces) · [Required changes for shared work](../integration/COORDINATION.md#required-revisions-to-the-earlier-sketches)

## Who drives whom?

[Use a Claude lead with a scoped Claude or Codex helper](DELEGATION.md). Pin the V1 base in each checkout. Distinguish a review returned by a local job from a verified V1 recovery.

One agent asks another to do work. For example, a coding agent delegates a failing test to a second model in a specified checkout, follows its output and reads the result after reconnecting. The first agent chooses the task. The provider runs the worker. [Agent Runner](../components/BO-01.md) associates that delegation with one recoverable attempt. No Executor, ticket or shared chat is necessary. [Message Delivery](../components/BO-50.md) can route later messages to an existing session.

TypeScript is proposed for the Node package and its adapters. It gives callers a common representation for provider events, session IDs, cancellation and the distinction between an answer and a verified exit. It places no language requirement on either agent. A simple native handoff can skip the wrapper when it meets the caller's needs. Use a shell for a one-shot invocation. Consider a prebuilt Rust helper only for a demonstrated gap in local process control.

Suppose a connection drops before the caller receives a handle. A request that never arrived and an accepted request with a lost reply can look identical. A blind retry can duplicate work. Never retrying can leave the task unstarted. No language resolves that ambiguity. Look up the original key with the provider, use a documented idempotent submission or report uncertainty. A [bounded model check](../../../2026-12-17-reuse-options/probes/RUNNER.md) demonstrates why an empty lookup can precede acceptance. The [disconnect exercise](#smallest-discriminating-exercise) tests the actual route.

### Which layer needs native code?

Use one TypeScript adapter first. Ask [Capability Routing](../components/BO-20.md#interfaces) what this session may do in this checkout. An installed CLI or selected login cannot answer that alone. A read-only probe must start zero workers and send zero prompts. Recheck the binding at launch. A standalone caller can supply this evidence directly.

A Node CLI adapter can supervise a child without another backend language. [Node documents](https://nodejs.org/docs/latest-v24.x/api/child_process.html#subprocesskillsignal) that a Linux grandchild can survive a signal to its parent. [`killed`](https://nodejs.org/docs/latest-v24.x/api/child_process.html#subprocesskilled) records a sent signal. [Sandbox](../components/BO-13.md#interfaces) must establish whole-worker cleanup before releasing capacity. Test a child that leaves a helper running after parent exit, also after supervisor loss. Compare the provider's native job boundary, existing host isolation and direct Node supervision. Consider a prebuilt OS helper only for a reproduced gap on a supported platform. Require the same fixture to pass and measure startup, cleanup, size and maintenance cost. No helper can prove an unobserved remote stop.

### What a clock can tell us

V0 [reported a false stop](https://github.com/aiur-team/aiur/blob/b4872f6d2d0e684f9ab0938e29675510dc0898a2/src/lib/aiur/codex/liveness_probe.ex#L3-L24) when a read timed out under CPU pressure despite streaming activity. Running commands died with exit 137. Keep the [busy and silent controls](https://github.com/aiur-team/aiur/blob/b4872f6d2d0e684f9ab0938e29675510dc0898a2/src/test/aiur/codex/liveness_probe_test.exs#L50-L150). The old [provider example](https://github.com/aiur-team/aiur/blob/b4872f6d2d0e684f9ab0938e29675510dc0898a2/docs/spec/config-and-orchestration.md#L102-L104) and [shared schema](https://github.com/aiur-team/aiur/blob/b4872f6d2d0e684f9ab0938e29675510dc0898a2/src/lib/aiur/config/schema/agent.ex#L216-L221) even give different stall defaults. Choose no universal silence threshold.

Use a fake clock and the [same deadline](CLOUD.md#recovery) across disconnects. A healthy worker exceeds its estimate and finishes within the grant with one launch. A quiet worker with an uncertain outcome keeps its reservation. A chatty worker can hit the cap without progress. Stop admission then, request cancellation and wait for stop evidence. Compare verified delivery time, false stops, duplicate starts, lost work, unconfirmed exits and cost before proposing automatic extension. No current evidence justifies it.

## Why this needs a decision

The [runner sketch](../components/BO-01.md#interfaces) names `run`. The first three tickets own `reserveAttempt`, `openSession` and `recoverAttempt`. The fourth owns an example and its test. At the [integrated research baseline](https://github.com/aiur-team/aiur/tree/4cf2a691dd56aee978d338d999eb4eeb5a4a38ce) there is no standalone runner package at the proposed path. A consumer can compose reviewed exports, but cannot supply missing provider behavior or certify an adapter it just simulated.

### Pick one route

Check the [subscription path](CLOUD.md#subscription-only) first. A local agent, a remote machine and a managed task each need an independent lost-reply proof. Compare [empty session then first input](CLOUD.md#recovery) only for services that support it and only with separate permission. A command that sends new input cannot prove what happened to an old one.

Start from the [V0 provider inventory](PROVIDERS.md) and the caller's actual account and host. Try the installed route before adding software. Reuse the [Claude App Server](AIUR-CLAUDE.md) for headless Claude. Keep wire translation with its package and the attempt-to-session binding in BO-01. Prove the same failure boundaries on the selected route.

Only the selected route needs this test. Google Neon [#9354](https://github.com/aiur-team/aiur/issues/9354) uses OpenRouter and remains parked outside the pilot. The following example and day estimates compare a Codex option. They do not limit provider coverage or authorize a second implementation.

### One Codex candidate

The reviewed [Codex TypeScript SDK](https://github.com/openai/codex/blob/fc20a54317edd6c76c6c40687d05274c69691051/sdk/typescript/src/codex.ts#L23-L39) starts a thread object or reconstructs it from a known thread ID. In [streaming](https://github.com/openai/codex/blob/fc20a54317edd6c76c6c40687d05274c69691051/sdk/typescript/src/thread.ts#L66-L113), the client learns that ID from a `thread.started` event. The [process adapter](https://github.com/openai/codex/blob/fc20a54317edd6c76c6c40687d05274c69691051/sdk/typescript/src/exec.ts#L216-L237) builds a resume command and spawns a child. The [exit path](https://github.com/openai/codex/blob/fc20a54317edd6c76c6c40687d05274c69691051/sdk/typescript/src/exec.ts#L258-L301) waits for exit and can report a failure while the client is alive. Locally, `codex exec --help` on 0.172.0-alpha.2 described session resume and JSON events. The local CLI and the linked source are separately identified observations.

This establishes a typed event path to compare. It leaves an unanswered question if A disappears after acceptance but before it receives the ID. The reviewed methods do not demonstrate a lookup from the caller's pre-reserved key K to the one accepted launch and its exit. Starting another turn on the thread changes the experiment. Neither a recent session nor a matching prompt proves identity. This is a limit of the inspected path. Other provider interfaces may meet it.

### A saved thread can still lose a turn

V0 [Codex](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/codex/handshake.ex#L205-L227) and [Claude](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/claude/coding_agent.ex#L225-L254) send the work before receiving its turn ID. A thread identifies the conversation. It can contain several turns. Finding the conversation alone leaves the status of the last submission unresolved.

The [Codex fallback](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/codex/handshake.ex#L59-L82) can open a clean thread after a [resume timeout](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/codex/handshake_test.exs#L11-L16). That is useful for a new conversation. A fresh thread has no evidence about work accepted in the original one. This is a risk in reusing the fallback, with no claim that V0 actually duplicated this job.

Extend the existing [recovery check](../components/BO-01.md#v1-01-c) and [independent caller](../components/BO-01.md#v1-01-d). Use a fake provider with retries off and no guaranteed deduplication.

| Cut | What the test exposes | Required observation |
| --- | --- | --- |
| Save the session, submit once, lose the accepted turn ID | Resume times out. The fallback opens a different empty thread. | Preserve the original key, session reference, deadline and reservation. Zero additional work submissions on either thread. |
| Reconnect with permission to read status | The original provider reveals the delayed turn for this key. | Count one confirmed start. A status-only reader receives no output bytes. If correlation is unavailable, stay uncertain. |
| Read the result from a clean authorized caller | The provider exposes the original turn, exit and report. | Check the subject revision, report digest and exit independently. A successful exit on another turn cannot satisfy this attempt. |

The [bounded replay](../../../2026-12-17-reuse-options/probes/RUNNER.md) checks retry rules for a single logical submission. It does not model provider thread identity. Record this separate fixture before crediting a live route with recovery.

### Can a Codex message identify one start?

**Use the ID to find a candidate. Keep retries off.** In the offline schema from `codex-cli 0.172.0-alpha.2`, `turn/start` accepts an optional `clientUserMessageId`. A `thread/read` with `includeTurns` can return a user message's nullable `clientId`. Check for full items. A summary can omit the input.

Separate source check at `8eb11e41` — the app server [passes the ID into the input](https://github.com/openai/codex/blob/8eb11e410dab255ba2cb9ab4545b73e4805a3e1a/codex-rs/app-server/src/request_processors/turn_processor.rs#L806-L813). A response can identify [a new turn or an existing turn that received more input](https://github.com/openai/codex/blob/8eb11e410dab255ba2cb9ab4545b73e4805a3e1a/codex-rs/app-server/src/request_processors/turn_processor.rs#L875-L890). In a [counterexample](https://github.com/openai/codex/blob/8eb11e410dab255ba2cb9ab4545b73e4805a3e1a/codex-rs/core/src/session/turn_input_tests.rs#L1449-L1480), two inputs with the same text and client ID get distinct item IDs within one active turn. The [event test](https://github.com/openai/codex/blob/8eb11e410dab255ba2cb9ab4545b73e4805a3e1a/codex-rs/app-server/tests/suite/v2/turn_start.rs#L1263-L1295) and [history test](https://github.com/openai/codex/blob/8eb11e410dab255ba2cb9ab4545b73e4805a3e1a/codex-rs/app-server/tests/suite/v2/thread_read.rs#L2599-L2610) exercise separate observations. Neither demonstrates recovery after losing a start reply.

For [#9064](https://github.com/aiur-team/aiur/issues/9064), bind the reservation to a fresh, exclusive, durable thread and an opaque input label **before** submitting. After a lost reply, let an independent reader check the first input, its turn and the original scope. A later addition, duplicate, incomplete history or unavailable store leaves the attempt uncertain. Do not resubmit. Require independent exit and output checks even after a unique match. Host loss requires evidence outside that host. This live exercise remains on hold.

## Smallest discriminating exercise

1. Before submission, give the independent observer K, intent, T, target, scope and deadline, without secrets. Implement the control with an existing native route if possible. Keep any adapter-specific identifiers inside that adapter.
2. Inject loss at three boundaries. Between reservation and submission require zero confirmed starts until authoritative evidence arrives. After provider acceptance but before a local receipt, recover the original launch from independent evidence or surface uncertainty and stop. After output but before exit, retain the answer and continue to withhold verified success.
3. Start reader B with no copy of A’s client state. Read twice. Check a single accepted worker, terminal evidence, deadline enforcement and the independently verified artifact. A second **reader** is expected. A second **worker** is a failure. Replay cancellation with an unresponsive child. Check termination separately from receipt of the cancel request.
4. Log the exact provider build, caller and observer storage assumptions, pack digest, launch count, observed exits, missing evidence and recovery time. A local file that survives a client restart proves only local recovery. Host loss needs the independent authority in the coordinated replay.

| Result | Decision and owner |
| --- | --- |
| Native path proves the agreed scope | Use it. Save the call and verification recipe. Do not add a provider SDK. |
| Only event decoding or cleanup is missing | Try the optional SDK against the identical exercise. Include startup and dependency cost. Prefer the native path on a tie. |
| Identity or terminal evidence cannot survive client loss | Check for an existing independent owner first. An opaque SDK wrapper cannot create evidence the provider never exposes. |
| Only simulations pass | Record the passing fixture and missing live case separately. Continue unrelated local work. No self-build on this route. |

**Child result check for [#9064](https://github.com/aiur-team/aiur/issues/9064).** In a [queued child](../integration/NANOCODE.md#what-the-parent-can-observe) fixture, withhold capacity. A start report alone leaves the actual start unconfirmed. Release capacity, then lose the accepted turn’s reply. A fresh reader must identify the original turn or report uncertainty without another submission. Check the output independently even if the answer fits its schema. Live qualification remains on hold.

## Conditional scope correction

If a named caller still needs launch after a failed control, **propose one correction to BO-01**. Check open work first. If no existing adapter owns it, the smallest additional outcome is to bind one local native provider to the three reviewed exports. Proposed owner file `components/group-runner/src/run.ts` with `run` and its adjacent test. Inputs are the existing scoped reservation, prepared payload, deadline and selected provider. Outputs are the original attempt, monotonic events and independently attributable terminal evidence or a typed refusal. Keep a second adapter, package publishing, coordination service and new public flags out.

This proposed action would follow B and C and precede D’s live proof. It is **outside** the current 285 tickets and their permitted paths. If adopted, the owner updates the graph, ticket, scope and dependency receipt together, then rechecks the original losing case. Do not hide the change in a test, temporary manifest or consumer. A helper that still cannot identify an accepted worker after loss must preserve uncertainty. It cannot discharge the test. Decline the provider for that scope if the guarantee is unattainable.

The original review used no paid call, real provider launch, release, assignment or new issue. The December 28 follow-up inspected public source and generated the schema offline.
