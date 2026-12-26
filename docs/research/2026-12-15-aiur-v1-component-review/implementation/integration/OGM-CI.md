# Open Game Maker CI after the throughput study

**Measure the last required dependency before adding parallelism.** All three tracked changes reached Open Game Maker core. On one successful PR the slowest `gm-cli` job missed its target by 33 seconds, yet a web job finished later. Shortening that CLI job alone would have saved no wall time with the other job times held fixed.

## Two historical windows

The [December 14 study][early] sampled a 24-hour period ending at 22:00 UTC. It reports 148 runs, job timings from 25 completed runs and one detailed CLI log. Its 31.5-minute median covers finished runs. The [12–14 minute green-run forecast][forecast] is a prediction. The table records one green PR while the [narrative][red] says all failed or were cancelled. Preserve that discrepancy.

The [seven-day report][window] ends December 15 at 06:40 UTC. Its [core measurements][week] give 80.4 minutes median from creation to final update for successful PR runs, 59.1 for the latest attempt, and 1.6 minutes from final-head green to merge in 337 of 447 merges. The other 110 lack matched evidence. Different cohorts and clocks preclude a before/after comparison. The [07:00 main refresh][main-history] concerns a later branch observation. Neither window measures a week with all three changes deployed.

## Recheck at [core `306fc8f`][core]

| [Proposal][forecast] and disposition on December 15 UTC | What the pinned implementation establishes | Boundary |
| --- | --- | --- |
| **1** [#3025][i25] merged in [#3035][p35] at 00:14 | [Static gates][gates] precede build. [Workspace and browser jobs][consumers] and [ops][ops] wait for that build. [Voice][voice] and [handheld][handheld] skip at job level. [Tests][dependencies] cover the ordering. | These native jobs depend on change detection and may still run during a failing gate. [Advisory parity][parity] runs separately. A three-minute red verdict requires timing evidence. |
| **2** [#3026][i26] merged in [#3064][p64] at 07:52 | [Three explicit lists][shards] now contain 1, 2 and 20 CLI files. [Play area][play] combines two failures in one capture. [Image distortion][image] compares both treatments in one journey. | [Execution within each shard][config] stays serial across files. The [membership test][membership] lists only the top directory while Vitest matches recursively. Try adding a nested fixture. It must run exactly once. |
| **3–4** [#3027][i27] merged in [#3054][p54] at 08:37 | [PR change detection][changes] selects suites via [workspace dependency closure][closure]. Main pushes, merge groups and unavailable diffs select every browser shard. [One build][build] supplies a [shared archive][restore] to the three consumers. | [Path examples][paths] select two shards for web, four for CLI including packages, all six for SDK and none for docs. Selection assumes the declared graph and [shared paths][shared] cover every input. A change only to the restore action itself falls outside those prefixes. The archive expires after one day. |

The [aggregate check][aggregate] requires successful static gates and build. Browser skip requires a successful detector with an empty matrix. Game typecheck skip requires explicit exclusion. Voice and handheld accept a skip without independently checking selection. [Fixtures][skips] distinguish these cases. A green aggregate cannot tell an observer which tests ran.

## Independent check of one hosted attempt

[PR #3064][p64], [run 49481221522, attempt 1][attempt]. The public [attempt job list][jobs] (`GET /repos/its-everdred/open-game-maker/actions/runs/49481221522/attempts/1/jobs`) returned 16 jobs, 15 successful and one skipped. Sum of successful job execution was 7,356 seconds (122.6 job-minutes). The [first][one], [second][two] and [third][three] CLI shards took 753, 507 and 378 seconds respectively. Only two met the issue’s 720-second ceiling.

| Last-finishing dependency chain | Created to started (seconds) | Started to completed (seconds) |
| --- | ---: | ---: |
| Detect changes | 794 | 18 |
| Gates | 277 | 158 |
| Build | 276 | 182 |
| [Web 1/2][web] | 1,010 | 1,429 |
| [Required][required] | 3 | 3 |
| **Total** | **2,360** | **1,790** |

Recompute each column from the indicated timestamp differences. The adjacent jobs touch at their creation and predecessor completion times. First job creation to `required` completion was **69m 10s**, including **39m 20s** before jobs started. That interval includes scheduling delays and does not identify their cause. Do not sum overlapping jobs for wall time or infer billing from elapsed time. [Web rebalancing #3058][p58] merged later. This single run establishes neither present-day performance nor a causal improvement.

## Later coordination evidence

The [December coordination audits](../../../2026-12-23-coordination-overhead/SYNTHESIS.md) add a [delayed restart race](LANDING.md#before-a-delayed-retry), [setup and provider refusals](LANDING.md#classify-a-run-that-never-tested) and [external input changes](LANDING.md#pin-inputs-across-repositories). Use those checks for the later cases. Keep the earlier windows separate.

## Checks for existing Aiur tickets

1. **Preserve evidence across retries.** [V1-34-A](../tickets/V1-34-A.md), [V1-34-B](../tickets/V1-34-B.md) and [V1-10-C](../tickets/V1-10-C.md) must replay a gate failure with skipped downstream jobs, interrupted siblings and a late green from an older attempt. Keep the gate failure visible. Identify a run by repository, workflow, event, tested revision, run and attempt. [The batch reader][reader] looks up jobs by attempt but classifies a mixture of interruption and failure as retry in hosted-only mode. [Reruns preserve the original revision][reruns]. A changed base needs fresh integration evidence.
2. **Challenge an empty selection.** [V1-10-A](../tickets/V1-10-A.md) and [V1-10-B](../tickets/V1-10-B.md) must distinguish an intentional empty matrix, missing detection, a selected job that never ran and an expired build artifact. Compare a restore-only diff with a full validation. Reject a mismatched producer or digest. Preserve unreadable evidence as unknown.
3. **Recheck main and admission.** Proposals 5–6 concern priority and protection. The later report records a rules change and [148 PR runs with matching annotations, 167 PR failures unassigned][causes]. A signature match alone cannot blame main. For [V1-06-B](../tickets/V1-06-B.md) and [V1-11-A](../tickets/V1-11-A.md), replay a superseded push and a lagging verdict using the [checked ancestor fixture][ancestor]. Re-read current rules and exact candidate before admission. Neither PR success nor a previous green ancestor confirms the new tip. Preserve native checks and require a healthy base before [batch diagnosis](BISECT.md).
4. **Test the speed claim.** [V1-33-A](../tickets/V1-33-A.md) must compare fixed, matched cohorts by event, affected suites and load. Retain failed, cancelled and still-open cases, separate queue delay, execution, retries and final verification. Report request-to-verified-delivery p50/p90 alongside total job-minutes. Reject a faster-path proposal if full validation finds a missed regression or delivery time fails to improve.

[early]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-14-merge-throughput.md#L1-L15
[forecast]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-14-merge-throughput.md#L52-L67
[red]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-14-merge-throughput.md#L21-L24
[window]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L23-L25
[week]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L50-L58
[main-history]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L71-L72
[core]: https://github.com/its-everdred/open-game-maker/commit/306fc8f2a54a7898b4ec0d0013f09965c9949288
[gates]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/.github/workflows/ci.yml#L222-L278
[consumers]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/.github/workflows/ci.yml#L305-L366
[ops]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/.github/workflows/ci.yml#L410-L431
[voice]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/.github/workflows/ci.yml#L433-L438
[handheld]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/.github/workflows/ci.yml#L459-L464
[dependencies]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/packages/gm-cli/test/ci-gates.test.ts#L17-L48
[parity]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/.github/workflows/ci.yml#L173-L182
[shards]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/.github/browser-shards.json#L1-L23
[play]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/packages/gm-cli/test/play-area.browser.test.ts#L80-L97
[image]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/packages/gm-cli/test/image-distortion.browser.test.ts#L64-L82
[config]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/packages/gm-cli/vitest.browser.config.ts#L3-L10
[membership]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/packages/gm-cli/test/ci-gates.test.ts#L50-L66
[changes]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/.github/workflows/ci.yml#L56-L85
[closure]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/.github/scripts/browser-suites.mjs#L64-L98
[build]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/.github/workflows/ci.yml#L275-L303
[restore]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/.github/actions/restore-build/action.yml#L1-L12
[paths]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/test/browser-paths.sh#L29-L37
[shared]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/.github/scripts/browser-suites.mjs#L14-L30
[aggregate]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/.github/workflows/ci.yml#L519-L558
[skips]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/packages/gm-cli/test/ci-gates.test.ts#L170-L198
[reader]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/executor/core-batch-github.ts#L271-L314
[reruns]: https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs#about-re-running-workflows-and-jobs
[causes]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L71-L81
[ancestor]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/test/ci-main-base.sh#L49-L68
[i25]: https://github.com/its-everdred/open-game-maker/issues/3025
[i26]: https://github.com/its-everdred/open-game-maker/issues/3026
[i27]: https://github.com/its-everdred/open-game-maker/issues/3027
[p35]: https://github.com/its-everdred/open-game-maker/pull/3035
[p64]: https://github.com/its-everdred/open-game-maker/pull/3064
[p54]: https://github.com/its-everdred/open-game-maker/pull/3054
[p58]: https://github.com/its-everdred/open-game-maker/pull/3058
[attempt]: https://github.com/its-everdred/open-game-maker/actions/runs/49481221522/attempts/1
[jobs]: https://github.com/its-everdred/open-game-maker/actions/runs/49481221522/attempts/1
[one]: https://github.com/its-everdred/open-game-maker/actions/runs/49481221522/job/152338610825
[two]: https://github.com/its-everdred/open-game-maker/actions/runs/49481221522/job/152338610696
[three]: https://github.com/its-everdred/open-game-maker/actions/runs/49481221522/job/152338610736
[web]: https://github.com/its-everdred/open-game-maker/actions/runs/49481221522/job/152338610747
[required]: https://github.com/its-everdred/open-game-maker/actions/runs/49481221522/job/152358898801
