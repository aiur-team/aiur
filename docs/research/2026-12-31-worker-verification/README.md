# Rules checked by a second round of workers

31 December 2026 · subject [`fe1a9760`](https://github.com/aiur-team/aiur/tree/fe1a9760bffbb00b2ea109f267511bf9f5d59687) · builds on the [25 December study](../2026-12-25-component-proofs/README.md) without changing it · advances [#10415](https://github.com/aiur-team/aiur/issues/10415)

This page is the study. Each rule has a companion page with its evidence and limits, one driver and its own file prefix. A companion keeps theorems, bounded comparisons and tests apart. No result covers a whole component or a live service.

| Rule | Answer | Main limit |
| --- | --- | --- |
| [Tests](TESTS.md) | Within one call, an exact repeat counts once wherever it arrives. A conflict stays visible, sometimes only in `history`. | One required case. A copy that differs in any way refuses the batch. Producers and order are trusted. |
| [Work Claims](CLAIMS.md) | Once a claim is replaced, released or seen expired, no write is added under it. Holding the resource again takes a new claim. | Expiry counts from the time the store last saved. Child grants and the outer `commitEffect` wrapper are not modeled. |

Each comparison checks the TypeScript against a proved model on a fixed domain. None proves the TypeScript.

## Read each claim at its own level

| Level | Tests | Work Claims |
| --- | --- | --- |
| Definitions, written by hand | `scan`, `deliver` and `history` in [TestsDeliveries.lean](TestsDeliveries.lean) | `State`, `ask`, `commit` and `Over` in [claims-fence.lean](claims-fence.lean) |
| Theorems about those definitions | 8, for batches of any length | 5, for any number of works, holders and steps |
| Bounded comparison with the TypeScript | 191,042 batches, checkout source | 5,476,275 steps, installed package |
| Field observations | None | None |

The two Runner cases in `attempt.test.ts` are ordinary tests. No Runner proof is part of this study.

## Pinned inputs

SHA-256 at the subject revision. After a change to one of these files, run its driver again and update the row. A changed rule needs a new model first.

**Checked again on 1 January 2027** at [`2eb81228`](https://github.com/aiur-team/aiur/tree/2eb81228d7edc3103e63363f571d8153a76bcc58). All seven files have the same SHA-256. The packed Work Claims archive has the same bytes as at `b6b1c27a`, and both Lean tables have the same bytes as before the drivers changed. The models, comparisons and faulty copies are unchanged. Only the two driver scripts, the exit codes of the two replays, comments in both Lean models and these pages differ.

| Rule | Input | SHA-256 |
| --- | --- | --- |
| Tests | [assess.ts](../../../components/group-testing/src/assess.ts) | `5c755783f4f7bbfe43af6ef1b1d01019ca44f79cf40b2aeaf2b6835939d7c69c` |
| Tests | [AssessRows.lean](../2026-12-25-component-proofs/AssessRows.lean) | `9c24da89bc3f6e4414355fb3c770a95ad697f1a10466b9be3a5dba82571fc953` |
| Tests | [replace.mts](../2026-12-25-component-proofs/replace.mts) | `183dc5a76b62af6fb9618f556afa7bdf8683679239e108922b710648aa99fc83` |
| Work Claims | [lease-store.ts](../../../components/work-claims/src/lease-store.ts) | `ba8b37a4399a4343db1b902789c39c01b027bc999aa688b5b9edcd6f6e74e03d` |
| Work Claims | [claim.ts](../../../components/work-claims/src/claim.ts) | `1498995d6d2fd41cb8241a6a0545f6dff4808a783362056a50ed98490501cf29` |
| Work Claims | [transfer.ts](../../../components/work-claims/src/transfer.ts) | `ca4deca0c1f099b47ea45fb9549fce5a138e53472bba3b049f4b04af8bf3778a` |
| Work Claims | [commit.ts](../../../components/work-claims/src/commit.ts) | `531c7778dc98ff2071c234ec760eb88b0ef3d2479f97ba638d2c55eff1d7b2d4` |

## Negative controls

A driver fails if one of these controls passes or is missing. It also fails unless each named theorem is accepted exactly once, and on an empty or incomplete run, any difference, a crash or kill of Lean or of a replay even after full output, any text that a replay writes to stderr, or another version of Lean or Node. Only Node's ExperimentalWarning is switched off. Each driver also repeats one faulty copy with a crash in an exit handler, and must refuse it. For each weaker rule, Lean proves the named theorem false.

| Rule | Faulty copies of the TypeScript | Weaker rules in Lean |
| --- | --- | --- |
| Tests | adjacent-only, changed-copy-ignored, repeat-in-history, conflict-in-scope-only, dispute-ignored, missing-order-ignored, failure-hidden, last-arrival-wins | repeat-counts, changed-copy-ignored, adjacent-only |
| Work Claims | rollback, anyGeneration, sameGeneration, lateRenewal, lastInstant, shorterRenewal | None. Lean examples show a permitted write and a refused one. |

The weaker rules test two of the eight Tests theorems: `history_keeps_each_once` twice and `changed_copy_refuses` once. For the other six, and for all five Work Claims theorems, no control tests the statement. Both drivers check that each theorem named in the script is accepted once, with standard axioms and no `sorry`. A name does not say what the theorem states. That must be read.

The companions show how each faulty copy goes wrong: [Tests](TESTS.md#why-each-control-fails) and [Work Claims](CLAIMS.md#why-each-control-fails).

## What it found

- **Shipped code** · No defect shown.
- **Existing checks** · Three gaps. The earlier comparison and the direct tests missed a version of `assess` that recognises only adjacent repeats. The Runner tests passed without its open transaction check. Without its attempt ID check, the only failure was a type error in one packaged example. Three new cases cover them. Two faulty copies, missing-order-ignored and conflict-in-scope-only, still pass every direct `assess` test. Only the replays in this study and the 25 December study catch them, and neither is a required check.
- **These drivers** · Eleven faults, all fixed before this version. They could hide an early failure, accept an empty replay, skip shards, count a crash as a caught fault, or run with a faulty copy missing. Later readings found that both counted theorems without checking names, that one Work Claims shard run twice could replace another, that the Work Claims driver failed on a relative output folder, and that a faulty Tests copy that crashed after its first differences counted as caught. A Work Claims copy that crashed after its full output did too. A crash in an exit handler kept the expected exit code, so both drivers accepted it in a faulty copy, and the Work Claims driver also in a correct shard.

## What it cost

One agent per rule on four cores, 31 December 2026. These are not estimates of a person's time.

| Time | Tests | Work Claims |
| --- | --- | --- |
| Authoring, first command to last check of the first version | 396 s | 490 s |
| Refresh, one driver run | 35 s | 61 s, without packing and installing |
| Review and later fixes | Not separated from other work | Not separated from other work |
| Changed rule | Not measured, no rule changed | Not measured, no rule changed |

Authoring includes tool downloads and excludes the write-up. Hosted CI, human review, tokens and money are unknown. No effect on the delivery schedule was measured. Nothing here is a required check.

**Dependencies** · Lean 4.37.1 without Mathlib, Node 24, Bash with GNU tools, and TypeScript 5.9.3 from `.github/ci` to pack Work Claims. The repository gains no dependency.

## What remains

- [#10332](https://github.com/aiur-team/aiur/issues/10332) · The Verified page does not show these two claims. An entry needs their scope and revision, and must keep the model apart from running code.
- [#10291](https://github.com/aiur-team/aiur/issues/10291) · No consumer check is closed by this study. It has no provider, host, database or crash evidence.
- [#10405](https://github.com/aiur-team/aiur/issues/10405) · Runner and Review studies are under separate review.

## Run

Use the pinned [Lean 4.37.1 and Node 24](../2026-12-25-component-proofs/CURRENT.md#pins) on a trusted checkout. From its root:

```bash
bash docs/research/2026-12-31-worker-verification/tests-deliveries.sh "$LEAN" components "$(mktemp -d)"
```

Work Claims runs against the installed package. Follow [its steps](CLAIMS.md) to pack and install it first, then:

```bash
bash docs/research/2026-12-31-worker-verification/claims-run.sh "$LEAN_BIN" "$CALLER" "$(mktemp -d)"
```
