# The first useful handoff

**Proposed pilot.** The caller is an engineer in a clean Node project asking one agent to reproduce a failed test. They want to close the client, return from another process and verify the original answer. Preserve the direct path. No tracker, Executor, dashboard, shared scheduler or paid provider is needed to exercise the local fixtures.

[Full sequence](../decisions.md) · [Combined proof](../integration/COORDINATION.md#first-acceptance-run) · [Original study](../../audit/run-recovery.md) · [Performance rule](../LEAN.md)

## What to assign

| Order | Ticket and owner | Stop when |
| --- | --- | --- |
| 1 | [#9061](https://github.com/aiur-team/aiur/issues/9061) · V1-01-A · reserveAttempt | Two reservations for the same scoped key and intent yield one identity. The decision function launches nothing. |
| Alongside 1 | [#9077](https://github.com/aiur-team/aiur/issues/9077) · V1-05-A · defineStudy | The direct control and candidate are fixed to the same task and verifier. A changed verifier invalidates old rows. |
| Alongside 1 | [#9340](https://github.com/aiur-team/aiur/issues/9340) · V1-77-A · assess | A local pass, a skipped required live check and stale evidence produce one passed case and one unverified case. |
| 2a after #9061 | [#9062](https://github.com/aiur-team/aiur/issues/9062) · V1-01-B · openSession | The fake session receives exactly the required role material and tools before its first turn. |
| 2b after #9061 | [#9063](https://github.com/aiur-team/aiur/issues/9063) · V1-01-C · recoverAttempt | A second process can read the original attempt. An unknown outcome never causes another launch. |
| 3 after 2a and 2b | [#9064](https://github.com/aiur-team/aiur/issues/9064) · V1-01-D · reproduceFailure | An independent Node consumer can recover the same result after caller loss, validate its bytes and reject a false green. |

With one worker, freeze the direct control before measuring either version and work down the table. With two, put one on the runner and one on the control then assessment. With three, the first three rows are independent. #9077 and #9340 supply comparison evidence. They are not graph prerequisites for #9061 or #9064. Do not wait for all of wave 1. If the existing direct path passes, record that outcome before adding a wrapper.

## One example across all six tickets

Use a temporary checkout at revision R with a failing example named `trim`. The task is to reproduce the failure, leave the test unchanged and write the observed test name and result as the exact UTF-8 bytes `trim: failed` followed by one LF. The failing **subject test** and the successful **reproduction task** have different exit evidence. Keep the expected bytes with the independent verifier. Require the observed test result as well as the file. A worker that merely copies the answer fails.

| Transition | Fixture and expected observation |
| --- | --- |
| Freeze | Control asks the agent directly. Candidate uses the same provider, account class, revision, workspace contents, prompt, time limit, test and scorer. Use seed S. Keep cold and warm assignments distinct. No provider calls in the rehearsal. |
| Reserve | Within the same authority, scoped key K and intent A yield opaque attempt T. Replay after a lost reply returns T. K with changed intent is a conflict. Another project has its own key space. No prompt or credential is a key. |
| Prepare | Bind T once to the final input digest X, R, role and tool scope, account reference, limits and deadline. Same binding can be re-read. A new deadline under K conflicts even with identical bytes. Do not silently extend a reservation. |
| Admit | With coordinated inputs supplied by a fake owner, race two clients for the same authorized child. A changed generation, unknown hold or missing reservation prevents admission. At most one simulated call wins. Count one start only after independent confirmation. This exercises #9061’s decision with fixtures. It adds no provider, claim service or spending engine. |
| Bind role | Session S1 needs H1, H2 and a read tool. H1 twice and optional H3 leave zero turns. H2 unlocks one. A new session cannot reuse S1’s receipt. Without the tool return unsupported. |
| Lose caller | Remove the client after acceptance and before saving its local handle. Recover K from an independent source. With cursor 4 and events 4,5,5 return event 5 once. A later read after 5 emits none. Preserve answer and terminal evidence independently. |
| Reconcile | If the source is unavailable, return uncertain with zero retry launches. When it recovers, resolve T and the original deadline. Cancel or account for a live process under the original bound. Never infer exit from a saved answer. |
| Verify | Require T, R, the observation, terminal status and matching artifact digest. Re-read twice. Replace the file, remove it, replay it under a different attempt or omit terminal evidence. None verifies delivery. Preserve diagnostic output. |
| Assess | Key evidence by artifact digest, operation, environment and required proof kind. Do not upgrade a fixture, another version or a skip into a live pass. Save setup, waiting, retries, manual work, tokens and cost separately. Unknown values stay unknown. |

These are semantic examples, not a new cross-component wire protocol. Keep an opaque identifier stable under replay. The reservation signature takes the key and intent. Its test can inject a prepared binding and admission decision without exporting new public methods. B and C each import only the accepted A shape and use fixtures for the other side. D owns composition and the independent reader example. Keep scope changes with the original owner.

## How to start from an empty component directory

At the reviewed baseline none of the 285 planned files or their parent directories existed. They are proposed write boundaries. V0 has independent files under `components/`. Do not remove them. Preserve the baseline SHA, passing checks, release artifacts and notices before cutting a V1 branch. Use a distinct topic branch and clean worktree for each accepted outcome.

1. Try the named native or V0 path outside the implementation tree. A passing path can conclude with evidence alone. Do not create an empty package to satisfy a filename.
2. For a justified TypeScript change use Node 24, erasable syntax, explicit relative extensions and a colocated test. For #9061 the future command is `node --test components/group-runner/src/attempt.test.ts`. It cannot run until the test exists. Show that the assertion catches a wrong decision, not just a missing module. No root setup, package manager choice or barrel export is required.
3. If a source ticket has no test path, put the check in the owned test itself, use the existing host or exercise a disposable consumer. Never write an unowned manifest, lock or shared file. A necessary shared edit is a scope change to coordinate separately.
4. For D, [identify the launch and recovery owner](PROVIDER.md) first. Then pack emitted JavaScript in a disposable staging directory. Code that supplies behavior must come from the reviewed implementation or a named existing adapter. A temporary manifest may point at an emitted entry. It cannot implement missing behavior. If no usable entry exists, report D as unverified and return the precise gap to its owner. Do not invent a package in the example.
5. Install that exact tarball in an unrelated empty consumer. Record the tarball digest and exported path. A repository import or source-only test cannot prove distribution. Multi-manager checks and the suggested publint comparison belong to [#9341](https://github.com/aiur-team/aiur/issues/9341). The full fleet report is outside this pilot.

### Packaging experiment

From the repository root with website development dependencies already installed, run

```sh
node docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/pack-probe.mjs
```

On 17 December 2026 with Node 24.22.3, npm 11.19.1 and TypeScript 5.9.3, [two tiny modules](pack-probe.mjs) passed a source test. The same raw TypeScript packed in a dependency failed at import with `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`. Emitting ESM with relative extensions rewritten to JavaScript made the independent offline import return `sample`. This exercise tested packaging only. It installed no Aiur package and proves nothing about provider recovery, other platforms or native dependencies.

## When Aiur may start building Aiur

- **Rehearsal now.** Run the [caller-loss fixture](../../audit/run-recovery.md) and [lease replay](../../audit/lease-race.md). Show clean failure on missing bytes and stale ownership. They are historical simulations.
- **One supervised handoff.** Once #9064 passes for the selected provider with an independent reader and authorization for that run, ask it for one isolated fixture, for example the contested lease input for [#9069](https://github.com/aiur-team/aiur/issues/9069). Confirm no other agent owns it. Preserve human or existing review and merge authority. If provider recovery is unknown, reconcile the original key without relaunching. Use direct delegation only for independent future tasks. A simulated adapter alone cannot earn this step.
- **Coordinated work later.** Replay BO-01, BO-03, BO-07 and BO-09 together. Follow the [cross-machine test](../integration/COORDINATION.md#first-acceptance-run) with real authorized hosts before claiming that support. Require fencing at the protected destination. Stop on an unresolved effect. Never infer authority from a local status or a green dashboard.
- **Expand only for a measured need.** Use the [roadmap](../../ROADMAP.md#delivery-sequence) to select the next caller. Compare verified completion including failed runs against direct delegation. A single clean run establishes feasibility. Use the [benchmark](../../BENCHMARK.md) before claiming a speedup.
