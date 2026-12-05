# GitHub API budget

**Summary.** aiur uses GitHub as its database: issues, labels, PRs, reviews and `blocked_by` edges hold all ticket state. Every agent, poll and Executor command reads that state through one rate-limited API. The budget ran out many times. Each budget fix added a broker, a hold, a cache or a lease, and these became new sources of stalls.

## Evidence

### Incidents

| Date | What happened | Source |
| --- | --- | --- |
| 08-21 | GraphQL spend of 4,556 of 5,000 points in 22 min (about 12,200 per hour); full polling ran while webhooks were silent. The operator paused the fleet. | META/20260821T044500Z-graphql-budget-crisis.md |
| 08-21 | The App credential spent about 20,000 points per hour with 6 agents and emptied the pool in about 25 min. The Executor paused the fleet. Fixed on 08-22. | META/20260821T173000Z-app-pool-burns-20k-per-hour.md; META/20260822T083000Z-burn-solved-app-credentials.md |
| Aug | #1766: GraphQL point cost after #1663; fleet quota at 0 of 5,000. #2265: poll and webhook pipes bypassed the ResourceStore and made about 92% of GraphQL spend. | GH |
| Aug-Oct | 8 numbered "daemon-token repository exhaustion" waves; 96% of GraphQL spend unattributed at one point | META/findings.ndjson |
| 10-06 | A local shared-budget hold paused dispatch while GitHub still showed 4,447 of 5,000 left | META/20261006T095733Z-budget-hold-dispatch-pause.md |
| 10-15 | 605 `shared_budget` holds in 30 min | META/20261015T0641Z-hourly.md |
| 10-16 | Holds fired 50 to 150 times a minute after a start | META/20261016T174328Z-boot-crash-recovery.md |
| 10-20 | Fleet capped at 8 of 16 slots by the GitHub quota | META/20261020T044403Z-hourly.md |
| 11-30 | Executor bulk `gh` jobs drained the agent token to 56 of 5,000; the daemon refused dispatch | MEM/executor-bulk-gh-starves-fleet.md |
| 12-02 | #8534: daemon REST still drains, `open_pull_request_for_branch` at 1,230 calls per hour; #8108: orphaned budget lease renewers hold GitHub slots forever | GH |

### Counts

- 237 issue and PR titles mention budget, rate limit, secondary, GraphQL or REST (151 issues, 86 PRs). Peaks: Aug 71, Oct 112 (GH).
- 66 commit subjects on main name budget, rate limit, GraphQL or secondary limits (GIT).
- Last 4 days of alerts: 39 `quota.core.low`, 2 `quota.core.exhausted` (critical), 100 `budget_broker_retry` (ALERTS).
- #2714: the dispatch gate re-read `blocked_by` for every dependent on every tick. A later stale cache of the same data held dependents after their blocker closed; the Executor keeps a manual recipe for it (MEM/stale-blocked-by-cache-drop-recipe.md).

## Cost

- At least 2 full-fleet pauses (08-21) and repeated partial caps (10-20: half the slots).
- Hundreds of holds per hour at peak, each a delayed dispatch.
- Self-inflicted holds: on 10-06 the local hold stopped dispatch with 89% of the real budget unused.

## Observations

- The budget is a shared resource among the daemon, the agents and the Executor. No single owner meters it, so one actor can starve the others (11-30).
- Each fix added a layer: ResourceStore, budget broker, shared-budget holds, leases, ETag caches. The layers then failed on their own (stale holds, orphaned leases, stale caches).
- Using GitHub labels and issue fields as the state store makes every state read an API call. A local store of record with GitHub as a projection would remove most of this class. This is an observation, not a recommendation.
