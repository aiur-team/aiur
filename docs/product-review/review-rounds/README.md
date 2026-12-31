# When can the next review start?

December 31, 2026 · [Workflow #10379](https://github.com/aiur-team/aiur/issues/10379) · [Installed subject at de8ecdf3](https://github.com/aiur-team/aiur/blob/de8ecdf30e0984dbba4ee01a7427ee1c9b991b90/components/group-workflow/round.ts) · [Caller guide](https://github.com/aiur-team/aiur/blob/de8ecdf30e0984dbba4ee01a7427ee1c9b991b90/components/group-workflow/examples/ROUNDS.md)

**A partial fix waits. A current dispute needs human judgment. Uncertainty about a prior review holds both decisions.** The difference matters when two findings arrive together. If the writer fixes movement and leaves firing broken, a passing build alone cannot authorize another review. If the writer contests the firing finding, the owner can hear the dispute even without a fresh review notice. If the earlier reviewer may still be running, the host must reconcile that first.

## Result

Two local installs produced the same recorded results. The counts below describe one run. The second is a repeat.

| Evidence | Observed result | Boundary |
| --- | --- | --- |
| [Lean model](Review.lean) | Nine named theorems accepted with warnings as errors | Lists of any length after the host supplies the trusted facts |
| [Output table](Table.lean) | 21,828 combinations across zero through five earlier rounds | Four summaries per round, four flags for the current read |
| [Installed package comparison](comparison.json) | 130,968 decisions, zero differences. 36 ready, 14,448 for a person, 116,484 held | Six concrete readings per row. Status and presence of a handoff. Each ready result also matched its target. |
| Renewal | 36 further checks kept the same run key across a fresh grant and notice. Six distinct keys across the six tested rounds. | Stable identity does not establish a single start. |
| [Deliberately changed models](rejected.json) | Six lost proofs. A concrete example evaluated to a different decision for each change. | A failed proof by itself would be inconclusive. |
| [Deliberately changed JavaScript](controls.json) | All nine faulty copies detected. Unmodified copy produced zero differences. | Isolated installed copies, 8,088 inputs per copy with up to three prior rounds |

The database, a provider and a remote reviewer are outside this check. It exercises the exported decision in a locally installed package. It says nothing about how often the cases occur. There is no measured defect rate or new delivery gate.

## What Lean checks

The [model](Review.lean) reduces prior rounds to four possibilities. A settled round has valid current answers. Missing includes an answer on an earlier head or for an earlier version of a finding. A dispute can coexist with missing answers. Uncertain means a stop, report, observation or other required fact is unconfirmed or inconsistent.

1. A handoff requires a valid read, a notice, a new head, a changed contribution and settlement of **every** earlier round. The same conditions suffice in this model.
2. With a valid read and no uncertain round, a current dispute requires a person even if another answer is missing. Stale disputes do not qualify.
3. Uncertainty holds the decision. Missing answers hold it when there is no current dispute.
4. Repeating a summary or exchanging two adjacent summaries at the front preserves the decision. The host must still supply a valid ordered history. Duplicating a real attempt or reordering the ledger can invalidate that history.

[Audit](axioms.txt) reports only the standard Lean axioms `propext`, `Classical.choice` and `Quot.sound`. The model assumes correct classification by the caller. Lean does not prove that the TypeScript implements this classification or that the upstream data is true.

## What the package actually saw

[The comparison](compare.mjs) constructs earlier handoffs with the public Workflow operation, then varies answers, report completeness, missing or mismatched stops, posted and draft findings, late human feedback, stale revisions, conflicting answers and incomplete current reads. The four flags are current validity, notice present, new head and changed contribution. An empty history has a fresh head and contribution by definition. The generated cases emphasize holds, with all complete and valid paths represented for the selected history lengths. The comparison checks the outcome and leaves individual reason strings unverified.

| Deliberate change in the installed copy | Decisions or checks that exposed it |
| --- | ---: |
| Ignore unanswered findings | 66 |
| Hide a dispute while another finding is unanswered | 600 |
| Let a later incomplete round hide a dispute | 336 |
| Escalate before checking all earlier rounds | 480 |
| Accept a partial report | 360 |
| Accept an unchanged contribution | 18 |
| Review a previously reviewed head again | 18 |
| Treat a stale finding revision as current | 99 |
| Start a different run after renewal | 24 |

The [controls](controls.mjs) regenerate earlier handoffs in each copy, including the copy with a changed run key. Results count mismatches per faulty copy. The same input can expose several faults. These totals cannot be added to estimate coverage.

## Repeat offline

Use the [trusted test prerequisites](https://github.com/aiur-team/aiur/blob/de8ecdf30e0984dbba4ee01a7427ee1c9b991b90/TESTING.md#check-a-package) and a clean repository checkout at `de8ecdf30e0984dbba4ee01a7427ee1c9b991b90`. Put this evidence directory outside the checkout. Verify the archive of Lean 4.37.1 against the [study pin](https://github.com/aiur-team/aiur/blob/de8ecdf30e0984dbba4ee01a7427ee1c9b991b90/docs/research/2026-12-25-component-proofs/CURRENT.md#pins). The recorded result uses Node 24.22.3 on Linux x64. Review the files before use. Supply absolute paths to `EVIDENCE` and `LEAN`. The script expects a new output directory.

```bash
(cd "$EVIDENCE" && sha256sum -c evidence.sha256)
out=$(mktemp -d)
LEAN="$LEAN" bash "$EVIDENCE/replay.sh" "$out/results"
```

The [replay](replay.sh) checks the two TypeScript inputs, builds the private package from source, installs offline, regenerates the decision table and compares the output files byte for byte. The installed graph and round code are also checked by digest. The generated table's SHA-256 was `a20848308e6a79515488d68dba92917064fb73547723d6766f02c3fb83ea4ab8`. The second run took 31.863 seconds including the package build, controls and comparisons. That time excludes research and authoring. Human review, queue time, tokens, cost and impact on delivery time are unknown.

The next boundary is the host. Confirm the actual stop, scope of each answer and complete publication history again at admission and dispatch. For evidence about local Git, process exits and delivery, see the [joined replay](https://github.com/aiur-team/aiur/blob/handoff/v1-lead/docs/product-review/V1-REVIEW-REPLAY.md).
