# Merge · Why branches keep chasing main

**Product design approved January 2, 2027. The refresh investigation remains open.** See [the new owner handoff](../2027-01-02-v1-research-handoff.md). Identify which actor forces updates during an OGM burst and measure the existing scheduling modes before adding infrastructure. The earlier checkpoint follows.

**Research checkpoint · 23 December 2026 · No sign-off.** [Card and component sources](../README.md#merge) · [BO-11](https://github.com/aiur-team/aiur/blob/996e89cb267d809d8d0f494d59427642f0d57255/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-11.md)

## Takeaways for the researcher

The clearest opportunity is to reduce waiting and repeated validation before a change gets its final green result. Keep reviewed PR heads stable when only the base moves. Test their integration against current main in one protected landing path. Verify the actual queue configuration before tuning it. No production changes or trials were made.

## 2026-12-23 · Repeated branch updates

**Question.** The reviewer sees bursts around 6–15 PRs per hour. A change starts from a recent main, gets updated for intervening merges and falls behind again during verification. They expect GitHub Merge Queue to be involved and asked how Google and Anthropic handle higher volume. This is a research request. No queue replacement or weaker gate was approved.

**Answer.** Starting on the newest revision is useful, but cannot keep a long-running check current. At 15 landings per hour, a 40-minute check spans roughly ten other landings if the pace holds. A policy that rewrites every branch after every advance can create more work than CI can finish. A conflict, a moved base and an author edit require different responses.

## What the public core repository shows

[Repository snapshot](https://github.com/its-everdred/open-game-maker/tree/4e138b1e9178d250cc6ad7382e4762821918e274) · [main rules, live](https://api.github.com/repos/its-everdred/open-game-maker/rules/branches/main) · [merge group runs, live](https://api.github.com/repos/its-everdred/open-game-maker/actions/runs?event=merge_group&per_page=10)

- The public main rules returned a PR requirement and the `required` check with strict branch freshness off. No native merge queue rule appeared. Actions returned zero merge_group runs. The [workflow](https://github.com/its-everdred/open-game-maker/blob/4e138b1e9178d250cc6ad7382e4762821918e274/.github/workflows/ci.yml) listens for merge_group. Listening alone does not enable GitHub’s queue.
- The [core batch design](https://github.com/its-everdred/open-game-maker/blob/4e138b1e9178d250cc6ad7382e4762821918e274/ops/patches/core-batch.md) tests a synthetic PR and retires it when main advances. [#4038](https://github.com/its-everdred/open-game-maker/pull/4038) failed its required check. [#4044](https://github.com/its-everdred/open-game-maker/pull/4044) merged. The repo also contains a [single-PR merge path](https://github.com/its-everdred/open-game-maker/blob/4e138b1e9178d250cc6ad7382e4762821918e274/ops/executor/ship-on-green.ts). Source alone cannot establish which processes were active simultaneously. Check whether individual landings invalidate pending batches. Other repositories and targets may differ.

### One-day sample

From 22 December 16:00 to 23 December 16:00 UTC, end exclusive. Public GitHub API snapshot taken shortly after the window. Core only.

| Observation | Interpretation |
| --- | --- |
| 69 PR records merged into main, peak 9 in a UTC clock hour | Includes synthetic PRs and members. These are not independent units of delivered work. |
| 216 PR workflow runs named ci on 90 branches, 82 successful, 51 failed, 83 cancelled | 38% cancelled. A cancellation may correctly stop obsolete work. The cause is not encoded in that count. |
| 48 of 216 head commit titles suggested a main sync across 33 branches. Nine branches had more than one | [#3247](https://github.com/its-everdred/open-game-maker/pull/3247) had eight such titles in 12 runs. Merge commits and rebases differ. This proxy cannot establish unnecessary updates or identify who ordered them. |
| 54 runs had at least one rerun, with 78 extra attempts recorded | Count retries separately from new commits. Successful single-attempt runs took a median 41.2 minutes including waits. |
| 67 merges had a successful final-head ci match before merge | Median opening to that workflow update was 109.9 minutes. Median from that update to merge was 32 seconds. The first interval was longer in 66 pairs. It includes development, review and waits. Neither interval isolates native queue time. |
| Main push ci runs had 53 cancellations, 12 successes and 3 failures | Confirm reliable coverage for the current release candidate before shifting more tests past merge. Superseded runs do not establish a bad main. |

[One slow first-attempt run](https://github.com/its-everdred/open-game-maker/actions/runs/51220520102) took 136 minutes. The first job waited 41 minutes. The three-second final required job waited another eight minutes. A [24-minute run](https://github.com/its-everdred/open-game-maker/actions/runs/51287507867) started promptly. Different work and time periods prevent attributing the entire difference to capacity. In the slow run, inspect scheduling between dependent stages before optimizing individual tests.

**Recount method.** Read the latest 100 closed PRs ordered by descending update, eight pages of 100 pull_request workflow runs and two pages of main push runs. Use unique run IDs and created_at for the run population, merged_at for the main PR population. For each merged PR use the latest successful ci updated_at on the same head SHA before merge in the fetched history. Do not count ci-python. For sync titles, look for merge, sync, rebase or update followed within 45 characters by main. Cancellations, syncs and reruns overlap. The sample is bounded and can change with later updates. Job timing examples came from a spread of nine successful runs. No runner utilization or causal claims follow from workflow elapsed times.

Earlier [Aiur throughput research](https://github.com/aiur-team/aiur/blob/996e89cb267d809d8d0f494d59427642f0d57255/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/OGM-THROUGHPUT.md) found 89.6 minutes from ready to green and 1.6 minutes from green to merge in 400 matched cases. That starts at ready, unlike the new opening-time measure. Both point toward investigating the pre-green interval.

## What scales elsewhere

- [Google, Continuous Integration](https://abseil.io/resources/swe-book/html/ch23.html). TAP handled over 50,000 unique changes per day. That measures changes processed, not a verified per-hour merge rate. Google selects fast, reliable checks before submission, runs wider affected tests afterward and accepts some rollbacks. Two independently green changes can interact across files. [Large-scale changes](https://abseil.io/resources/swe-book/html/ch22.html) describes sharing tests across related shards where interactions are rare.
- [Anthropic, Redesigning source control](https://www.anthropic.com/research/redesigning-source-control). Anthropic reports over 30,000 daily merges by September 2026. It describes the limits of a global merge lock and increased post-merge and pre-deploy validation. This relies on rapid repair and unusual infrastructure. A smaller team should establish detection and rollback first.
- [Anthropic, test impact analysis](https://claude.com/resources/articles/agentic-coding-is-straining-ci-heres-how-we-scaled-test-impact-analysis-at-anthropic). After a 25-fold rise in CI job volume, Anthropic separated event ingestion from maintaining test history. The transferable idea is to measure freshness of test-selection evidence. Missing evidence should expand testing.
- [GitHub’s queue guide](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue) and [internal experience](https://github.blog/engineering/engineering-principles/how-github-uses-merge-queue-to-ship-hundreds-of-changes-every-day/). GitHub can validate temporary ordered combinations without requiring each author to update their branch. Build concurrency limits simultaneous checks. Merge limits govern how many passing entries land together and do not combine CI builds.

## What to test next

1. Identify the actor behind each branch refresh. Record author change, actual conflict, branch rule, automated freshness policy or unknown. Separate queue admission, job-ready, job-start, final check and merge times. Distinguish late review from scarce runners.
2. Compare the present path with one landing owner per target. Use the native queue where available. Otherwise evaluate protected integration PRs. Keep reviewed heads unchanged on clean base drift. Rebuild the affected integration candidate and recheck current protections. Preserve explicit consent rules where a base change invalidates approval. Never treat a head-only match as proof the base stayed current.
3. Reserve CI capacity for the next eligible landing and repairs. Meter new starts by verified delivery capacity. Coalesce nonessential pushes while preserving recoverable branch milestones. Avoid turning every checkpoint into another full validation. Compare jobs that wait with jobs that execute before adding runners.
4. Replay A, B and C in order. With A landing, B clean and C conflicting, only C should require author intervention. If A and B fail together despite passing alone, isolate their interaction before blaming either. Preserve all required checks. Track p50/p95 ready-to-land time, runner-minutes per unique landed member, repeated syncs and post-merge failures under comparable load.

**Aiur fit.** [LANDING.md](https://github.com/aiur-team/aiur/blob/996e89cb267d809d8d0f494d59427642f0d57255/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/LANDING.md) and [QUEUE.md](https://github.com/aiur-team/aiur/blob/996e89cb267d809d8d0f494d59427642f0d57255/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/QUEUE.md) already propose much of this. Check BO-11 #9100–#9103, BO-34 CI, BO-06 Main Branch Health, BO-30 Scheduler, BO-33 Analytics and BO-39 Fleet. The Merge card’s first feature on main says “Queue the reviewed commit.” V1’s guide says “Test compatible PRs together.” Explain which path is in use at /#component/merge-queue and /docs/components/merge-queue. No implementation or spec change authorized.
