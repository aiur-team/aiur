# When can a shared ticket close?

If a ticket promises both a merged fix and a playable game, the merge proves just the first part. A missing player check leaves the second part open. In a local exercise, **zero of 24,425 synthetic cases disagreed with the decision model**. A second check withheld all 1,439 otherwise successful writes when the host withdrew its confirmation before committing.

This is evidence for [#10234](https://github.com/aiur-team/aiur/issues/10234) on [V1 at d2faed5f](https://github.com/aiur-team/aiur/blob/d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b/components/group-tickets/examples/ACCEPTANCE.md). Each case calls the installed Tickets package with generated inputs. See [Creator request through closure](../creator-journey/README.md) for an exercise involving real local Git, game builds and player reads.

## Five decisions worth checking

| Input | Promised outcomes and evidence | Decision |
|---|---|---|
| `LY` | Merged and running for the intended players with an independent check | Yes |
| `LD` | Merged and switched off | No |
| `LM` | Merged and missing a player observation | Unknown |
| `YD` | Two reports disagree about the switch for the same target and audience | Unknown for both |
| `YI` | Enabled for one audience and disabled for another on the same build | First succeeds, second fails, ticket stays open |

Here “yes” means that acceptance permits a close. The caller must still establish a current writer, shared identity and all other conditions for the write. A “no” is a known failure. An “unknown” requests more evidence. Neither one authorizes closure.

## What was proved

[Promises.lean](Promises.lean) has 17 theorems about normalized observations. The host must identify the ticket and its current agreements, retain unsettled outcomes, remove verified withdrawals or replacements, and match authentic observations to each obligation. The model accepts an arbitrary list exactly when the list is complete, nonempty and every remaining outcome has a positive result without conflicting observations at its target.

- Two observed revisions, builds or sets of changes at the same target cannot both be the current deployment. A switch disagreement requires a shared audience. Another target remains independent.
- The order of summaries and repetition of an identical normalized summary do not change the decision. Separate obligations can have identical summaries. Duplicate identifiers in an active list are a separate input validation issue.
- For a previously earned live result, an older revision or timestamp cannot establish a regression. A failed check requires a later revision or observation. A disabled switch requires a later revision. A missing read is inconclusive. Verified retirement ends the obligation.

[The axiom report](axioms.txt) lists the standard dependencies of the statements. [Eight altered definitions](rejected.json) each compute a specified wrong answer on a concrete input and fail the associated theorem. [Sixteen in-memory variants](controls.json) of the installed decision code also return the expected wrong answers. These checks require a working original and a real difference in the answer. A crash cannot satisfy them.

## Where the 24,425 cases come from

[Table.lean](Table.lean) enumerates the empty list and every ordered list of one, two or three labels in a 24-label alphabet. Four-outcome lists use the ten labels `YRCPIDFUSL`. That gives **1 + 24 + 576 + 13,824 + 10,000**. The cases deliberately repeat labels. Different inputs can normalize to the same summaries.

| Labels | What [the independent input builder](scenarios.mjs) sends |
|---|---|
| Y R B C | Passing live check, another revision, another build, another set of changes |
| P O I D | Another target, another audience, other audience disabled, first audience disabled |
| F U | Failed live check, later deployment missing a use check |
| L N A K E | Landed, unlanded, answered, passing file check, failing file check |
| M S W X | Missing observation, unsettled, withdrawn, superseded |
| Z J Q V G | Observation before agreement, two observation times, repeated observation, wrong audience on the check, missing agreement |

[Comparison](compare.mjs) exercises the installed acceptance operation four ways per case. It uses the original list, an incomplete list, reversed agreements with repeated and reversed facts, and reversed steps. It checks each result and which live outcomes earned receipts. The [recorded totals](comparison.json) cover 97,700 decisions and 79,094 individual outcomes on the original inputs.

| Complete-list decision | Cases | Writes in a controlled transaction |
|---|---:|---:|
| Yes | 1,439 | 1,439 |
| No | 6,840 | 0 |
| Unknown | 16,146 | 0 |

For each positive case the fixture also changed the host's acceptance field to unknown between the initial read and the transaction. All 1,439 repeats returned uncertain and wrote nothing. This exercises the transaction callback with a simulated host.

Another 480 cases vary the prior and later revisions, clock readings and observed states, including observations two days later. Forty results still held, 60 regressed, 96 ended and 284 stayed inconclusive. Each of four distinct earned receipts kept one repair key across all its failures. Reserving and dispatching one repair from two independent sources still requires host evidence.

## Repeat from a clean checkout

Use [the package test prerequisites](https://github.com/aiur-team/aiur/blob/d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b/TESTING.md#check-a-package) and a trusted, clean repository checkout at `d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b`. Place the reviewed evidence folder outside it. Use Node 24.22.3 on Linux x64 and the [pinned Lean 4.37.1 distribution](https://github.com/aiur-team/aiur/blob/d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b/docs/research/2026-12-25-component-proofs/CURRENT.md#pins). Set `EVIDENCE` to this folder and `LEAN` to the executable, both absolute paths. From the repository root run

```bash
(cd "$EVIDENCE" && sha256sum -c evidence.sha256)
out=$(mktemp -d)
LEAN="$LEAN" bash "$EVIDENCE/replay.sh" "$out/results"
```

The [replay](replay.sh) checks three source digests, packs and installs Tickets offline, compiles the model, regenerates the table and compares the recorded outputs byte for byte. The fresh run took 27 seconds including compilation, packaging and controls. This timing excludes research and authoring.

**Limits.** The proof concerns a model. Comparison with TypeScript is finite. Neither establishes that a real service supplies a complete current snapshot, authentic evidence, valid grants, durable writes or serialized updates. No project ticket was closed or reopened. Real player behavior, conflicting writers and the joined repair workflow still need separate verification.
