# Does a second delivery count, and does a conflict stay visible?

31 December 2026 · subject [assess](../../../components/group-testing/src/assess.ts) at `fe1a9760bffbb00b2ea109f267511bf9f5d59687` · extends [AssessRows.lean](../2026-12-25-component-proofs/AssessRows.lean)

**Within one call, an exact repeat counts once wherever it arrives. A conflict stays visible, though not always in the verdict.** After a confirmed later pass, the earlier failure is only in `history`. One ID with changed content refuses the whole batch and returns no history.

| Kind | What it says | Limit |
| --- | --- | --- |
| Lean, lists of any length | The verdict depends only on which observations arrived. Accepted history holds each one for the case exactly once and nothing else. No theorem states its order. | The model, not the code. One required case, trusted producers and order. |
| Bounded replay | 191,042 batches of up to four deliveries match in verdict and history, including the order of arrival. 153,120 of them are refused batches. | Two chosen decks of 20 and 12 observations. |
| Sample | 100,000 seeded shuffles with repeats give the same verdict and the same history contents as the original batch. | The code is compared with itself. |
| Faults | For each of 3 weaker rules, Lean proves the named theorem false. The replay catches 8 faulty copies. | Chosen faults. |

**"Counts once" rests on two results.** `redelivery_counts_once` says only that a repeat leaves the verdict unchanged. That the repeat is not kept a second time comes from `history_keeps_each_once` together with the replay.

**An exact repeat means an equal row.** The source refuses the whole batch if two rows with one ID differ at all. The model is less strict in three cases, so its acceptance does not carry over to them:

- **Result.** Skipped and unknown are one value in the model.
- **Blank evidence.** An empty text and a space are one value in the model.
- **Representation.** The model cannot express a missing field against an explicit `undefined`, an extra field, or order 0 against -0.

## Why each control fails

The first batch on which each faulty copy differs. Every row is for the one required case. *Same ID* means an equal observation ID.

| Faulty copy | First differing batch | Model | Faulty copy says |
| --- | --- | --- | --- |
| adjacent-only | A pass, another pass, then the first again | Passes, two in history | Unverified, the repeat is a third |
| changed-copy-ignored | A pass, then a fail with the same ID | Refused | Passes, the fail is gone |
| repeat-in-history | One pass, delivered twice | One in history | Two in history |
| conflict-in-scope-only | A pass, then the same ID for another digest | Refused | Passes |
| dispute-ignored | A pass and a fail of one attempt | Unverified | Fails, because the fail has the later order |
| missing-order-ignored | A pass, then a fail without an order | Unverified | Passes |
| failure-hidden | One fail | Fail is in history | History is empty |
| last-arrival-wins | A later pass arrives before an earlier fail | Passes | Fails |

For the weaker rules, Lean gets an explicit batch and proves the theorem false for it: one observation twice (repeat-counts), a pass with a changed copy (changed-copy-ignored), and a repeat after another observation (adjacent-only).

## Limits of the comparison

The earlier comparison missed a version that recognises only adjacent repeats. The direct test in `assess.test.ts` now covers that case. Malformed order values, an empty selection, several required cases and deliveries across separate calls are outside the model. So is a formal case without an approved `checkRef`: the source says unverified, where the model can say passed.

**Order is compared across producers.** A later pass from one producer can override an earlier failure from another. The code and the model both do this, and the study does not judge whether it is right.

**The driver reads `assess.ts` from this checkout, not an installed package.** The same comparison ran once by hand on a package built from this revision and installed offline in an empty project. It matched on all 191,042 batches. The driver does not repeat that step.

Use the pinned [Lean 4.37.1 and Node 24](../2026-12-25-component-proofs/CURRENT.md#pins) on a trusted checkout. From its root:

```bash
bash docs/research/2026-12-31-worker-verification/tests-deliveries.sh "$LEAN" components "$(mktemp -d)"
```

It stops unless each of the eight named theorems is accepted exactly once with standard axioms.
