# What Open Game Maker already does when a batch fails

**Keep [BO-11](../components/BO-11.md) as the single landing owner.** Start with the existing protected queue and current base health. Borrow Open Game Maker’s survivor tests and per-member checks. A second landing service would compete for the same branch.

## Separate the shipped code from the pilot

[OGM #2876][initial] added ranked batches and local bisection. The [December 15 report][report] covered a [seven-day window ending at 06:40 UTC][window]. It described an unwired core lander and proposed replacing its direct branch update with a protected PR merge. [Issue #3067][issue] describes the incompatibility. [PR #3088][replacement] merged at 13:38 UTC that day and implemented the protected path. The pinned source below is OGM core at `306fc8f2`. Its code and fixture assertions are public. We did not run OGM, verify production activation or measure a speedup.

The [report’s priorities][report] still matter. The [latest completed main verdict][red] was red for 91.6 of 168 hours. The [ready-to-merge median][clocks] was 130 minutes across 447 core merges into main. The median from final green workflow to merge was 1.6 minutes for 337 matched PRs. These populations differ. Accelerating the final merge call alone leaves most of the observed delay unexplained.

The [separate Open Games process][report] averaged 1.30 PRs per successful batch. The core forecast of 648 landings per day assumed 12 clean changes every 24 minutes at 90% occupancy. Core [opened 73.7 PRs per day][arrivals]. The forecast describes sustained backlog capacity. No measured tenfold gain follows.

## Read the implementation and its limits together

| Public evidence | Consequence for Aiur |
| --- | --- |
| [Ranked intake][rank] checks candidates, fetches their heads and [reads reviews][reviews] before the [default four-member limit][cap] takes effect. [Fixtures][sizes] cover order, smaller caps and rejecting oversized pending work. | The cap limits batch size only. [Linked-ticket reads][linked] and [paginated check reads][checks] can scale with the entire backlog. Use an existing ranked snapshot for selection, bound fresh reads and report gaps. A partial ranking leaves earlier positions unresolved. |
| [Candidate selection][eligibility] excludes red members but can retain a pending check. [Approval requirements][reviews] depend on changed paths. [Pending batches][holds] recheck the member heads, reviews and holds. | Preserve Aiur’s own admission rules. Keep every required review and check tied to each head, even if the batch passes. Recheck changed holds before a probe or merge. |
| [Recursive split][split] carries the passing left prefix into the right test. A failing addition gets a solo check when possible. The local path checks main before returning an isolated failure. [Fixtures][interactions] cover retesting the combined survivors and deferring an interaction without a rework comment. [A rejected parent][stack] must stay out of a child’s batch. | OGM tries to retain a viable prefix. [Aiur’s proposed split](BISECT.md) instead probes independent halves on one fixed base to isolate a reproducer. A half missing a required parent is inconclusive. Always test the eventual ordered combination. |
| [Local tests][local] can narrow to affected packages or select no work. [Hosted checks][hosted] also cover browser and other jobs. [Runner fixtures][infra] distinguish interrupted jobs and unavailable infrastructure. [Hosted failures][hostedRed] are remembered by base and ordered member heads. | Local green cannot explain a failing hosted-only test. A hosted singleton can go directly to rework. Its remembered key omits workflow, environment and attempt identity. Require the same failing check and inputs. Keep incomplete observations and suspected flakes out of automatic blame. |
| [One pending receipt][pending] can defer selection while [hosted validation waits][wait]. The [protected merge][merge] requires up-to-date checks, matches the synthetic PR head and verifies merge parents, resulting tree and each member’s original head and merged state. [Tests][landing] retain pending evidence during delayed confirmation and [rebuild after a base race][race]. | A delayed check or missing member confirmation can occupy the only lane. Expose the reason and age, then reconcile by receipt. Reuse the proof shape where the repository permits merge commits. A native squash queue needs its own per-member target proof. |

## Smallest changes to test

1. **Protect repair capacity first.** Feed [exact-tip evidence](../tickets/V1-06-A.md) into [admission](../tickets/V1-11-A.md). With a failing base, prioritize a fix or revert under ordinary review and protection. Do not spend the diagnostic budget reproducing the same failure across queued PRs. Treat stale or missing base results as unknown. Let a ready singleton proceed after a short bounded wait. Try the report’s two-to-five-minute ceiling with up to four independent changes before considering larger groups.
2. **Count repeated work.** Trace three independent heads ABC with B faulty through the [local split][split] using the [fixture’s failure rule][fake]. With no prior hosted failure and no conflicts, the logical tests are ABC, A, ABC, AB, B, base, AC. Carrying A into the right half repeats ABC. This source trace has no runtime measurement. Count a matching repeat against the confirmation budget. Reuse a prior result only if the tested inputs match and it is not the independent confirmation. Keep full required checks on AC.
3. **Exercise both algorithms on the same evidence.** Extend the [existing observer fixture](../tickets/V1-11-D.md) with a B/C interaction, a child of a rejected parent, an interrupted hosted run and an advanced base. Compare native recovery, OGM’s retained prefix and the bounded split by time to verified landing, p90 ready wait, probes and job-minutes per landed PR, unresolved work and wrong assignments. Report open and failed runs too. Prefer native recovery when it gives equal outcomes for less work.

[initial]: https://github.com/its-everdred/open-game-maker/pull/2876
[issue]: https://github.com/its-everdred/open-game-maker/issues/3067
[replacement]: https://github.com/its-everdred/open-game-maker/pull/3088
[report]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L11-L21
[window]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L23-L25
[red]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L71-L71
[clocks]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L41-L52
[arrivals]: https://github.com/its-everdred/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L39-L39
[rank]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/executor/core-batch.ts#L287-L323
[reviews]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/executor/core-batch.ts#L399-L414
[eligibility]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/executor/core-batch-github.ts#L225-L242
[holds]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/executor/core-batch.ts#L211-L232
[cap]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/executor/core-batch.ts#L42-L42
[sizes]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/test/fixtures/core-batch-landing.mjs#L167-L207
[linked]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/executor/core-batch-github.ts#L208-L230
[checks]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/executor/core-batch-github.ts#L271-L299
[split]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/executor/core-batch.ts#L421-L499
[interactions]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/test/fixtures/core-batch.mjs#L488-L532
[stack]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/test/fixtures/core-batch.mjs#L611-L623
[local]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/executor/core-batch-ci.sh#L24-L45
[hosted]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/.github/workflows/ci.yml#L519-L546
[infra]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/test/fixtures/core-batch.mjs#L637-L676
[hostedRed]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/executor/core-batch.ts#L156-L173
[pending]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/executor/core-batch.ts#L508-L525
[wait]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/executor/core-batch.ts#L249-L264
[merge]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/executor/core-batch-github.ts#L114-L160
[landing]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/test/fixtures/core-batch-landing.mjs#L54-L99
[race]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/test/fixtures/core-batch-landing.mjs#L142-L165
[fake]: https://github.com/its-everdred/open-game-maker/blob/306fc8f2a54a7898b4ec0d0013f09965c9949288/ops/test/fixtures/core-batch.mjs#L239-L259
