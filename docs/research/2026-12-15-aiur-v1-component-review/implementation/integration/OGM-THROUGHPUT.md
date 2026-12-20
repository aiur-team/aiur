# Stop the backlog before it becomes rework

**December 16 follow-up for Aiur V1.** Start by controlling the flow of changes into verification. Keep a place for repairs, and give one owner responsibility for each protected branch. Check the current integration candidate when its turn comes. Widening batches and adding agents can increase the amount of invalidated work.

[Original study][study] · [Pinned data][data] · [Offline recount](ogm-throughput.mts) · [Opening failures](ogm-signals.json) · [Earlier study](OGM.md) · [Ticket tests](history/ogm.md)

The new window runs from December 9 00:00 to December 16 16:00 UTC. It overlaps the seven days in the [December 15 analysis](OGM.md). The PR tables select changes targeting main. Keep the two windows separate. All proposals below are research, with no change to live landers, rules or dispatch.

## Where the time went

- **Intake outran verification.** Core opened 563 PRs, merged 514 and closed 44 without merging. The [daily rows][daily] and [hourly observations][hour] agree on December 12. **43 + 169 − 82 − 2 = 128** open, including seven drafts. The overview says 15 at the start. Across December 12–13 the net increase was 11 in 48 hours after four unmerged closures. The 128 hourly peak and the earlier all-target peak of 144 are different measurements.
- **A fresh start did not preserve freshness.** Of 506 Core PRs opened and merged in the window, 222 showed zero lag at open, no recorded force push and no reopen. Of 215 with a second measurement, **198 were behind by merge time**. Seven are unknown. Within the 222, a sync appeared on 2 of 65 with fewer than five main advances versus 32 of 52 with at least twenty. A long or difficult change can both wait and need more updates. The association does not identify an optimal update interval.
- **Most matched PRs waited longer for green.** Joining [Core PRs][core] and [workflow rows][ci] by number and merge time gives 401 final-head success matches. One precedes the last ready transition. For the 400 ordered rows, compute ready-to-merge minus green-to-merge **per PR**. Median ready-to-green was 89.6 minutes and median green-to-merge was 1.6. In 390 of 400 the first interval was longer. Preserve the other tail, including old greens awaiting review. The 113 unmatched merges account for 477 of 886 cancellations in merged rows. They cannot be treated as fast paths or presumed bypasses.
- **Large abandoned changes dominated one rework measure.** Of 44 unmerged closures, the 17 changing over 100 files carry 300 of the 355 sync occurrences. Shared stack history can be counted more than once. Of 700 concurrent pairs touching `GameScreen.tsx`, 422 included a PR closed without merging. Neither overlap nor a sync proves conflict. Thirty-eight Core lists are incomplete. Avoid a blanket file lock learned from these pairs.

[Method limits][method] matter. Fork lag uses the first retained commit and first-parent history. At-open lag is not a worker launch clock. Movement can include the merge itself. Sync counts use merge parents or a message pattern. The field called pushes counts timeline commits. The [collection query][fetch] bounds files, commits and events and can miss older carry-in work. A PR workflow's final update [matched by head][match] with two minutes of tolerance is only a proxy for green. These intervals include review, scheduling and execution. Instrument those clocks separately in a pilot.

## What actually started the red periods

The [published verdict intervals][red] sum to **102.77 red hours in 184** using rounded durations. Five periods of at least four hours contributed 69.61 hours. Thirty under one hour contributed only 8.98. All 49 recoveries begin on a different SHA from the opening failure. New pushes can supersede untested commits.

For each period, the audit checked the opening failed workflow against GitHub Actions. The [54 failed jobs](ogm-signals.json) exclude the aggregate check. Forty-three web jobs appear across 42 opening workflows. Three files appear in 34 distinct workflows, counting a file once per run even if two tests failed.

| Web test file | Distinct opening runs | Example |
| --- | ---: | --- |
| `app-switch-pause.spec.ts` | 15 | [Pause across an app switch](https://github.com/its-everdred/open-game-maker/actions/runs/48577558232/job/149262339159) |
| `local-stack.case.ts` | 10 | [New Game against the local stack](https://github.com/its-everdred/open-game-maker/actions/runs/48939521164/job/150547257667) |
| `build-chat.spec.ts` | 9 | [Build chat](https://github.com/its-everdred/open-game-maker/actions/runs/48414472954/job/148698808693) |

Prioritize these reproductions by recurrence. Prioritize sustained outages by duration. The first failure guides diagnosis. Its revision cannot establish which change caused the whole period.

| Red hours | First red revision | First job evidence and next control |
| ---: | --- | --- |
| 5.51 | [#2365][m1] | [App-switch pause](https://github.com/its-everdred/open-game-maker/actions/runs/48577558232/job/149262339159) timed out waiting on a predicate. Repeat that interaction on parent and candidate. |
| 4.02 | [#2575][m2] | [Chromium setup](https://github.com/its-everdred/open-game-maker/actions/runs/48931514482/job/150494672965) failed fetching a package with HTTP 403. Verify runner provisioning before assigning code repair. |
| 12.66 | [#2549][m3] | [Local-stack test](https://github.com/its-everdred/open-game-maker/actions/runs/48939521164/job/150547257667) hit its eight-minute timeout. Compare API readiness and the same viewport under matched load. |
| 41.31 | [#2852][m4] | [CLI tests](https://github.com/its-everdred/open-game-maker/actions/runs/49060649864/job/150951906207) missed the expected image and layout diagnostics. The layout case reported an unavailable executable. Verify test prerequisites and reproduce each failure independently. Later failures in this window had other signatures. |
| 6.11 | [#3029][m5] | [Moderation focus](https://github.com/its-everdred/open-game-maker/actions/runs/49436011893/job/152182545013) failed. The next green revision matches [#3059](https://github.com/its-everdred/open-game-maker/pull/3059), which fixed focus restoration. This supports a repair link without assigning the regression to the preceding timeout change. |

The [94 of 703 split-web PR job failures][jobs] with a success on the same head are a **different population**. The [proxy][proxy] does not require later success, the same base or the same job. Their IDs are absent from that table. Do not equate these with the 43 main jobs or declare a test flaky on this evidence. [OGM #3085](https://github.com/its-everdred/open-game-maker/pull/3085) already separated six test and project pairs. Keep required checks intact. Any future quarantine belongs to the repository owner with a named repair, visible runs and an expiry.

## What to change in the existing contracts

### 1. Bound new work across machines

Keep [the coordinated reservation](OGM-FLOW.md) for disjoint writers racing the last place. Use one decision at dispatch, reused by CLI and optional Executor. An external launcher that ignores it prevents a hard fleet guarantee. Reconcile excess without cancelling running work. Preserve independent repository capacity and a way to repair the affected base even during a freeze.

Test the [reported freeze][freeze] as one optional repository policy. Stop **new** work on red, **more than 12** open non-drafts or **more than three** conflicts. Test equality and one beyond. Unknown coverage cannot authorize affected starts. A non-draft hold remains counted, a draft is excluded from that threshold, and both still contribute to overlap. At 12 a separate hard limit of 12 would already refuse a thirteenth reservation. Do not substitute that policy silently. Count each reservation once until its PR replaces it.

Across 184 hourly samples, non-drafts exceeded 12 in 92. Counting all PRs instead triggers in 149. At 14:00 on December 9 Core had six non-drafts, then 22 PRs opened in an hour and the next sample had 26 non-drafts. A periodic flag alone cannot coordinate admission. These readings describe queue pressure. They cannot predict how many jobs would be saved. The tables lack historical mergeability to replay the full conflict rule. Record transitions on the existing budgeted observation path, with time, head, base and unknown gaps. No viewer-triggered polling.

Preserve holds on stacked ancestors, even if the parent is missing from the proposed batch. Prove ancestry again after release. Keep independent reviews moving. Declare parent edges before opening parallel tickets. In OGM, test generating CLI references and template copies from one source, splitting screen notes by owner and moving independent edits out of the shared screen. Require identical generated output. Reserve only unavoidable overlapping writes. Treat truncated paths and renames as incomplete until resolved.

### 2. Validate once at the right time

The [study][landing] reports 211 refused attempts across 21 PRs. [The polling code][poll] takes the first named result. Aiur V0 [classifies contexts][classify] by name and app, then [subtracts successes][pending] from required names. An old success and a new pending attempt can satisfy that subtraction in isolation. This is a reducer counterexample, with no claim that GitHub accepted a stale write.

Resolve the expected check producer, workflow, tested tree, base, head and latest applicable attempt. Permute the rows. A pending replacement, missing page or ambiguous order stays unresolved. After an explicit refusal, retain the reason and suppress a repeat write until new evidence restores eligibility. After an uncertain response reconcile the original operation first. Renewing a timer or changing machines grants no authority.

[PR #3088][batch] already replaced the direct branch update in the study's own source revision. [Batch selection][batchCall] rejects unselected embedded changes. [The merge adapter][batchRule] requires strict freshness, merges a protected PR by head, then verifies parents, tree and members. A read of [main’s effective rules][rules] (`GET /repos/its-everdred/open-game-maker/rules/branches/main`) on December 16 at 17:01 UTC still showed a required PR and non-strict `required`, with no merge queue. This observation can change. It explains why the source alone cannot establish a usable path. Aiur's [current rule summary][ruleRead] also omits strictness.

Use a native protected queue when supported. Otherwise require a demonstrated server-side current-base guarantee at the write before enabling unattended landing. A head match or last-second read alone leaves a race. Without that guarantee stay read-only and explain the limitation. No bypass, second writer, assumed organization migration or automatic rules change. The [39 post-batch refusals affecting 34 PRs][drain] belong to Core's drain. Never transfer a combined green to a different intermediate tree.

When main advances, invalidate only affected candidate evidence. The landing owner recomposes on entry after holds clear. Do not push into running CI, mass-close and reopen, or sync every N commits. A rerun on the old integration tree cannot certify a new base. After a repair, retest eligible work in capacity order, retaining age. Prefer immediate singletons. Compare a two-minute wait only under a compatible backlog. [Bisect](BISECT.md) only a repeatable failure with healthy controls. Compare the last known good base, candidate alone and ordered combination. If several main commits were skipped, bound the suspect interval before attributing a cause.

### 3. Keep one repair through an outage

[Main watch][fixer] already searches for a signature or overlapping test but keys a new filing by signature and SHA. Simulate two observers with stale search results seeing the same confirmed failure on successive tips. Group by repository, target and reproducible failure within the unresolved incident. Keep distinct revision evidence under one owner. Do not group by exit status or shard alone. A different symptom gets independent triage. An intervening verified recovery permits a new incident. With unknown continuity, reconcile before filing again. A repeated setup error can need a runner repair instead of an agent editing a PR.

### 4. Validate Games without moving its lock blindly

Of [123 Games launches][games], 102 were singletons. The median start-to-merges-done proxy was 10.8 minutes among 118 measured launches. Five lack a marker. Nineteen of 130 test sets returned nonzero. All 39 merged Core bumps in the Games PR table touch the shared lockfile. Keep bump invalidation in the same target owner. Do not add the Core refusals to Games outcomes.

The apparent effect of load depends on the sample window. For singletons with one test set, median time was 7.30 minutes at load ≤60 (50 observations) and 11.35 above 60 (48). Restrict to December 9–13 and both medians are **11.3** (21 and 41 respectively). The mix changed. Before moving validation, randomize the same green and formerly red trees between authorized private runners with matched inputs. Include transfer, queue wait and competing work. Advance the Core pin mid-test and reject the old receipt. Retain one merger and measure before shortening the lock.

[Publication rows][publish] show 299 failed attempts in 479, including 255 of 271 on December 14–16. Only 51 [first-failure matches][reasons] were recorded separately. [The parser][host] cannot join them to each attempt or prove the exact cutoff. Do not infer 299 defects or a preventable fraction. Use the [existing project preflight](OGM-GAMES.md) on each landable tree. One deterministic rejection blocks retries for the same game, channel, artifact, inputs, policy and validator until the cause changes. A transport timeout needs receipt reconciliation. Neither blocks an independently verified game. Still check the serving build and playable launch.

## Smallest decision experiment

Replay one recorded burst with the same requests and fixed verification capacity. Compare existing behavior, open-PR overlap alone, then overlap plus the explicit pressure rule. Keep the arrivals that would have been deferred on the clock. Race two hosts, include one held ancestor, change the base during submission and inject one unrelated failing check. Separately compare exact-candidate retesting with the existing protected mechanism under identical rules. No live writes or paid runs.

Reject a stale landing, duplicate grant, lost hold, missing repair, starvation or suppressed independent failure. Measure request-to-verified-delivery p50 and p90, unfinished age, conflict work, queue wait versus execution, cancelled minutes, attempts, API reads, interventions, tokens and cost. Keep the simpler passing variant unless repeated matched trials improve delivery or recovery without increasing the other costs beyond an agreed budget. The current data proves no speedup or universal limit.

## Reproduce

Using Node 24 in this directory, run `node ogm-throughput.mts /path/to/2026-12-16-merge-throughput/data` on the [original files][data] with byte-preserving line endings. The checker verifies Git blob IDs for all 20 CSVs and recomputes the selected counts and matched comparisons. It makes no network calls.

[Opening signals](ogm-signals.json) are a small derived index. For each failure interval in [main verdicts][red], inspect the first run's latest failed jobs, excluding the aggregate. Read test failure headings or the failed setup step. Use `https://github.com/its-everdred/open-game-maker/actions/runs/{run}/job/{job}`. The checker compares the indexed job names and counts to the intervals. It cannot reconstruct expired logs, resample private hosts or infer flake rates. Work still outstanding includes same-input reproduction, full job queue timestamps, missing conflict transitions and authorized two-host trials.

[study]: https://github.com/its-everdred/open-game-maker/blob/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/docs/research/2026-12-16-merge-throughput/README.md
[data]: https://github.com/its-everdred/open-game-maker/tree/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/docs/research/2026-12-16-merge-throughput/data
[daily]: https://github.com/its-everdred/open-game-maker/blob/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/docs/research/2026-12-16-merge-throughput/data/daily_summary.csv
[hour]: https://github.com/its-everdred/open-game-maker/blob/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/docs/research/2026-12-16-merge-throughput/data/open_queue_hourly.csv
[core]: https://github.com/its-everdred/open-game-maker/blob/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/docs/research/2026-12-16-merge-throughput/data/prs_core.csv
[ci]: https://github.com/its-everdred/open-game-maker/blob/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/docs/research/2026-12-16-merge-throughput/data/core_merged_ci.csv
[method]: https://github.com/its-everdred/open-game-maker/blob/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/docs/research/2026-12-16-merge-throughput/scripts/analyze.py#L67-L109
[fetch]: https://github.com/its-everdred/open-game-maker/blob/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/docs/research/2026-12-16-merge-throughput/scripts/fetch_prs.py#L14-L24
[match]: https://github.com/its-everdred/open-game-maker/blob/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/docs/research/2026-12-16-merge-throughput/scripts/analyze.py#L251-L270
[red]: https://github.com/its-everdred/open-game-maker/blob/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/docs/research/2026-12-16-merge-throughput/data/main_verdicts.csv
[jobs]: https://github.com/its-everdred/open-game-maker/blob/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/docs/research/2026-12-16-merge-throughput/data/failed_jobs.csv
[proxy]: https://github.com/its-everdred/open-game-maker/blob/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/docs/research/2026-12-16-merge-throughput/scripts/analyze.py#L237-L249
[freeze]: https://github.com/its-everdred/open-game-maker/blob/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/docs/research/2026-12-16-merge-throughput/README.md#L81-L85
[landing]: https://github.com/its-everdred/open-game-maker/blob/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/docs/research/2026-12-16-merge-throughput/README.md#L246-L251
[poll]: https://github.com/its-everdred/open-game-maker/blob/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/ops/executor/ship-on-green.ts#L48-L77
[classify]: https://github.com/aiur-team/aiur/blob/3061bea2a70e43f7fd0993188b2b34c8ef95f4ae/src/lib/aiur/pr_merge/checks.ex#L28-L44
[pending]: https://github.com/aiur-team/aiur/blob/3061bea2a70e43f7fd0993188b2b34c8ef95f4ae/src/lib/aiur/pr_merge/gate.ex#L21-L22
[batch]: https://github.com/its-everdred/open-game-maker/pull/3088
[batchCall]: https://github.com/its-everdred/open-game-maker/blob/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/ops/executor/core-batch.ts#L269-L284
[batchRule]: https://github.com/its-everdred/open-game-maker/blob/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/ops/executor/core-batch-github.ts#L114-L160
[rules]: https://github.com/its-everdred/open-game-maker/rules?ref=refs%2Fheads%2Fmain
[ruleRead]: https://github.com/aiur-team/aiur/blob/3061bea2a70e43f7fd0993188b2b34c8ef95f4ae/src/lib/aiur/pr_merge/rules.ex#L51-L59
[drain]: https://github.com/its-everdred/open-game-maker/blob/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/docs/research/2026-12-16-merge-throughput/data/drain_sendback_reasons.csv
[fixer]: https://github.com/aiur-team/aiur/blob/3061bea2a70e43f7fd0993188b2b34c8ef95f4ae/src/lib/aiur/main_watch/fixer.ex#L63-L74
[games]: https://github.com/its-everdred/open-game-maker/blob/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/docs/research/2026-12-16-merge-throughput/data/og_batches.csv
[publish]: https://github.com/its-everdred/open-game-maker/blob/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/docs/research/2026-12-16-merge-throughput/data/publishes_daily.csv
[reasons]: https://github.com/its-everdred/open-game-maker/blob/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/docs/research/2026-12-16-merge-throughput/data/publish_fail_reasons.csv
[host]: https://github.com/its-everdred/open-game-maker/blob/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/docs/research/2026-12-16-merge-throughput/scripts/parse_host_logs.py#L79-L100
[m1]: https://github.com/its-everdred/open-game-maker/commit/ba9bf560dbf20b2324a1c71e3ffdd730e1a7cf86
[m2]: https://github.com/its-everdred/open-game-maker/commit/9f57b95edf764cd0ffff55acc8b7c7b839b385b6
[m3]: https://github.com/its-everdred/open-game-maker/commit/b7bfe35a6f1f1b0c740d8c0df9f165c339ac2fa0
[m4]: https://github.com/its-everdred/open-game-maker/commit/9293210a167ee13cfc56fda3811270bf22701228
[m5]: https://github.com/its-everdred/open-game-maker/commit/761beee2ace73628b67c02c7308d4051786fa0c5
