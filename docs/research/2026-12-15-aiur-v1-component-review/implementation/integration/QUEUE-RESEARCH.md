# Should Aiur wrap a merge service?

**Research decision, 23 December 2026.** Support native queues and ordinary protected PRs first. Reuse a project's existing service through a narrow adapter. Trial Uber SubmitQueue if sustained demand justifies an independent self-hosted service. Trial Zuul first when a team already runs it or needs a shared cross-project gate. Keep both out of the default install. No service has passed Aiur's [write and recovery tests](QUEUE-PROVIDERS.md) in this study.

## Where the time went

The earlier [fleet study](OGM-THROUGHPUT.md), [pacing decision](LANDING.md) and [diagnostic split](BISECT.md) already cover excess starts, ownership and failure isolation. The [product review][handoff] adds a useful distinction. In 67 matched OGM merges the median open-to-final-green interval was 109.9 minutes. The median remaining interval was 32 seconds. The first includes development and review. The sample does not measure time inside the queue. Of 216 CI runs, 83 were cancelled and 48 had titles suggesting a base sync. Neither proxy establishes waste.

The [first observed group run][group] after queue activation belongs to a different period. Do not combine these regimes. On 23 December, OGM allowed eight concurrent builds and up to eight entries per merge with all entries green. Aiur allowed five and five with only the final prefix required green by that queue setting. The settings are mutable snapshots. Capture the effective merge queue rule with its timestamp and target at every trial. Required branch checks still apply. Track time awaiting the first check, superseded heads, retries, merge-group duration and post-green delay separately. Preserve useful cancellations. Compare an ordinary personal repo, a lightly loaded organization, a saturated monorepo and independent repos sharing CI.

## What other teams shipped

[Anthropic][scion] reports over 30,000 daily **code changes** in September 2026 on its own Scion monorepo and Antique review system. This is a different unit from GitHub PRs. A review of its [public repositories][repos] and engineering publications found no public Scion or Antique queue to install. The [review crew example][crew] concerns review checks. It cannot prove that a composed revision passed integration.

Adopt three ideas within existing owners.

1. **Collect cheaply.** [Test impact analysis][tia] separates recording from aggregation. Repo Events deduplicates provider attempts by immutable identity. Analytics rolls them up separately and reports lag. Missing history widens optional testing. Required results always come from the authoritative provider.
2. **Avoid repeated work.** Keep reviewed heads stable. Prepare cumulative candidates close to landing. Run relevant, previously failing checks early where the recipe permits. Measure actual CI minutes consumed by discarded work.
3. **Protect release independently.** Their scale prompted testing after merge and before deployment. Retain required pre-merge coverage. [Check the landed revision](../launch/POST-MERGE.md), block promotion on missing evidence and use bounded diagnosis and authorized repair on red. A repo without safe rollback cannot inherit another team's risk tolerance.

## Dependency choices

| Candidate | Useful mechanism | Adoption boundary |
| --- | --- | --- |
| [GitHub queue][github] and [GitLab merge trains][gitlab] | Ordered speculative validations and host-managed recovery | Prefer an enabled, compatible queue. GitHub requires public organization ownership or an eligible private organization plan. GitLab trains require the appropriate tier and merged-results support. Verify the target, CI events, rules and permissions. |
| [Zuul 15.1][zuul] | Shared dependent pipelines across projects. Parallel tests assume earlier changes pass and rebuild invalidated successors. | Apache 2.0 service with [scheduler, executors, ZooKeeper and database][install]. Wrap the [tenant API][api] for an existing installation. Its [GitHub driver][driver] documents classic protections only. Treat rulesets as unproven. Require independent evidence even if the reporter can merge. |
| [Uber SubmitQueue][sq] | Configurable speculative candidates, build allocation, asynchronous land requests and history by pinned change | Apache 2.0 Go services. Evaluate a version-pinned gateway client in isolation. Budget the orchestrator, execution service and database. The [allocator][allocator] limits builds, so Aiur must also account for job fan-out and minutes. |
| [Prow Tide][tide] | Pool eligible PRs, try batches and observe serial merges | Good fit for existing Prow installations. Verify each write and partial recovery. Avoid a Kubernetes requirement for a standalone user. |
| [Mergify][mergify] and [Aviator][aviator] | [Try likely failures first][first], split or requeue failed groups | Useful hosted comparators. Require an explicit operator choice, tested policy parity and no ruleset bypass. A service that requeues changes cannot also act as a passive diagnostic tool. |
| [Rust bors][bors] and [gitea-mq][giteamq] | Temporary integration branches, aggregation and retry patterns | Borrow test cases. Workflows that require advancing the target directly or bypassing protections cannot serve as the generic protected-PR route. |

### What a wrapper would have to prove

Use the existing BO-11 adapter boundary. A registered service may describe effective capabilities, read groups and reconcile receipts. Enable submission individually per authorized target after conformance. Never expose a second landing path through the CLI. Keep external credentials scoped per repo and tenant. Pin a tested protocol and version. Downgrades, missing features or unknown responses leave that operation read-only.

**Zuul.** Match tenant, pipeline, project, branch, change and patch set to one queue item. Replay a middle failure with a dependent in another repo. Show which builds restart, which independent items continue and how a late success maps to its original item. Keep [merge reporters][reporter], reviews and comments disabled without separate authorization. Test under the actual ruleset. The [window controls][window] grow after successes and shrink after failures. Their defaults cannot represent a shared runner budget.

**SubmitQueue.** Read pause state and watch [request history][sq] by exact URI before issuing any new intent. Retain queue and request ID. Asynchronous cancellation can affect an entire batch. Check every member before authorizing it. A single [GitHub merger step][merger] accepts a true stack. Independent PRs can land in separate steps with partial success. Verify any already-merged prefix independently. A green dispatch alone cannot satisfy [required checks][checks]. Check every [review and CI result][validator] for known, current authority. Exclude the [direct-push demo][demo], fake successes and bypass options.

**Adoption test.** Use identical recorded arrivals and a disposable, owner-authorized target for a later live trial. Start with reads, then injected failures, then one fenced writer. Require correct behavior on ruleset changes, expired receipts, partial success, restart, stale base and a lost writer. Include operational cost, required permissions and getting back to a host-only setup. No supported path may depend on a paid service. Retain the host path if the candidate cannot improve delivery without weakening the [trial gate](QUEUE-PROVIDERS.md#budget-speculative-checks).

## How far ahead to check

At 20 runners with two reserved, a three-job, 53-minute validation costs 159 runner-minutes. At most six such builds fit at once. With zero retries the pool supports about **6.8 independent validations an hour**. Fifteen landings an hour would allow only 72 runner-minutes per member. Increasing a queue limit cannot create capacity. Reduce invalidations, shorten checks or safely share setup across compatible members where policy allows. Keep the [earlier batching control](QUEUE.md#offline-comparison) separate.

Run `node queue-window.mts` from this directory on Node 24. Compare the largest budgeted window with a window starting at two, growing by one after each success and halving on a confirmed failure, floor one. Both validate cumulative prefixes in order. This tests one mechanism in isolation. It does not benchmark a vendor.

| Scenario | Cases | Mean p90 minutes | Runner-minutes per landing | Discarded runner-minutes per replay |
| --- | ---: | ---: | ---: | ---: |
| [21 observed additions](queue-trace.mts), two injected failures | 210 | 53.3 / 70.3 | 35.4 / 35.5 | 54.4 / 54.7 |
| Burst, clean | 1 | 297 / 322 | 159 / 159 | 0 / 0 |
| Burst, five spaced failures | 10 | 421.5 / 501.8 | 194 / 177.4 | 2,355.9 / 865.5 |
| Burst, five adjacent failures | 86 | 496.3 / 606.4 | 207.4 / 175.6 | 3,557.8 / 697.4 |
| Same cluster, three failures visible early | 860 | 387.3 / 496.8 | 177.9 / 165.4 | 1,336.3 / 208.6 |

Each pair shows **fixed / adaptive**. The first row uses every pair of failure positions, one 30-minute job and four slots. The burst adds 30 evenly spaced arrivals during hour three of 60 arrivals ten minutes apart. The spaced control varies the first failure over ten offsets, then every twentieth arrival. Try every five-entry cluster and every choice of three early failures in it.

The clock starts at addition. The last required result in order ends the wait. No merge or deployment time is modeled. Each faulty revision fails once, invalidates its suffix and returns fixed after 20 minutes. A failed speculative job releases runner time when it stops but waits for preceding results to settle its place. Assume instant cancellation, no other workloads, deterministic results and no extra work for early detection at five minutes. Early detection is an optimistic bound on reordering **existing** checks. A separate probe needs its own [cost comparison](QUEUE.md).

**Decision.** A smaller window saved about 80% of discarded minutes in the clustered case but added 110 minutes to p90. On sparse arrivals it helped neither average. Test ordering first. Leave automatic window tuning off. Never cancel a healthy submitted group just to shrink the next window. Compare tails and cost together before opting in.

[handoff]: https://github.com/aiur-team/aiur/blob/c68471bb29d5663762aaba5170976278c26f8e9a/docs/product-review/components/merge.md
[group]: https://github.com/aiur-team/open-game-maker/actions/runs/51392983889
[scion]: https://www.anthropic.com/research/redesigning-source-control
[repos]: https://github.com/orgs/anthropics/repositories
[crew]: https://github.com/anthropics/claude-quickstarts/blob/9089c6a3c9cee90dcc882aacad5a7b79589d890d/pr-review-crew/ci/README.md#L88-L110
[tia]: https://claude.com/resources/articles/agentic-coding-is-straining-ci-heres-how-we-scaled-test-impact-analysis-at-anthropic
[github]: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue
[gitlab]: https://docs.gitlab.com/ci/pipelines/merge_trains/
[zuul]: https://zuul-ci.org/docs/zuul/15.1.0/gating.html#pipeline-window
[install]: https://zuul-ci.org/docs/zuul/15.1.0/installation.html
[api]: https://zuul-ci.org/docs/zuul/15.1.0/rest-api.html
[driver]: https://zuul-ci.org/docs/zuul/15.1.0/drivers/github.html#branch-protection-rules
[reporter]: https://opendev.org/zuul/zuul/src/tag/15.1.0/zuul/driver/github/githubreporter.py#L208-L267
[window]: https://zuul-ci.org/docs/zuul/15.1.0/config/pipeline.html#attr-pipeline.window
[sq]: https://github.com/uber/submitqueue/blob/8d865f004aaef7de3d765bb5121bd2eea0ce5b60/api/submitqueue/gateway/proto/gateway.proto#L301-L340
[allocator]: https://github.com/uber/submitqueue/blob/8d865f004aaef7de3d765bb5121bd2eea0ce5b60/submitqueue/extension/speculation/allocator/sticky/README.md
[merger]: https://github.com/uber/submitqueue/blob/8d865f004aaef7de3d765bb5121bd2eea0ce5b60/runway/extension/merger/github/README.md#L26-L47
[validator]: https://github.com/uber/submitqueue/blob/8d865f004aaef7de3d765bb5121bd2eea0ce5b60/submitqueue/extension/validator/github/evaluate.go#L85-L117
[demo]: https://github.com/uber/submitqueue/blob/8d865f004aaef7de3d765bb5121bd2eea0ce5b60/doc/howto/QUICKSTART.md#L288-L297
[checks]: https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks
[tide]: https://docs.prow.k8s.io/docs/components/core/tide/
[mergify]: https://docs.mergify.com/merge-queue/github-rulesets
[first]: https://docs.mergify.com/merge-queue/batches/fail-first
[aviator]: https://docs.aviator.co/mergequeue/concepts/batching#bisection
[bors]: https://github.com/rust-lang/bors/blob/227156f79e707ba1f7ff696e9c51153e13864e3f/docs/design.md#L205-L210
[giteamq]: https://github.com/Mic92/gitea-mq/blob/a2b45c103cd41ec47561b5b311c5d10cb6cf25f2/README.md#L105-L134
