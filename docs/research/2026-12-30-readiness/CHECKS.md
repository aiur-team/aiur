# What five additional checks caught

31 December 2026 · [Ranking](RULES.md) · [Pilot](PILOT.md) · [#10420](https://github.com/aiur-team/aiur/issues/10420)

**The first replay added four regression cases.** In [V1 at 8cbb5677](https://github.com/aiur-team/aiur/tree/8cbb5677b3af25c43b115b8bd0ede424b8a6b22c), each deliberate fault below passed its existing test file (22 Models cases or eight Verify cases). The four additions passed on the unchanged implementation. On each faulty copy exactly its new case failed. This is a difference in test coverage. No change to either runtime was needed.

## Repeat the small check

In a trusted checkout of [64ab5f84](https://github.com/aiur-team/aiur/tree/64ab5f84c0a2167c5102361053f5f5e5265ccb2d) with Node 24, run `node --test components/group-providers/choose.test.ts components/verify/test/table.test.ts`. The first replay left 24 [Models](../../../components/group-providers/choose.test.ts) and 10 [Verify](../../../components/verify/test/table.test.ts) cases. To challenge them, use a disposable copy for each change and rerun the affected file.

| Change only this decision | What must fail |
| --- | --- |
| Allow a paid retry to switch to an approved alternative when the original is exhausted. | Retry must wait. A fresh choice can use the alternative. |
| Allow the same switch when only the original payer withdraws approval. | Retry must wait even though the original still has funds. |
| Skip the validity check on the control's answer. | An omitted answer outside the two named examples must leave the result unverified. |
| Give the subject the same input object later used for the control. | An edit after computing the answer must never make a correct control look faulty. |

## Independent review and subscription retries

For [#10423](https://github.com/aiur-team/aiur/issues/10423), run `node --test components/review-policy/test/family.test.ts components/group-providers/choose.test.ts components/verify/test/table.test.ts`. On Node 24.22.3 all 49 passed (14 Review, 25 Models, 10 Verify). Each faulty copy below changed one decision in [Review](../../../components/review-policy/policy.ts) or [Models](../../../components/group-providers/choose.ts). Run just its affected test file, first with the tests at 64ab5f84 and then with the revised tests. **Seven of 11 changes escaped the earlier tests. The revised tests caught all 11.**

| Change made separately | Earlier result | Check that fails now |
| --- | --- | --- |
| Compare the reviewer family only with the first writer. | Caught | [All writer identities](../../../components/review-policy/test/family.test.ts) already puts a matching family last. |
| Compare only with the last writer. Reject every multi-writer change. Check for an unknown family only on the first writer. Accept spaces as a family. | Missed all four | The two-writer case rejects a match with the first writer, accepts distinct families, and rejects a second family of `null` or spaces. |
| Drop the separate author check. | Missed | A service author absent from the writer list can pass with an independent reviewer, but cannot review its own change. |
| Accept writers on an otherwise valid unassisted report. | Missed | The mechanical change case rejects that contradiction. |
| Let a retry switch from an exhausted subscription to a funded, approved API route. | Missed | Only a fresh choice can take the paid route. A retry must report exhaustion for the original and exclude the alternative. |
| Allow a paid retry to switch on exhaustion or on withdrawal of approval, tested separately. | Caught both | The original two paid cases still fail individually. |
| Remove the retry route check entirely. | Caught by four tests | Five now fail, covering the three funding cases, route identity and catalog changes. |

These checks take canonical model families, service identities, approvals and funding from the host. They exercise decisions only. They cannot establish the truth of those inputs or authorize a review, launch or charge.

## A worker loses its claim during a subscription command

[#10427](https://github.com/aiur-team/aiur/issues/10427) reproduced one finding from a separate study. On a disposable copy of [d0cc4b5f](https://github.com/aiur-team/aiur/tree/d0cc4b5f810adab858dcfec54e43a8fc3e697bf6), keep the entry check in [the binding](../../../components/event-journal/subscriptions.ts) but pass `current: () => true` to `openWatches`. Run `node --test components/event-journal/*.test.ts components/event-journal/test/*.test.ts`. All 82 original tests passed with that fault. With the revised [subscription tests](../../../components/event-journal/subscriptions.test.ts), three assertions failed. The CLI accepted an edit and returned a list after claim withdrawal. It also returned data from a replaced journal. All 86 passed on unchanged source with Node 24.22.3.

The fixture ends the claim during target authorization. A denied edit must leave both watches unchanged and no SQLite receipt. Four separate copies each failed one test when we skipped the journal identity check, omitted the final read permission check, retained old receipts or accepted an edit from the previous claim.

**Replay after transfer.** The old CLI gets `stale` for key `001`. Claim 2 adds optional interest with `001` (revision 2), then removes it with `002` (revision 3). Replaying `001` must return the revision 2 receipt, leave optional interest off at revision 3 and preserve both required watches. All eight subscription tests at [b7b826bd](https://github.com/aiur-team/aiur/tree/b7b826bd40cff119c60e2d000e601c4359add1fa) missed two faults in separate copies of [the edit rule](../../../components/event-journal/watchBook.ts). The revised transfer case caught both. Recomputing the add for claim 2 returned revision 4. Returning the saved receipt while restoring optional interest changed the watch list.

The [host](../../../components/event-journal/watches.ts) must serialize claim changes and keep authorization valid through commit or disclosure. The fixture uses local SQLite and simulated permissions. The ten [BO-16 model checks](../../formal/BO-16.mts) assume host coordination. Neither run exercises a distributed host or repeats the wider study.

## Validate CLI options before reading stdin

For [#10430](https://github.com/aiur-team/aiur/issues/10430), run `node --test components/cli/*.test.ts` on Node 24.22.3. All 36 unit tests passed on unchanged source. The [process tests](../../../components/cli/process.test.ts) call `runCli` with the real [order show](../../../components/group-build-order/planner/orderShow.ts) declaration and reader. A valid saved order produces one lookup, one load, one stdin read and one invocation.

We changed one decision per disposable copy. The 34 tests at [ab7d712e](https://github.com/aiur-team/aiur/tree/ab7d712ec2a881ccc887e025ddf2f9977cd1023b) missed six faults. The revised tests caught all six.

| Deliberate fault | What caught it |
| --- | --- |
| [Before dispatch](../../../components/cli/process.ts), drop `--workspace`, collapse repeated `--stdin`, keep only the last file, or prefer stdin over a conflicting file. | Each of the four commands must return status 2 and `usage` with zero reads, lookups, loads or invocations. |
| [During input](../../../components/cli/invoke.ts), read again on empty input or retry a failed stdin read. | Both copies read twice despite returning the expected errors. Empty input yields 2 and `usage`. A failed read yields 1 and `unavailable`. Neither invokes the reader. |

The [decoder tests](../../../components/cli/invoke.test.ts) already caught two further faults, dropping `--workspace` inside the decoder and retrying every failed read including files. Both also failed the new checks. The fixture simulates the installer and streams. The host bounds input size and lifetime. Authorization stays with the command owner and is outside this check. The six [BO-45 model checks](../../formal/BO-45.mts) cover command rules separately and assume the parser preserves every argument.

## What the wider comparison adds

Five workers reported these offline experiments against [8254c99d](https://github.com/aiur-team/aiur/tree/8254c99d4713c4a49920f1302d5af74792c3bd80). The local checks above only replay selected examples. These studies used fixtures and did not establish field performance or a general proof.

| Rank and owner | Reported observation | Limit or next check |
| --- | --- | --- |
| 5 · [Budget](../../../components/spend-limits/reserve.test.ts#L387) | 3,400 two-process races on one SQLite file, 3,365 with overlap. No excess holds. Stops at 20 boundaries and 140 random times. | One study. An existing retry with spare capacity already detects a second debit. No new test. Multi-host storage remains untested. |
| 6 · [Merge](../2026-12-15-aiur-v1-component-review/implementation/components/BO-11.md#v1-11-c) | 100 true landings in 151,632 histories, 540 saved-result checks and nine deliberate faults detected. | Two individually convincing mappings can credit different PRs for one squash. Check saved identity across requests. Preserve [independent partial success](../../../components/merge-queue/src/observe-landing.test.ts#L134) when a sibling failed. |
| 7 · [API](../2026-12-15-aiur-v1-component-review/implementation/components/BO-46.md#v1-46-b) | 297 withdrawal points and a separate-process repeat. Removing the last check disclosed data at 38 points. Returning all fields exposed extra fields at 60. | A withdrawal after the final check depends on the host. Check nested content at its source. The first reference followed the code too closely and missed the missing check. |
| 8 · [Models](../2026-12-15-aiur-v1-component-review/implementation/components/BO-24.md#v1-24-a) | 4,879,616 combinations of up to three candidates, eight faults detected. | The initial reference allowed lower effort on retry. It was corrected after reading the implementation. Exercise actual funding and account changes before launch. |
| 11 · [Verify](../../spec/verify.md#typescript) | 1,171,017 comparisons over one to three rows with three possible answers, plus 77 unusual cases. The study detected all 14 deliberate faults after extending its own inputs. | How many of the 14 the committed tests alone detect is unknown. The two Verify regressions above cover omitted answers and shared inputs. The author saw the control helper first. Different successful answers can pass a structural check. |

The reported effort was about five minutes each for Budget and Merge, three for API and four each for Models and Verify. Token use and human review time are unknown. Separate readers reproduced the boundary cases for ranks 6, 7, 8 and 11. Repeating a boundary case does not reproduce the entire sweep.
