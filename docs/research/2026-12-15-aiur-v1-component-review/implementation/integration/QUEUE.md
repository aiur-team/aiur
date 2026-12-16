# When would one build for several branches beat GitHub?

**Recommendation for [Merge Queue](../components/BO-11.md) · 16 December 2026.** Recommend GitHub merge queue on eligible busy targets. Try to reduce redundant CI in the existing queue first. Keep one combined candidate as a comparison for scarce runners. The available evidence does not justify building or running another queue.

## What the agent tells the user

At setup, or when repeated updates are delaying ready work, check the actual target. [Setup](../../../../../.claude/skills/aiur-init/SKILL.md) and [Executor guidance](../../../../../.claude/skills/aiur-run/references/review-and-merge.md#choose-the-landing-path) carry the recommendation. The existing skills cover it without a new installer or service.

| Observation | Response |
| --- | --- |
| Eligible, several PRs keep updating against a moving base | Recommend the queue once. Name the branch, explain how combined checks protect it, and identify the administrator's next step. |
| Already required | Verify the group SHA gets every required result. Keep current approvals, holds and stack order. Report the first missing check or measured delay. |
| Unavailable or unknown | Explain the limitation and preserve the existing protected path. Do not assume a plan change, organization transfer or an alternate writer. |
| Different target branches or repositories | Run independent queues within shared capacity. Sequence dependent releases using verified commits. No cross-target atomic merge is implied. |

[Eligibility][eligibility] depends on ownership and plan. Actions needs [`merge_group`][setup] and external CI needs the temporary queue refs. A PR-only workflow can leave a queue waiting indefinitely. Use the [existing enqueue client](../../../../../src/lib/aiur/pr_merge/queue.ex) for its reviewed-head and entry identity checks. Enqueue alone proves no merge.

## What GitHub already combines

For three eligible heads A, B and C targeting the same branch, GitHub can test **base+A**, **base+A+B** and **base+A+B+C** concurrently. If A leaves, a result containing A no longer covers the survivors. [Native recovery][native] rebuilds affected combinations. Avoid manual queue jumps that cause more rebuilds.

[Build concurrency][knobs] bounds dispatched groups. Landing limits decide how many validated entries merge together and how long to wait for a minimum. Raising the minimum does **not** collapse the builds. Preserve the repository's policy on whether every prefix must pass. A combined success can hide an intermediate failure. Do not change that policy to win a comparison.

- On December 16 at 17:13 UTC [Aiur's effective main rules][rules] allowed five simultaneous builds, one to five entries per landing, zero minimum wait and HEADGREEN. This mutable observation describes allowed concurrency, not how many complete builds the runners can sustain.
- In [Aiur's October sample](../../../merge-policy/dynamic-queue.md#evidence-and-reproducible-queries) all three post-change landings matched builds started before the change. Both newer builds were incomplete at cutoff. The apparent increase in PRs per hour supplies no evidence of a faster setting.
- [Open Game Maker](OGM-THROUGHPUT.md#2-validate-once-at-the-right-time) has a protected batch path in source. Its observed non-strict rules were incompatible with that path. Results from an ineligible repository cannot establish a win against GitHub's queue.
- [Bors-NG][bors] accumulated waiting changes while the previous batch ran and bisected on failure. Its [maintainers recommend GitHub][retired]. Borrow the experiment, leaving direct branch updates out. A test-only combined build that still requires every native check adds work unless it avoids more expensive failures downstream.

## Offline comparison

Run `node queue-comparison.mts` here with Node 24. [The model](queue-comparison.mts) uses the spacing of 21 additions in the [saved timelines](../../../merge-policy/evidence.json) from 12:34 to 17:14 UTC on October 11. The timeline selection was incomplete. Reentries are distinct hypothetical arrivals. Assume every input is compatible, reviews are complete and no candidate fails or moves. Start empty and drain all events. No GitHub writes, CI launches or paid trials.

Each slot can run one **whole** build. The native baseline requests a cumulative build per arrival. The alternative tests one ordered candidate for up to four waiting heads when a slot frees. A third variant waits up to two minutes from the oldest arrival for four heads. Later groups include preceding work and wait for earlier results. These assumptions favor combination. A repository requiring separate prefix results cannot substitute one build.

**Illustrative results with fixed 30-minute builds.** Each cell shows build count and p90 minutes from addition until ordered checks are ready. These are simulated timings, excluding landing and deployment. They are not observed savings.

| Whole builds in parallel | Native prefixes | Combine waiting heads | Allow two minutes to fill |
| ---: | ---: | ---: | ---: |
| 1 | 21 / 346.5 | 10 / 56.5 | 10 / 58.2 |
| 2 | 21 / 79.5 | 17 / 47.8 | 17 / 40.9 |
| 5 | 21 / 30.0 | 21 / 30.0 | 20 / 32.0 |

With five slots, waiting saved one build and delayed the tail. With two slots the zero-wait advantage nearly vanished when each additional head added 15 minutes (p90 76.6). At 30 minutes extra it reversed (139.8). The script also varies service time to 10 and 60 minutes. Measure actual shared setup time and the union of affected suites before interpreting any difference. A shorter build count alone can be a loss.

## Smallest live comparison worth authorizing later

Use [#9103](https://github.com/aiur-team/aiur/issues/9103) for the observer fixture. It does not authorize a second writer. [#9100](https://github.com/aiur-team/aiur/issues/9100) still owns admission, [#9101](https://github.com/aiur-team/aiur/issues/9101) enqueue and [#9102](https://github.com/aiur-team/aiur/issues/9102) per-member proof.

1. **Qualify the policies.** Compare native concurrency one, tuned native concurrency within actual capacity, and one protected candidate containing up to four independent reviewed heads. Require the same checks, review scope, attribution, merge method and proof for every PR. If only a direct push, bypass, weaker check set or unchecked intermediate landing can make the combined arm work, reject it before timing. A local preflight may still be evaluated separately.
2. **Replay on isolated equivalent targets.** Freeze base, ordered heads, eligibility times, CI recipe, runner pool, cache state and permissions. Randomize arm order within paired repeats. Start with a singleton, a four-PR burst, and a sparse stream. Include a held or dependent parent, a changed head, a moved base, a lost acknowledgement, a middle failure, an interaction and a later fix masking an earlier error. Charge all retries and [bounded bisection](BISECT.md). Recheck survivors together and preserve one landing authority per target.
3. **Decide before switching.** Predeclare a worthwhile improvement and sample size from native variance. Require repeatable reductions in request-to-verified-delivery p90 against the best equivalent native setting. Report paired uncertainty, time to first landing, median, unfinished age, wrong landings, stalled work, recovery time, retries, interventions, API calls, tokens, runner-minutes and total cost including upkeep. Keep failures and censored work visible. Reject safety regressions or slower recovery. Stay native if coverage, cost or speed remains uncertain.

[eligibility]: https://github.com/github/docs/blob/b24dfe78beb9e3bb7e0b22e2199d8128078e7819/data/reusables/gated-features/merge-queue.md
[setup]: https://github.com/github/docs/blob/b24dfe78beb9e3bb7e0b22e2199d8128078e7819/content/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue.md#L23-L50
[knobs]: https://github.com/github/docs/blob/b24dfe78beb9e3bb7e0b22e2199d8128078e7819/content/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue.md#L51-L78
[native]: https://github.com/github/docs/blob/b24dfe78beb9e3bb7e0b22e2199d8128078e7819/content/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue.md#L79-L124
[rules]: https://api.github.com/repos/aiur-team/aiur/rules/branches/main
[bors]: https://github.com/bors-ng/bors-ng/blob/ca725797e53a88e954998de0bbb14a8a5acb13ab/README.md#L98-L137
[retired]: https://github.com/bors-ng/bors-ng/blob/ca725797e53a88e954998de0bbb14a8a5acb13ab/README.md#L1-L2
