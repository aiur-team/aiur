# Does Donate use the same decisions as other workers?

**Rechecked January 1, 2027 on [V1 2dcb0bf3](https://github.com/aiur-team/aiur/tree/2dcb0bf3992227c01002ec486bb5d8c5317b53f8)** · [Runnable comparison](recheck.mjs) · [Recorded output](RECHECK.txt)

Both divergences observed below have been corrected on the cases we could reproduce.

| Decision | What the recheck shows | Where the decision lives |
| --- | --- | --- |
| Which ticket comes next | Both callers chose #9061 with or without a recent courtesy comment. Both switched to #9176 on a real hold or a reversed equal-priority order. Shuffling the input rows did not change any answer. | The [contributor adapter](https://github.com/aiur-team/aiur/blob/2dcb0bf3992227c01002ec486bb5d8c5317b53f8/components/donate/plan.mjs#L193-L235) now calls the Scheduler through [#10533](https://github.com/aiur-team/aiur/pull/10533). |
| How long a reading is current | Both paths accepted 299,999 ms. At 300,000 ms and 300,001 ms both withheld an estimate. One stale reading among two was sufficient, in either position. | Donate supplies the age limit. [Quota Monitor](https://github.com/aiur-team/aiur/blob/2dcb0bf3992227c01002ec486bb5d8c5317b53f8/components/donate/allowance.mjs#L62-L73) classifies each reading through [#10565](https://github.com/aiur-team/aiur/pull/10565). [#10595](https://github.com/aiur-team/aiur/pull/10595) retains the agreed order for windows of equal duration. |

From a separate, clean V1 checkout at the revision above, set `study` to the absolute path of this folder. Run `node "$study/recheck.mjs"` with Node 24. The command uses the landed project code, synthetic accounts, local callback responses and a simulated worker offer. The fixture supplies approved project inputs and makes no reservation. The original script remains pinned to its original evidence.

### What still needs a real caller

- [#10603](https://github.com/aiur-team/aiur/issues/10603) owns assembly and the last recheck of current project terms. [#10580](https://github.com/aiur-team/aiur/issues/10580) covers both complete callers on one desk. [#10456](https://github.com/aiur-team/aiur/issues/10456) needs two actual contributor returns. A selected ticket alone proves none of these.
- [#10586](https://github.com/aiur-team/aiur/issues/10586) checks settlement against Usage. A provider must still supply real window identities and settled totals. The listener fixtures substitute those inputs. The test did not measure token use, run a live listener or assess every component.
- For future adapters, name the owner operation and run both callers on an input that can make them disagree. The [contribution guide](https://github.com/aiur-team/aiur/blob/2dcb0bf3992227c01002ec486bb5d8c5317b53f8/CONTRIBUTING.md#L50) already calls for that check.

## Original study at 72712664

1 January 2027 · [Trusted V1 at 72712664](https://github.com/aiur-team/aiur/tree/72712664023a320eaef96ea7c4b850b75aa37c3b) · [Observations](RESULTS.txt) · [Replay](compare.mjs) · [Inventory](INVENTORY.md)

**Two overlaps reproduced at that revision.** Donate independently selected the next ticket and classified how old a quota reading may be. Neither result establishes duplicate token accounting or a duplicate agent wake service. The landed helper still takes readings on standard input. It does not demonstrate end-to-end reuse of Usage, Budget or Listeners.

This study answers one question for the Donate, Scheduler, Usage and Listeners owners. When an agent offers capacity, which decisions already have an owner elsewhere in the factory? A similar name, two validations, a local adapter or an unused import is insufficient evidence. I looked for independent decisions on comparable inputs, changed one condition at a time and kept controls where both callers should agree.

## 1. Two paths choose the next ticket

The [CLI](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/components/donate/donate.mjs#L87-L95) asks [nextOffer](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/components/donate/plan.mjs#L80-L100) to pick work. The local helper reads an [offer subset and rollout rank](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/components/donate/plan.mjs#L25-L40), sorts eligible issues by label and historical rank, then deprioritizes recent start notes. The [Scheduler](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/components/group-scheduler/examples/maintainers.mts#L215-L241) selects work through placement using a supplied catalog. [Build Queue](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/components/group-queue/src/queue.ts#L182-L203) provides the ordered work. The [public contract](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/docs/spec/public-build-queue.md#L11-L21) assigns rank to the queue.

I passed the same two eligible original tasks to the trusted functions. Both were presented as open in a fake tracker, with one available coding worker, no outstanding PRs and no unmet inputs. The fixture supplies Scheduler with current queue positions to isolate the second selector. **It does not prove the deployed Scheduler reads the page.** The issue numbers identify test records, not live offers.

| Change | Queue first free | Scheduler | Donate |
| --- | ---: | ---: | ---: |
| P1 then P2 | 9061 | 9061 | 9061 |
| Add a five-second-old start comment on P1 | 9061 | 9061 | **9176** |
| Place a real hold on P1 | 9176 | 9176 | 9176 |
| Give both equal priority and reverse their queue order | 9176 | 9176 | **9061** |

Reversing tracker and job input order preserved every result. The comment creates no claim. A later eligible task can still win. The two equal-priority items also show why removing the courtesy preference alone cannot make the landed helper follow current queue edits.

**Scope of the finding.** This was deliberate standalone behavior. The [old spec](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/docs/spec/volunteer-agents.md#L19-L41) describes both the tie-break and courtesy preference. Its [test](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/components/donate/plan.test.mjs#L64-L93) expects the later choice. This is evidence of incompatible decisions after moving to one factory queue. It does not establish that a contributor ignored instructions.

**Correction and exit test.** One selector should consume the current queue, apply Build Order and live eligibility and return the decision for both workers. Retain start notes for display. Confirm the same ticket through both real callers without a test reconstructing the catalog. Then contend on a shared file and a serialized pair with a single Work Claims desk. Require one writer. Recheck on queue revision change. [#10456](https://github.com/aiur-team/aiur/issues/10456) and [#10488](https://github.com/aiur-team/aiur/issues/10488) track this work.

## 2. Two paths classify meter freshness

[Quota Monitor](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/components/group-quota/windows.ts#L31-L72) uses an exclusive maximum age. At the boundary it marks the reading stale and withholds remaining capacity. [Donate](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/components/donate/allowance.mjs#L25-L37) tests age independently, using an inclusive five-minute limit. Its [input guide](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/components/donate/USAGE.md#L60) says “at most five minutes”. Both implementations follow their own contracts.

The fixture uses identical dated weekly and five-hour balances, a fixed clock, 20% used (80% remaining), no previous donations and resets 16 and two hours away. Quota’s maximum age is 300,000 ms. Only the observation age changes.

| Age | Quota Monitor | Donate advisory preview |
| ---: | --- | --- |
| 299,999 ms | Fresh, 80% remaining | Positive |
| 300,000 ms | Stale, no usable balance | **Positive** |
| 300,001 ms | Stale, no usable balance | Refused |

These are different output types. A positive estimate is not a budget reservation or a start. The result isolates an **overlapping freshness check**, not disagreement about available token totals. The one-millisecond boundary is real. Whether the old inclusive convention was intentional for the standalone product is unresolved.

**Correction and exit test.** For connected work use the dated per-window status from [BO-23](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-23.md#L55-L67) before applying donor preferences. A local reserve may narrow capacity. It must never restore a window the shared reader considers unavailable. Keep separate reset times and account for already donated use. Repeat the three rows plus one fresh weekly window paired with a stale short window. A manual preview can remain available if explicitly advisory.

## What the comparison did not establish

| Question | Observed behavior and owner | Verdict |
| --- | --- | --- |
| Does Donate count tokens twice? | [Usage Ledger](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/components/group-usage/events.ts#L114-L145) records measurements and attributes attempts. [Runner’s installed example](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/scripts/packages/cases/accounting.test.mjs#L10-L27) passes the ledger operation through its host. [Donate preview](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/components/donate/preview.mjs#L5-L24) takes supplied percentages and keeps floors for later checks. | No second token ledger demonstrated. No automatic path from the shared meter into this helper established either. |
| Does it reserve the same funds twice? | [Budget](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/components/spend-limits/reserve.ts#L114-L138) reserves and [settles](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/components/spend-limits/settle.ts#L134-L155) usage. [Donate allowance](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/components/donate/allowance.mjs#L60-L75) returns an advisory ceiling. Two previews cannot establish a joint reservation. | Different responsibilities. Shared reservation before automated starts remains unproven. |
| Did Donate rebuild Listeners? | [Listeners](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/components/message-delivery/policy.ts#L34-L80) selects ping, wake, steer or queue. [Delivery](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/components/message-delivery/receipts.ts#L298-L321) records results. [Donate’s review watcher](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/components/donate/review.sh#L1-L22) reads a PR up to ten times. [Reminder](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/components/donate/donate.mjs#L77-L84) emits a calendar entry. | No duplicate session delivery or wake policy demonstrated. Foreground polling is a different operation. No automatic weekly wake demonstrated. |
| Should every schedule use the same clock? | [Triggers](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/components/group-triggers/plan.ts#L1-L40) supports UTC periods. Donate’s [tier calculation](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/components/donate/allowance.mjs#L38-L65) uses time remaining until the donor’s actual reset. | A weekly provider reset need not fall on Monday UTC. A donor preference is distinct from trigger delivery. |
| Is display another meter? | [Dashboard](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/components/dashboard/src/build-usage.ts#L38-L51) formats a supplied freshness label and expiry for viewing. | No independent dispatch decision found there. |

The [original division of work](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/docs/research/2026-12-17-volunteer-agents/OVERLAP.md#L5-L13) explicitly described a standalone helper. [The specification](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/docs/spec/volunteer-agents.md#L96-L104) describes integration as future work. Its [listener section](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/docs/spec/volunteer-agents.md#L142-L154) also distinguishes a wake from permission to spend. Treat those as target behavior.

### Unmerged work inspected separately

- [#10464 at 3033a321](https://github.com/aiur-team/aiur/blob/3033a321803b6b2eb17341dd1df2053cfab9d021/components/donate/plan.mjs#L145-L177) reads queue positions but still defers work after a courtesy note. The equal-priority reversal above applies to the **landed** helper. I did not run this branch or infer the same result for the revised reader.
- [Host proposal at 0744fbc0](https://github.com/aiur-team/aiur/blob/0744fbc0cb54504051a4582296d333022afacfa4/components/donate/host.mts#L274-L318) processes requests and returns on a timer. It is a lead-side loop. Its existence does not establish the donor client can receive a wake, check quota and start a confirmed job. A decisive field check needs a single approved event, one delivery receipt, one capacity decision and at most one start after restart.

## What this means for contribution checks

[Source standards](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/CONTRIBUTING.md#L98-L106) already call for one owner per rule. The strongest observed gap is that the local test endorses the old preference. The [planning skill](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/.agents/skills/aiur-ponytail/SKILL.md#L9-L14) says to find an owner. The [review skill](https://github.com/aiur-team/aiur/blob/72712664023a320eaef96ea7c4b850b75aa37c3b/.agents/skills/aiur-code-review/SKILL.md#L9-L16) asks about the caller and contract. Those prompts alone did not establish parity. All 87 selected tests passed alongside the differences above.

For the two confirmed overlaps, compare the same inputs through the owner and consumer when revising the relevant tests. Cite the actual owner operation and one result that would falsify the claim. Update the conflicting example and implementation together. Nothing in this evidence establishes that every ticket needs an additional review stage. The history available here is shallow and cannot establish who first introduced a rule or their intent.

## Reproduction and limits

Use Node 24 in a separate, clean, trusted V1 checkout at `72712664023a320eaef96ea7c4b850b75aa37c3b`. Set `study` to the absolute path of this report’s folder. Review the two scripts first.

```sh
node "$study/compare.mjs"
node "$study/inventory.mjs"
node --test --test-isolation=none components/donate/allowance.test.mjs components/donate/plan.test.mjs components/group-quota/windows.test.ts components/group-scheduler/examples/maintainers.test.mts components/message-delivery/policy.test.ts components/message-delivery/receipts.test.ts
```

[The replay](compare.mjs) asserts the historical observations, including disagreements. For a correction, use the same cases in the owning suites and assert the intended common outcomes. [Recorded output](RESULTS.txt). [Inventory code](inventory.mjs) and [48-group table](INVENTORY.md).

I screened 305 source files across the catalog for matching multi-line blocks. No cross-directory block met the stated threshold. This cannot detect most behavioral duplication. Examples were counted separately, tests excluded by filename, and runtime behavior was investigated selectively. The behavioral comparisons include the Scheduler example deliberately. This is not a certification of all components.

One local offline study, no live provider, worker dispatch, external installations or paid trials. The six selected suites passed 87 checks with zero skips. Tracker, worker availability and meter observations were fixtures. No submitted code was executed. Agent time and token cost were not independently metered. Revisit the findings when either pinned selector, freshness contract or host changes.
