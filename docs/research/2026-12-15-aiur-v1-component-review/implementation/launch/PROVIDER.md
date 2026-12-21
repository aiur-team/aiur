# Who supplies the first runnable adapter?

**Decision before #9064.** Ask for an exact candidate name, version, exported entry, build source and independent method of finding the original attempt. Accept an existing adapter that passes. If no candidate qualifies, keep the live claim unverified. The consumer example can still reject unsafe results offline.

[Back to the pilot](PILOT.md) · [Agent Runner contract](../components/BO-01.md#interfaces) · [Required changes for shared work](../integration/COORDINATION.md#required-revisions-to-the-earlier-sketches)

## Who drives whom?

[Use a Claude lead with a scoped Claude or Codex helper](DELEGATION.md). Pin the V1 base in each checkout. Distinguish a review returned by a local job from a verified V1 recovery.

One agent asks another to do work. For example, a coding agent delegates a failing test to a second model in a specified checkout, follows its output and reads the result after reconnecting. The first agent chooses the task. The provider runs the worker. [Agent Runner](../components/BO-01.md) associates that delegation with one recoverable attempt. No Executor, ticket or shared chat is necessary. [Message Delivery](../components/BO-50.md) can route later messages to an existing session.

TypeScript is proposed for the Node package and its adapters. It gives callers a common representation for provider events, session IDs, cancellation and the distinction between an answer and a verified exit. It places no language requirement on either agent. A simple native handoff can skip the wrapper when it meets the caller's needs. Use a shell for a one-shot invocation. Consider a prebuilt Rust helper only for a demonstrated gap in local process control.

Suppose a connection drops before the caller receives a handle. A request that never arrived and an accepted request with a lost reply can look identical. A blind retry can duplicate work. Never retrying can leave the task unstarted. No language resolves that ambiguity. Look up the original key with the provider, use a documented idempotent submission or report uncertainty. A [bounded model check](../../../2026-12-17-reuse-options/probes/RUNNER.md) demonstrates why an empty lookup can precede acceptance. The [disconnect exercise](#smallest-discriminating-exercise) tests the actual route.

## Why this needs a decision

The [runner sketch](../components/BO-01.md#interfaces) names `run`. The first three tickets own `reserveAttempt`, `openSession` and `recoverAttempt`. The fourth owns an example and its test. At the [integrated research baseline](https://github.com/aiur-team/aiur/tree/4cf2a691dd56aee978d338d999eb4eeb5a4a38ce) there is no standalone runner package at the proposed path. A consumer can compose reviewed exports, but cannot supply missing provider behavior or certify an adapter it just simulated.

### Pick one route

Check the [subscription path](CLOUD.md#subscription-only) first. A local agent, a remote machine and a managed task each need an independent lost-reply proof. Compare [empty session then first input](CLOUD.md#recovery) only for services that support it and only with separate permission. A command that sends new input cannot prove what happened to an old one.

Start from the [V0 provider inventory](PROVIDERS.md) and the caller's actual account and host. Try the installed route before adding software. Reuse the [Claude App Server](AIUR-CLAUDE.md) for headless Claude. Keep wire translation with its package and the attempt-to-session binding in BO-01. Prove the same failure boundaries on the selected route.

Only the selected route needs this test. Google Neon [#9354](https://github.com/aiur-team/aiur/issues/9354) uses OpenRouter and remains parked outside the pilot. The following example and day estimates compare a Codex option. They do not limit provider coverage or authorize a second implementation.

### One Codex candidate

The reviewed [Codex TypeScript SDK](https://github.com/openai/codex/blob/fc20a54317edd6c76c6c40687d05274c69691051/sdk/typescript/src/codex.ts#L23-L39) starts a thread object or reconstructs it from a known thread ID. In [streaming](https://github.com/openai/codex/blob/fc20a54317edd6c76c6c40687d05274c69691051/sdk/typescript/src/thread.ts#L66-L113), the client learns that ID from a `thread.started` event. The [process adapter](https://github.com/openai/codex/blob/fc20a54317edd6c76c6c40687d05274c69691051/sdk/typescript/src/exec.ts#L216-L237) builds a resume command and spawns a child. The [exit path](https://github.com/openai/codex/blob/fc20a54317edd6c76c6c40687d05274c69691051/sdk/typescript/src/exec.ts#L258-L301) waits for exit and can report a failure while the client is alive. Locally, `codex exec --help` on 0.172.0-alpha.2 described session resume and JSON events. The local CLI and the linked source are separately identified observations.

This establishes a typed event path to compare. It leaves an unanswered question if A disappears after acceptance but before it receives the ID. The reviewed methods do not demonstrate a lookup from the caller's pre-reserved key K to the one accepted launch and its exit. Starting another turn on the thread changes the experiment. Neither a recent session nor a matching prompt proves identity. This is a limit of the inspected path. Other provider interfaces may meet it.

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

## Conditional scope correction

If a named caller still needs launch after a failed control, **propose one correction to BO-01**. Check open work first. If no existing adapter owns it, the smallest additional outcome is to bind one local native provider to the three reviewed exports. Proposed owner file `components/group-runner/src/run.ts` with `run` and its adjacent test. Inputs are the existing scoped reservation, prepared payload, deadline and selected provider. Outputs are the original attempt, monotonic events and independently attributable terminal evidence or a typed refusal. Keep a second adapter, package publishing, coordination service and new public flags out.

This proposed action would follow B and C and precede D’s live proof. It is **outside** the current 285 tickets and their permitted paths. If adopted, the owner updates the graph, ticket, scope and dependency receipt together, then rechecks the original losing case. Do not hide the change in a test, temporary manifest or consumer. A helper that still cannot identify an accepted worker after loss must preserve uncertainty. It cannot discharge the test. Decline the provider for that scope if the guarantee is unattainable.

No paid call, process launch against a real provider, release, assignment or new issue was made for this review.
