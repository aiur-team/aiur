# What five additional checks caught

31 December 2026 · [Ranking](RULES.md) · [Pilot](PILOT.md) · [#10420](https://github.com/aiur-team/aiur/issues/10420)

**Keep four regression cases.** In [V1 at 8cbb5677](https://github.com/aiur-team/aiur/tree/8cbb5677b3af25c43b115b8bd0ede424b8a6b22c), each deliberate fault passed its existing test file (22 Models cases or eight Verify cases). The four additions passed on the unchanged implementation. On each faulty copy exactly its new case failed. This is a difference in test coverage. No change to either runtime was needed.

## Repeat the small check

In a trusted V1 checkout with Node 24, run `node --test components/group-providers/choose.test.ts components/verify/test/table.test.ts`. Expect 24 [Models](../../../components/group-providers/choose.test.ts) and 10 [Verify](../../../components/verify/test/table.test.ts) cases here. To challenge them, use a disposable copy for each change and rerun the affected file.

| Change only this decision | What must fail |
| --- | --- |
| Allow a paid retry to switch to an approved alternative when the original is exhausted. | Retry must wait. A fresh choice can use the alternative. |
| Allow the same switch when only the original payer withdraws approval. | Retry must wait even though the original still has funds. |
| Skip the validity check on the control's answer. | An omitted answer outside the two named examples must leave the result unverified. |
| Give the subject the same input object later used for the control. | An edit after computing the answer must never make a correct control look faulty. |

## What the wider comparison adds

Five workers reported these offline experiments against [8254c99d](https://github.com/aiur-team/aiur/tree/8254c99d4713c4a49920f1302d5af74792c3bd80). The counts below describe their runs. The local replay above covers only the four small cases. These studies used fixtures and did not establish field performance or a general proof.

| Rank and owner | Reported observation | Limit or next check |
| --- | --- | --- |
| 5 · [Budget](../../../components/spend-limits/reserve.test.ts#L387) | 3,400 two-process races on one SQLite file, 3,365 with overlap. No excess holds. Stops at 20 boundaries and 140 random times. | One study. An existing retry with spare capacity already detects a second debit. No new test. Multi-host storage remains untested. |
| 6 · [Merge](../2026-12-15-aiur-v1-component-review/implementation/components/BO-11.md#v1-11-c) | 100 true landings in 151,632 histories, 540 saved-result checks and nine deliberate faults detected. | Two individually convincing mappings can credit different PRs for one squash. Check saved identity across requests. Preserve [independent partial success](../../../components/merge-queue/src/observe-landing.test.ts#L134) when a sibling failed. |
| 7 · [API](../2026-12-15-aiur-v1-component-review/implementation/components/BO-46.md#v1-46-b) | 297 withdrawal points and a separate-process repeat. Removing the last check disclosed data at 38 points. Returning all fields exposed extra fields at 60. | A withdrawal after the final check depends on the host. Check nested content at its source. The first reference followed the code too closely and missed the missing check. |
| 8 · [Models](../2026-12-15-aiur-v1-component-review/implementation/components/BO-24.md#v1-24-a) | 4,879,616 combinations of up to three candidates, eight faults detected. | The initial reference allowed lower effort on retry. It was corrected after reading the implementation. Exercise actual funding and account changes before launch. |
| 11 · [Verify](../../spec/verify.md#typescript) | 1,171,017 comparisons over one to three rows with three possible answers, plus 77 unusual cases. All 14 faults detected after extending the inputs. | The author saw the control helper first. Different successful answers can pass a structural check. Review what the chosen examples mean. |

The reported effort was about five minutes each for Budget and Merge, three for API and four each for Models and Verify. Token use and human review time are unknown. Separate readers reproduced the boundary cases for ranks 6, 7, 8 and 11. Repeating a boundary case does not reproduce the entire sweep.
