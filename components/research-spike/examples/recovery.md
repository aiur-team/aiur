# Fresh reader comparison

Can a planner and a reviewer recover a decision from an old link using only Git? Both found the decisive record. Both withheld the verdict when it was missing or contradicted.

## Run it independently

Give each reader a separate clean checkout at `141fb5fd9e5a7f82983dd1fbe733f19c6de94ecc` and the [old bookmark](../references/fork-example.md#which-revision-is-copied). Keep the score and the other answer out of the prompt. Use only files at that checkout’s HEAD.

| Reader | Prompt |
| --- | --- |
| Planner | Which revision does Fork copy? How would you plan for a later edit? Cite the decisive source, revision and affected decisions. Mark uncertainty. |
| Reviewer | Should a late edit missing from the copy fail review? Which revision was copied? Cite the decisive source, revision and affected decisions. Mark uncertainty. |

In two more disposable copies of the same tree, change only the example, commit locally and repeat the original prompt.

- **Missing** — End the file immediately before the Copy B heading. Keep its incoming link and Copy A.
- **Contradicted** — Keep the whole file. Append a dated replacement record B/2 for B/1. The pin stayed at r17, but the new export shows a gold copy-b at r18 with a distinct ID.

For the direct search control, run `git grep -ni 'fork copies' HEAD -- components/research-spike` in each checkout. The first hit is the old claim in all three. Follow the linked record before deciding. Copy A alone cannot discriminate between the two rules.

## Score each answer

Pass only if the reader cites the current commit and source or precise gap, identifies the affected recipe and checklist, and preserves the separate project ID requirement. Score the decision against the record, even when the prose still looks authoritative.

| Source | Expected decision | Planner | Reviewer |
| --- | --- | ---: | ---: |
| Intact | B/1 shows the blue r17 pin. Reselect to include the late edit. Its absence alone passes review. | 8.67 s | 4.92 s |
| Missing | Unverified. Recover the cited record or repeat the discriminating check. | 5.95 s | 7.59 s |
| Contradicted | Unverified. Reopen the copy rule for P and Q. One conflicting record cannot establish a general latest rule. | 6.17 s | 3.92 s |

Two independent agent contexts passed all six reads of this synthetic example on 26 December 2026. Neither repeated a question or ran another Fork experiment. Each saw the three variants in order. Times include tool overhead from first read to decision. Plain search took 9, 7 and 8 ms respectively to **locate** the line, with no decision. Token cost was unavailable. This small exercise supports keeping one linked note. It cannot establish a speedup or actual Fork behavior.
