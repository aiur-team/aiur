# Does a second delivery count, and does a conflict stay visible?

31 December 2026 · subject [assess](../../../components/group-testing/src/assess.ts) at `fe1a9760bffbb00b2ea109f267511bf9f5d59687` · extends [AssessRows.lean](../2026-12-25-component-proofs/AssessRows.lean)

**Within one call, an exact repeat counts once wherever it arrives. A conflict stays visible, though not always in the verdict.** After a confirmed later pass, the earlier failure is only in `history`. One ID with changed content refuses the whole batch and returns no history.

| Kind | What it says | Limit |
| --- | --- | --- |
| Lean, lists of any length | The verdict depends only on which observations arrived. Accepted history holds each one exactly once, in order of arrival. | The model, not the code. One required case, trusted producers and order. |
| Bounded replay | 191,042 batches of up to four deliveries match in verdict and history. 153,120 of them are refused batches. | Two chosen decks of 20 and 12 observations. |
| Sample | 100,000 seeded shuffles with repeats give the same verdict and the same history contents as the original batch. | The code is compared with itself. |
| Faults | For each of 3 weaker rules, Lean proves the named theorem false. The replay catches 8 faulty copies. | Chosen faults. |

**An exact repeat means an equal row.** The source refuses the whole batch if two rows with one ID differ at all. The model is less strict in three cases, so its acceptance does not carry over to them:

- **Result.** Skipped and unknown are one value in the model.
- **Blank evidence.** An empty text and a space are one value in the model.
- **Representation.** The model cannot express a missing field against an explicit `undefined`, an extra field, or order 0 against -0.

The earlier comparison missed a version that recognises only adjacent repeats. The direct test in `assess.test.ts` now covers that case. Malformed order values, an empty selection, several required cases and deliveries across separate calls are outside the model.

**The driver reads `assess.ts` from this checkout, not an installed package.** The same comparison ran once by hand on a package built from this revision and installed offline in an empty project. It matched on all 191,042 batches. The driver does not repeat that step.

Use the pinned [Lean 4.37.1 and Node 24](../2026-12-25-component-proofs/CURRENT.md#pins) on a trusted checkout. From its root:

```bash
bash docs/research/2026-12-31-worker-verification/tests-deliveries.sh "$LEAN" components "$(mktemp -d)"
```
