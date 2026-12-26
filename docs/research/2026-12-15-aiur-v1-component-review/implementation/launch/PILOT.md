# The first useful handoff

**Proposed pilot.** The caller is an engineer in a clean Node project asking one agent to reproduce a failed test. They want to close the client, return from another process and verify the original answer. Preserve the direct path. No tracker, Executor, dashboard, shared scheduler or paid provider is needed to exercise the local fixtures.

[Full sequence](../decisions.md) · [Combined proof](../integration/COORDINATION.md#first-acceptance-run) · [Original study](../../audit/run-recovery.md) · [Performance rule](../LEAN.md)

## What to assign

Use the [role](ROLES.md) and [checked order](ORDER.md) before implementation. The pilot is a subset of the [full priority plan](PRIORITIES.md). Skip the three planning and skill packages while the instructions suffice. For a Claude lead, [verify the chosen background route](DELEGATION.md) before relying on it.

**The live pilot is on hold.** [Donate](https://github.com/aiur-team/aiur/blob/v1/components/donate/README.md#approved-files) may supply offline draft changes for eligible issues. After pilot authorization, plan one primary component at a time against roughly 20% of the weekly allocation for all Aiur work. At each handoff, include usage to date, outstanding commitments and enough headroom to verify or stop safely. Count retries, reviews and prerequisite work once. If the next bounded step will not fit or remaining usage is unclear, preserve the attempt and evidence and pause for reconciliation or the next window. This is a planning limit. It creates no automatic quota enforcement or launch at reset.

Read the [two implementation options](../../../2026-12-17-reuse-options/REPORT.md) with the operator for the selected component. Keep the Aiur package stable either way. When a prerequisite blocks the caller, [supply only the missing operation](../requirements.md#when-a-prerequisite-is-missing) through its own package and return here. Keep independent work parked.

| Focus | Preferred order | Smallest useful result |
| --- | --- | --- |
| Agent Runner | [#9061](https://github.com/aiur-team/aiur/issues/9061) → [#9062](https://github.com/aiur-team/aiur/issues/9062) → [#9063](https://github.com/aiur-team/aiur/issues/9063) → [#9064](https://github.com/aiur-team/aiur/issues/9064) | Reserve with zero launches. Bind the role, recover the original attempt and test one packed adapter from a clean consumer. |
| Request | [#9116](https://github.com/aiur-team/aiur/issues/9116) → [#9117](https://github.com/aiur-team/aiur/issues/9117) | An agent opens one Request without a ticket. The creator or authorized Executor returns one revision-bound Command. A lost response and repeated submission recover one receipt. |
| Message Delivery | [#9251](https://github.com/aiur-team/aiur/issues/9251) → [#9253](https://github.com/aiur-team/aiur/issues/9253) | Choose the listener policy, then reconcile each recipient in a fake store. Test a wrong login, missing reply and duplicate receipt. Preserve an explicit hold. |

This is priority order. #9062 and #9063 each depend on #9061. Keep the direct control and assessment rules from [#9077](../tickets/V1-05-A.md) and [#9340](../tickets/V1-77-A.md) as fixtures. Defer those implementations, other platforms and registry publication. Keep the single packed reader in #9064. If [the adapter](PROVIDER.md) is missing, name the gap, leave live recovery unverified and limit further review to isolated fixtures.

For the current OGM release use the [independent release plan](../integration/OGM-MVP.md). The following experiment evaluates V1 later. No pilot milestone is a prerequisite for shipping OGM.

## First product test

**Open Game Maker (OGM) owns the preview and approval policy.** Aiur owns recovery, authorized decisions and evidence of consumption. The [November timeline](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-11-20-review-loop/timeline.md) recorded nine completed rounds at 59 minutes median and 132 worst, with eight more still waiting. Publication alone took 39 minutes at the median. Recheck [metric compatibility](https://github.com/its-everdred/open-game-maker/issues/3316) on current and older records before timing. Collect a fresh control under the same conditions.

1. With separate approval, use one visual ticket and five consecutive “needs changes” verdicts. Include a busy worker, an automatic park and a recovery. Kill the launcher before one delivery. Replay one submission after a lost reply. Reject a stale Command. A Command cannot lift an unrelated hold.
2. Start the clock at the recorded verdict. Require the verbatim note exactly once in the intended worker's next eligible input within two minutes of the verdict, including on the first turn after recovery. Check the corresponding work record or commit references it. A queued receipt alone fails. Preserve the original worker without a second launch. Keep private text at its source.
3. Render from the branch and stop the clock when the creator can see the new media beside the **last approved** still. A completed render or a merged PR alone fails. OGM requires a thumbs up for the exact visual revision before promotion or merge. Ordinary reversible changes keep the [usual Request policy](../integration/REQUEST.md).
4. Report elapsed time, explicit creator or operator pauses and adjusted time separately. Subtract only deliberate holds from both targets. Automatic parks, recovery and publication count. Require five of five completed with adjusted median ≤15 minutes and worst ≤30. A missing round fails. Missing instrumentation leaves the claim unverified. Record time to consumption, render and visibility separately. Treat five passes as feasibility only.

Use existing authorized [host bindings](../integration/EMBEDDED.md) where available. Missing real delivery or preview integration needs a scoped owner. #9253 uses fixtures. The broader [#9254](../tickets/V1-50-D.md) replay also uses fakes and retains #9252, #9253, #9064, #9250 and #9136 as prerequisites. Neither substitutes for the product test.

**What follows** depends on measured delay. Consider [answer-only chat #9351](https://github.com/aiur-team/aiur/issues/9351) separately from the 285-ticket snapshot, then [#9092](../tickets/V1-09-A.md) → [#9093](../tickets/V1-09-B.md) to recover existing work, then [main health #9081](../tickets/V1-06-A.md). If publication dominates, address the host's preview path first. Keep merge and multi-machine work off the review round.

## One Runner example

Use a temporary checkout at revision R with a failing example named `trim`. The task is to reproduce the failure, leave the test unchanged and write the observed test name and result as the exact UTF-8 bytes `trim: failed` followed by one LF. The failing **subject test** and the successful **reproduction task** have different exit evidence. Keep the expected bytes with the independent verifier. Require the observed test result as well as the file. A worker that merely copies the answer fails.

| Transition | Fixture and expected observation |
| --- | --- |
| Freeze | Control asks the agent directly. Candidate uses the same provider, account class, revision, workspace contents, prompt, time limit, test and scorer. Use seed S. Keep cold and warm assignments distinct. No provider calls in the rehearsal. |
| Reserve | Within the same authority, scoped key K and intent A yield opaque attempt T. Replay after a lost reply returns T. K with changed intent is a conflict. Another project has its own key space. No prompt or credential is a key. |
| Prepare | Bind T once to the final input digest X, R, role and tool scope, account reference, limits and deadline. Same binding can be re-read. A new deadline under K conflicts even with identical bytes. Do not silently extend a reservation. |
| Admit | With coordinated inputs supplied by a fake owner, race two clients for the same authorized child. A changed generation, unknown hold or missing reservation prevents admission. At most one simulated call wins. Count one start only after independent confirmation. This exercises #9061’s decision with fixtures. It adds no provider, claim service or spending engine. |
| Bind role | Use a separate read-only reviewer S1 for this check. The worker that reproduces the failure may write only the report. S1 needs H1, H2 and read access only. H1 twice and optional H3 leave zero turns. H2 permits one turn within the agreed scope. Missing read or inherited write access fails the tool check. Confirm restrictions before disclosure and again when resuming. A new session cannot reuse S1’s receipt. |
| Lose caller | Remove the client after acceptance and before saving its local handle. Recover K from an independent source. With cursor 4 and events 4,5,5 return event 5 once. A later read after 5 emits none. Preserve answer and terminal evidence independently. |
| Reconcile | If the source is unavailable, return uncertain with zero retry launches. When it recovers, resolve T and the original deadline. Cancel or account for a live process under the original bound. Never infer exit from a saved answer. |
| Verify | Require T, R, the observation, terminal status and matching artifact digest. Re-read twice. Replace the file, remove it, replay it under a different attempt or omit terminal evidence. None verifies delivery. Preserve diagnostic output. |
| Assess | Key evidence by artifact digest, operation, environment and required proof kind. Do not upgrade a fixture, another version or a skip into a live pass. Save setup, waiting, retries, manual work, tokens and cost separately. Unknown values stay unknown. |

[Challenge the handoff](../integration/HARNESS.md#one-ordinary-reproduction). A status reader on a second machine must not inherit the first machine’s permissions. A worker that changes the failing test cannot pass by returning the right file.

These are semantic examples, not a new cross-component wire protocol. Keep an opaque identifier stable under replay. The reservation signature takes the key and intent. Its test can inject a prepared binding and admission decision without exporting new public methods. B and C each import only the accepted A shape and use fixtures for the other side. D owns composition and the independent reader example. Keep scope changes with the original owner.

## How to start from an empty component directory

Start a topic branch from [`v1`](../../../../../V1.md). Its root is the package root for the 285 proposed paths. For example, #9061 owns `components/group-runner/src/attempt.ts`. No extra `v1/` prefix. Do not bring the V0 checkout, runtime, workflows or tests into this branch. The [V0 source checkpoint](https://github.com/aiur-team/aiur/tree/be8676b3be01919d599e82492bc8e64ec71921fc) remains available for cited evidence.

1. Check an existing native example or V0 reference first. Evidence of the requested behavior and failure case can close an investigation. Build only the approved path. For #9061 use a fake admission decision with zero provider launches and no package build. Verify the [Aiur package](../requirements.md#component-packages) from a clean consumer at #9064.
2. For a justified TypeScript change use Node 24, erasable syntax, explicit relative extensions and a colocated test. For #9061 the future command is `node --test components/group-runner/src/attempt.test.ts`. It cannot run until the test exists. Show that the assertion catches a wrong decision, not just a missing module. No root setup, package manager choice or barrel export is required.
3. If a source ticket has no test path, put the check in the owned test itself, use the existing host or exercise a disposable consumer. Never write an unowned manifest, lock or shared file. A necessary shared edit is a scope change to coordinate separately.
4. For D, [identify the launch and recovery owner](PROVIDER.md) first. Then pack emitted JavaScript in a disposable staging directory. Code that supplies behavior must come from the reviewed implementation or a named existing adapter. A temporary manifest may point at an emitted entry. It cannot implement missing behavior. If no usable entry exists, report D as unverified and return the precise gap to its owner. Do not invent a package in the example.
5. Install that exact tarball in an unrelated empty consumer. Record the tarball digest and exported path. A repository import or source-only test cannot prove distribution. Multi-manager checks and the suggested publint comparison belong to [#9341](https://github.com/aiur-team/aiur/issues/9341). The full fleet report is outside this pilot.

### Packaging experiment

This separate proposal and the creator exercise both require explicit owner sign-off before any run. An approved implementation still gets its own ordinary package and recovery checks. Keep the [four-way comparison](../../benchmark/ABCD.md) on hold.

Optional reproduction in the separate [publication checkout](https://github.com/aiur-team/aiur/tree/b3200befeb4a3c602ab83b6c0fa8295334922ffe) with website development dependencies already installed. Use the recorded finding below for V1.

```sh
node docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/pack-probe.mjs
```

On 17 December 2026 with Node 24.22.3, npm 11.19.1 and TypeScript 5.9.3, [two tiny modules](pack-probe.mjs) passed a source test. The same raw TypeScript packed in a dependency failed at import with `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`. Emitting ESM with relative extensions rewritten to JavaScript made the independent offline import return `sample`. This exercise tested packaging only. It installed no Aiur package and proves nothing about provider recovery, other platforms or native dependencies.

## When Aiur may start building Aiur

- **Rehearsal now.** Run the [caller-loss fixture](../../audit/run-recovery.md) and [lease replay](../../audit/lease-race.md). Show clean failure on missing bytes and stale ownership. They are historical simulations.
- **One supervised handoff.** Once #9064 passes for the selected provider with an independent reader and authorization for that run, ask it for one isolated fixture, for example the repeated Request input for [#9116](../tickets/V1-15-A.md). Confirm no other agent owns it. Preserve human or existing review and merge authority. If provider recovery is unknown, reconcile the original key without relaunching. Use direct delegation only for independent future tasks. A simulated adapter alone cannot earn this step.
- **Coordinated work later.** Replay BO-01, BO-03, BO-07 and BO-09 together. Follow the [cross-machine test](../integration/COORDINATION.md#first-acceptance-run) with real authorized hosts before claiming that support. Require fencing at the protected destination. Stop on an unresolved effect. Never infer authority from a local status or a green dashboard.
- **Expand only for a measured need.** Use the [roadmap](../../ROADMAP.md#delivery-sequence) to select the next caller. Compare verified completion including failed runs against direct delegation. A single clean run establishes feasibility. Use the [benchmark](../../BENCHMARK.md) before claiming a speedup.
