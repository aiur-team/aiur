# Where the merge queue actually waited

**Design follow-up · December 16, 2026.** Restore a current, healthy base and reserve capacity for a repair before adding workers or increasing batch width. Bisect a reproducible integration failure only after those controls pass. Keep one landing owner per protected target. Open Game Maker Core and Open Games use different integration paths.

[Current CI and a timed run](OGM-CI.md) · [Core batching](OGM-BATCH.md) · [Work in progress](OGM-FLOW.md) · [Game publication](OGM-GAMES.md) · [Split experiments](BISECT.md)

[December 16 follow-up](OGM-THROUGHPUT.md) updates admission, repair ownership and protected landing. The [regression cases](history/ogm.md) identify one owner per failure class and the downstream fixtures to test. Reuse the same evidence across affected tickets. A producer proves its contract once. A consumer tests its reaction without implementing the producer.

## What was measured

The [December 15 public report][report] covers seven days ending 06:40 UTC. Its timestamps, attempt counts and release observations use different cohorts. The audit checks the arithmetic against the daily rows and recounted all 427 failed workflows in the published appendix. The original live systems and unreported attempts were not resampled.

| Observation | Implication for V1 |
| --- | --- |
| [Core opened 516 PRs, merged 448 and closed 62 unmerged][flow]. Open inventory went from 8 to 14 with a peak of 144. Games opened 243, merged 250 and closed 12 unmerged, leaving 3 from 22. | Track arrivals, old work, cancellations and verified deliveries individually. A falling queue can mask abandoned changes. The open count includes drafts. |
| [The latest completed main verdict was red for 91.6 of 168 hours][red], including 41.3 continuous hours. Assigning the result at push time instead changes the total by 0.8 hours. | Surface the tested base, current tip, last healthy revision and observation time together. A previous green result cannot authorize a new tip. |
| [Core readiness to merge had a median of 130 minutes and p90 of 1,490 for 447 main merges][clocks]. From the final matched green workflow to merge, the median was 1.6 minutes, p90 4.6, for 337. | Investigate the time before green first. The unmatched 110 cannot be assumed green or failed. Never subtract these medians to allocate delay. Open work is censored. |
| [965 of 1,696 PR workflows were cancelled][runs]. A near-concurrent replacement was observed for 858. The sampled maximum job wait was 142.9 minutes. | Coalesce obsolete work by revision and retain consumed minutes. A cancellation count proves neither cause nor recoverable savings. Even a short test can wait behind superseded jobs. |
| [Games had 81 singletons among 110 logged batch launches][games]. Its integration checks used different capacity from Core. | Keep a singleton path. Making a repository public cannot accelerate an unchanged local gate. Separate validation, merge, publication and playable delivery. |

### Attribution has a ceiling

The [failed-run appendix][appendix] has 427 distinct IDs, 323 PR and 104 main. Among PR failures, 143 have the nearby main signature alone, five have that signature plus an explicit timeout, 167 have no assigned cause, five have a PR body failure and three have other individual labels. The latter comprise one timeout, one documented race and one browser-log match.

**260 starts during red main** measure exposure. **148 signature matches** compare normalized messages to a nearby main failure within a day. Neither count proves which PRs inherited that failure. The report does not give the intersection. Reproduce on the actual base and candidate before assigning repair work.

The failure rows name 243 first web shard failures, 199 second shard failures, 196 workspace failures and 174 CLI browser failures. **194 PR runs failed both web shards, and 115 failed all four named jobs.** Filing one ticket per failing job can multiply a single root cause. Group by check identity, test signature and exact revision. Keep independent failures visible within the group.

## Minimal decision sequence

1. **One read.** BO-17 and BO-02 take one scoped observation of main and PRs. Use events to wake the owner plus bounded catch-up. BO-06 keeps the newest applicable completed main verdict. Ignore older late successes. If eligibility is unknown, refresh once under budget. The dashboard consumes the observation without scheduling another read.
2. **One repair owner.** BO-08 reuses the repair for the same confirmed failure across successive tips in an unresolved incident. Keep evidence per revision. A verified recovery ends the incident. BO-30 keeps room for the repair within real capacity. Defer work that depends on the failed revision. Preserve unrelated work, feedback and independent games. Do not mass-cancel PRs merely because main was red. A recovery candidate must still pass normal repository protection.
3. **Refresh the actual candidate.** BO-26 records checkout tip and tested base. BO-10 rejects a result from before the repair even when its PR head is unchanged. Rerunning the same workflow usually retains its original SHA. Obtain a new combined candidate after a base change. BO-34 can use a bounded same-input retry to investigate a flake or infrastructure loss.
4. **Control intake.** Count a reservation or its corresponding PR once under the selected population rule. Check overlap with held and draft work even when excluded from the threshold. Serialize conflicting writes across tickets, including shared lockfiles. Freeing a worker does not resolve its PR. Rank repair ahead of speculative starts. Keep capacity, provider spend and GitHub allowance separate.
5. **Land under one authority.** Prefer the repository’s existing protected integration mechanism. Never race an independent writer against the same target. Pin heads, ordered members, base, resulting tree, policy and CI identity. Split only a proven failure under budget. Preserve the positions of survivors and revalidate them together after any exclusion. An uncertain reply blocks another submission until reconciliation.
6. **Verify per member.** Require target reachability and matched merge evidence for each member. Wake each dependent once. A merged batch does not prove each promised result exists. For a game, check the publisher’s inputs before landing and verify the released build separately.

## Challenge the throughput estimate

The report’s [648 per day][model] equals 12 clean members every 24 minutes at 90% occupancy. It assumes a backlog, no additional repair cost beyond that allowance, and capacity for the same checks. This is a capacity scenario. No such improvement was measured. The week averaged 73.7 Core arrivals per day across all targets. At that rate, starting with one ready item and even treating every arrival as compatible, the next three take about **59 minutes** at uniform spacing and the next eleven take **215 minutes**. Bursts and eligibility will differ.

Start with existing ready work, no forced minimum size and the current four-member cap where supported. Compare immediate dispatch with a bounded two-minute grouping window, including isolated singletons. Keep the window only if it improves time to verified delivery or reduces resource use without increasing tail delay. Bigger batches can lose all gains to waiting, repeated validation or coupled failures. Do not extrapolate a multiplier to Aiur.

## Smallest disproof

Replay one recorded arrival trace with a frozen base, same eligibility events, job costs and capacity. Compare current behavior, repair-first alone, bounded grouped validation and finally grouped validation plus bisection. Change one variable at a time. Repeat with low arrivals and a burst. Use a local fixture before any authorized live run.

- Start two hosts on a shared red base. Submit two PRs with the same symptom and an unrelated independent game. Expect one repair, one funded reservation and no speculative bisection. Deliver a late green for the previous base. It cannot release the affected work. A new candidate after repair can.
- Replay the same symptom on one PR against a passing base. Introduce an interaction requiring two members together. Isolate only where the evidence supports it. A lost probe reply after takeover must not double spend. No path may waive a required check.
- Include a missing release input, a blocked downstream artifact, a cancelled workflow with charged time and an open item at cutoff. Measure request-to-verified-delivery, ready age including censored work, p50 and p90 where supported, red duration, duplicate effects, wasted runner-minutes, retries, cost and intervention count. Reject any variant that accepts a stale result, loses work or regresses protected delivery. Keep native behavior on a tie.

## Recount the public evidence

Download the [pinned report][report] as raw Markdown outside the repository, then run `node ogm-check.mts /path/to/report.md` from this directory. [The checker](ogm-check.mts) verifies the original Git blob, each daily inventory balance, distinct run IDs, cause labels, overlapping job counts and capacity arithmetic. The aggregate review deliberately omits raw operational records. No live trials were initiated.

[report]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md
[flow]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L23-L39
[clocks]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L41-L52
[runs]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L56-L58
[red]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L71-L81
[games]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L85-L89
[appendix]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L151-L586
[model]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L11-L19
