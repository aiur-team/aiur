# Where can Aiur speed up GitHub’s merge queue?

**Updated decision, 23 December 2026.** [Choose a provider per target](QUEUE-PROVIDERS.md). Retain GitHub support. Include personal repositories through protected PRs and keep approval separate. [Compare services and speculative windows](QUEUE-RESEARCH.md) before adding infrastructure.

**GitHub study, 16 December 2026.** Use GitHub merge queue on eligible busy targets. Test whether Aiur can shorten stalls and catch costly interactions while GitHub still validates and lands every change. Compare a custom queue against the best measured combination. The available evidence does not justify running another queue.

[Review and merge authority](../launch/REVIEW-CYCLE.md#review-and-merge-authority) applies before any enqueue, including dependency fixes. A queue optimizes eligible work. It cannot grant approval.

For targets with confirmed absence of any active queue and sufficient protection, [prepare one protected batch](LANDING.md#land-a-batch). Keep submission manual unless the host enforces current inputs through the write.

## What the agent tells the user

At setup, or when repeated updates are delaying ready work, check the actual target. [Setup](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/.claude/skills/aiur-init/SKILL.md) and [Executor guidance](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/.claude/skills/aiur-run/references/review-and-merge.md#choose-the-landing-path) carry the recommendation. The existing skills cover it without a new installer or service.

| Observation | Response |
| --- | --- |
| Eligible, several PRs keep updating against a moving base | Recommend the queue once. Name the branch, explain how combined checks protect it, and identify the administrator's next step. |
| Already required | Verify the group SHA gets every required result. Keep current approvals, holds and stack order. Report the first missing check or measured delay. |
| Unavailable or unknown | Explain the limitation and preserve the existing protected path. Do not assume a plan change, organization transfer or an alternate writer. |
| Different target branches or repositories | Run independent queues within shared capacity. Sequence dependent releases using verified commits. No cross-target atomic merge is implied. |

[Eligibility][eligibility] depends on ownership and plan. Actions needs [`merge_group`][setup] and external CI needs the temporary queue refs. A PR-only workflow can leave a queue waiting indefinitely. Use the [existing enqueue client](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/pr_merge/queue.ex) for its reviewed-head and entry identity checks. Enqueue alone proves no merge.

## What GitHub already combines

For three eligible heads A, B and C targeting the same branch, GitHub can test **base+A**, **base+A+B** and **base+A+B+C** concurrently. If A leaves, a result containing A no longer covers the survivors. [Native recovery][native] rebuilds affected combinations. Avoid manual queue jumps that cause more rebuilds.

[Build concurrency][knobs] bounds dispatched groups. Landing limits decide how many validated entries merge together and how long to wait for a minimum. Raising the minimum does **not** collapse the builds. Preserve the repository's policy on whether every prefix must pass. A combined success can hide an intermediate failure. Do not change that policy to win a comparison.

- On December 16 at 17:13 UTC [Aiur’s branch rules][rules] (`GET /repos/aiur-team/aiur/rules/branches/main`) allowed five simultaneous builds, one to five entries per landing, zero minimum wait and HEADGREEN. This mutable observation describes allowed concurrency, not how many complete builds the runners can sustain.
- In [Aiur's October sample](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/merge-policy/dynamic-queue.md#evidence-and-reproducible-queries) all three post-change landings matched builds started before the change. Both newer builds were incomplete at cutoff. The apparent increase in PRs per hour supplies no evidence of a faster setting.
- [Open Game Maker](OGM-THROUGHPUT.md#2-validate-once-at-the-right-time) had a protected batch path in source. At the time of this study its rules were incompatible with that path. Keep those measurements separate from the [later native queue period](QUEUE-RESEARCH.md#where-the-time-went).
- [Bors-NG][bors] accumulated waiting changes while the previous batch ran and bisected on failure. Its [maintainers recommend GitHub][retired]. Borrow the experiment, leaving direct branch updates out. A test-only combined build that still requires every native check adds work unless it avoids more expensive failures downstream.

## What Aiur could add without owning the queue

Use the [Analytics and Optimize handoff](OPTIMIZE.md) for recurring delays. The [October recount](OPTIMIZE.md#when-optimize-must-stay-quiet) shows why the agent must check timestamps and exposure before opening a Request.

The [V0 incident log](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/2026-12-03-aiur-retrospective/04-merge-queue-and-ci.md#L11-L45) records three distinct failures. Eleven concurrent rebases flooded runners. Manual dequeues cancelled 15 group runs. A queue head waited about four hours with no group runs. Starting more jobs in all three cases would risk repeating the first two failures.

### First experiment · Explain the wait

Reuse the [V0 observation fields](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/landing_watch/merge_queue_head.ex#L31-L94) and [test cases](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/landing_watch/merge_queue_head_test.exs#L55-L108). Read the existing shared GitHub snapshot and check results once per refresh. Dashboard readers, agents and other machines consume the same evidence. Keep this in the queue observer. No second queue, per-view poller or extra ticket state.

| Evidence on the current target | Advice or test expectation |
| --- | --- |
| Entry exists, group SHA unavailable | Report that no group is visible. Never attribute a missing workflow from this alone. |
| Actions expected, same entry and group awaiting checks, suites explicitly empty | Time this condition from the first complete empty read. At the observation limit expose one unresolved case across machines. Inspect the group trigger. An unknown read, new identity or nonempty list resets this timer. |
| Some results present, one required check absent | Name the missing result and provider. Verify its configuration against the current group. |
| Matching job queued for a runner | Report job wait and recommend conserving capacity. Leave the entry and its position intact. |
| Reproducible group failure | Reuse matching results for [bounded bisection](BISECT.md). Route one confirmed shared defect to its owner. |

Replay the missing-run incident with two readers, a restart and a late result. Require one open diagnosis, resolution on matching evidence and zero queue writes. An observation deadline can expose uncertainty. It cannot authorize automatic re-enqueue. Compare time to correct diagnosis, missed stalls, duplicate alerts and API calls against GitHub alone.

### Second experiment · Check a risky combination early

Suppose A is queued and reviewed B changes the same contract on the same target. With spare capacity, simulate a cheap check of **base+A+B** in isolation before B enters. On a repeatable failure, advise B’s owner to investigate the interaction while A proceeds. A later change to the base, ordered membership, heads or test recipe invalidates that advice. A pass never satisfies a required group check.

Start by recording predictions without delaying submission. Compare them with eventual native results on matching inputs. Keep changed or missing outcomes separate. Only after a useful prediction rate is established, test acting on advice in paired fixtures. A future opt-in could pace Aiur’s own unsent work up to a fixed deadline measured from first eligibility. Never reorder or remove submitted entries. Skip optional work on an idle queue, scarce runners or missing optional data. Recheck mandatory review, dependency and hold evidence at admission even when the experiment is off.

## Offline comparison

Run `node queue-comparison.mts` here with Node 24. The [timing fixture](queue-trace.mts) is self-contained. To check it against a local copy of the pinned archive, run `node queue-trace.mts /path/to/evidence.json`. [The model](queue-comparison.mts) uses the spacing of 21 additions in the [saved timelines](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/merge-policy/evidence.json) from 12:34 to 17:14 UTC on October 11. The timeline selection was incomplete. Reentries are distinct hypothetical arrivals. Assume every input is compatible, reviews are complete and no candidate fails or moves. Start empty and drain all events. No GitHub writes, CI launches or paid trials.

Each slot can run one **whole** build. The native baseline requests a cumulative build per arrival. The alternative tests one ordered candidate for up to four waiting heads when a slot frees. A third variant waits up to two minutes from the oldest arrival for four heads. Later groups include preceding work and wait for earlier results. These assumptions favor combination. A repository requiring separate prefix results cannot substitute one build.

**Illustrative results with fixed 30-minute builds.** Each cell shows build count and p90 minutes from addition until ordered checks are ready. These are simulated timings, excluding landing and deployment. They are not observed savings.

| Whole builds in parallel | Native prefixes | Combine waiting heads | Allow two minutes to fill |
| ---: | ---: | ---: | ---: |
| 1 | 21 / 346.5 | 10 / 56.5 | 10 / 58.2 |
| 2 | 21 / 79.5 | 17 / 47.8 | 17 / 40.9 |
| 5 | 21 / 30.0 | 21 / 30.0 | 20 / 32.0 |

With five slots, waiting saved one build and delayed the tail. With two slots the zero-wait advantage nearly vanished when each additional head added 15 minutes (p90 76.6). At 30 minutes extra it reversed (139.8). The script also varies service time to 10 and 60 minutes. Measure actual shared setup time and the union of affected suites before interpreting any difference. A shorter build count alone can be a loss.

### When would the extra check pay for itself?

The clean-arrival replay above cannot estimate prevented failures. In a separate synthetic control, 20 candidate combinations each consume two runner-minutes for an early test. Both approaches still pay for 20 successful native builds. Suppose two additional failed attempts would each cost 30 runner-minutes. Charge identical repair work to both sides.

| Failed attempts actually prevented | Missed failures | Extra runner-minutes with Aiur |
| ---: | ---: | ---: |
| 0 | 2 | +40 |
| 1 | 1 | +10 |
| 2 | 0 | −20 |

The break-even rate is **2 / 30**, about 6.7% of tested combinations, assuming equal runner prices. Predictions alone prevent zero attempts. If a failing job stops after five minutes, even catching both loses 30 runner-minutes. Count actual avoided work, including partial runs, and charge for false alarms, investigation and time spent waiting. This is a cost threshold, not evidence of faster delivery.

## Smallest live comparison worth authorizing later

Use [#9103](https://github.com/aiur-team/aiur/issues/9103) for the observer fixture. It does not authorize a second writer. [#9100](https://github.com/aiur-team/aiur/issues/9100) still owns admission, [#9101](https://github.com/aiur-team/aiur/issues/9101) enqueue and [#9102](https://github.com/aiur-team/aiur/issues/9102) per-member proof.

1. **Isolate each change.** Establish GitHub’s baseline at concurrency one and at the best sustainable setting. Freeze that setting. Compare GitHub alone, then add shared diagnosis and early checking separately. Test the two together if each helps. Turn either off without touching GitHub. Separately qualify one protected candidate containing up to four independent reviewed heads. Require the same checks, review scope, attribution, merge method and proof for every PR. Reject any arm requiring direct pushes, bypasses or unchecked intermediate landings.
2. **Replay on isolated equivalent targets.** Freeze base, ordered heads, eligibility times, CI recipe, runner pool, cache state and permissions. Randomize arm order within paired repeats. Start with a singleton, a four-PR burst, and a sparse stream. Include a held or dependent parent, a changed head, a moved base, a lost acknowledgement, a middle failure, an interaction and a later fix masking an earlier error. Charge all retries and [bounded bisection](BISECT.md). Recheck survivors together and preserve one landing authority per target.
3. **Decide before switching.** Predeclare a worthwhile improvement and sample size from native variance. Measure request-to-verified-delivery p90 including every pre-enqueue delay. Record first eligibility separately to expose work moved outside the queue. Require repeatable improvement for each addition. A custom path must beat the strongest safe GitHub combination. Report paired uncertainty, time to first landing, median, unfinished age, false holds, wrong landings, stalls, recovery time, retries, interventions, API calls, tokens, runner-minutes and total cost including upkeep. Keep failures and censored work visible. Reject safety regressions or slower recovery. Drop any addition whose coverage, cost or speed remains uncertain.

[eligibility]: https://github.com/github/docs/blob/b24dfe78beb9e3bb7e0b22e2199d8128078e7819/data/reusables/gated-features/merge-queue.md
[setup]: https://github.com/github/docs/blob/b24dfe78beb9e3bb7e0b22e2199d8128078e7819/content/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue.md#L23-L50
[knobs]: https://github.com/github/docs/blob/b24dfe78beb9e3bb7e0b22e2199d8128078e7819/content/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue.md#L51-L78
[native]: https://github.com/github/docs/blob/b24dfe78beb9e3bb7e0b22e2199d8128078e7819/content/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue.md#L79-L124
[rules]: https://github.com/aiur-team/aiur/rules?ref=refs%2Fheads%2Fmain
[bors]: https://github.com/bors-ng/bors-ng/blob/ca725797e53a88e954998de0bbb14a8a5acb13ab/README.md#L98-L137
[retired]: https://github.com/bors-ng/bors-ng/blob/ca725797e53a88e954998de0bbb14a8a5acb13ab/README.md#L1-L2
