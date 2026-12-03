# CI failure evidence

GitHub App installs need `Checks: Read`. Failed ExUnit shards emit `aiur-test-failure` annotations with classification, exact test identity and repository-relative source path/line when ExUnit reports them. Annotations are capped at nine tests plus a truncation notice.

`Aiur.CI.FailureDigest.build(sha)` returns checks/URLs, tests/paths, signature and `truncated`/`flake_only`/`test_only` flags. An observed GitHub Actions check can trigger a retry even if the PR changed the test or the check has no annotations. Test annotations let Aiur name the tests after their jobs pass on a retry.

Known flakes match the SHA-specific file or an open `flake` issue (whole line or Markdown code); `aiur init` provisions the label. Unknown reads, truncation and independent check errors are never flake-only. `aiur-derived-failure` names upstream checks: rollups are flake-only only when every named check is proven flake-only.

Signatures exclude proven flakes. ResourceStore caches completed evidence by SHA/check identities; reruns refresh and failed reads retry. Open flake issues are shared for 60 seconds. Reads use caller `ci_failure_digest`, never Actions logs; no quota saving is claimed.

Failed-job recovery requires Actions read/write. Test failures get up to `agent.ci_recovery_max_per_head` retry rounds on the same head (default 2, maximum 10). The per-poll and hourly limits and the three-handoff bound still apply. A run GET returning 403/404 or a denied rerun POST raises one attention and permits normal rework.

For an approved PR with auto-merge or a merge-queue entry, current-head failures route to rework only when every failed check is PR-caused. Aiur first disables auto-merge or removes the queue entry, then names the failed jobs in the handoff. Inherited or unknown failures stay held. Cancelled and infrastructure failures keep their bounded rerun path.

Before routing an approved red PR outside the queue, Aiur checks whether each failed required check ran against an older ancestor of the current base and passed on the exact current base. It reads the original base SHA from the Actions run, so a delayed or rerun job keeps its original attribution.

With that evidence, the landing watcher requests one head-pinned branch update under the shared requeue cap and holds the failure out of rework.

Any other recovery stop raises its attention and routes a red head to rework. A rerun in flight, or an approved head with an unreadable landing state, holds instead. A transient GitHub error holds ten minutes, then retries once before routing; an Actions 403 or 404 routes at once. A hold recorded before the head went red does not mask a later failure.

With `merge_policy.main_watch.enabled`, a red head routes only when the PR caused it: a failing check passed on the base commit in MainWatch history, or never ran there. If the base is unrecorded, a check absent from all history still routes.

Executor sweep names failed checks and their cause: PR-caused, inherited, infra, or unknown. It reports red checks only from an exact-head CI observation less than five minutes old. Missing or stale reads are omitted. PR attribution needs evidence for the exact base SHA; otherwise it stays unknown.

Otherwise it holds with one `base_inherited` or `base_unknown` attention, re-checked every poll. A `base_unknown` hold routes the red after one hour, because MainWatch may never record that base.

The landing watcher checks the latest PR workflow named `ci` for a ready PR with red CI and either auto-merge armed or approval at the current head. Outside the merge queue, it revalidates the head and requests one whole-workflow rerun if an attempt's job timed out.

A job with a cancelled conclusion needs a GitHub timeout annotation. A newer run or a changed head supersedes the old cancellation.

Each request spends a slot from the shared cap of four automatic requeues per 15 minutes. A full cap defers the request to a later poll. If the rerun is also cancelled, the watcher raises one attention for that run. The PR-body workflow leaves cancelled runs untouched.

For linked tickets, the CI poller and landing watcher share a claim on the workflow run so they cannot both retry it. If the attempt number has not advanced ten minutes after the watcher reserves a rerun, it raises one attention for the unconfirmed submission.

The CI poller keeps cancellation-only required checks in CI wait, including an aggregate gate that reports failure because its inputs were cancelled. It reruns the whole workflow once after confirming a job timeout on the current attempt.

A second cancellation raises one attention naming the workflow. The journal counts these retries separately from failed CI/rework handoffs.

When a head has no checks, Aiur looks for the latest PR Actions run for each workflow on that head and branch. It can retry a completed unsuccessful run. A cancelled run needs job timeout evidence. The recovery journal limits these lookups to one per ten minutes per head, including across daemon restarts.

If a follow-up lookup still finds no matching run after ten minutes, Aiur raises one attention for that head and keeps checking at the same cadence. Ordinary CI polling continues. Infrastructure and test failures use the failed-job recovery policy above.

On a successful retry, Aiur records the test identity, head SHA and workflow attempts in one repair issue per test. A later push starts a different series. The PR needs every required check to pass before merge.

GitHub Actions reruns carry the same source revision and triggering ref as the original run. Differences in runner state or external dependencies can still affect the result. [GitHub Actions reruns](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs)

If the same required failures appear on the PR head and the exact PR base, Aiur can return a rework ticket to human review without a new push. This requires matching check names, sources, failure conclusions and diagnostics. The normal merge checks still apply.

## Local runners

A trusted local runner can call `aiur ci-report FILE` after each test attempt. Run the command on the daemon host in the matching project. Each report covers one test and includes its attempts in execution order. For example:

```json
{
  "pr": 42,
  "test": "ExampleTest :: sometimes fails",
  "attempts": [
    {
      "head": "0123456789abcdef0123456789abcdef01234567",
      "inputs": "sha256:runner-config-and-dependencies",
      "run": "local-run-452",
      "attempt": 1,
      "verdict": "failure",
      "executed": true
    }
  ]
}
```

Use the checked-out PR head and a fingerprint of the input configuration, test selection and dependencies. Keep the run identifier across retries and give each new series a unique identifier. Report actual test executions. The daemon rejects reports whose last attempt targets an old head or a closed PR.

On `retry`, rerun the test with the same inputs, append the new attempt and submit again. On `failed`, keep the check red. On `passed` or `suspected_flake`, use the runner's normal pass path. Aiur files or updates the same repair issue used for hosted CI when consecutive attempts show a failure followed by a pass on unchanged inputs.

For a repair, include `"repair_issue": 123` and submit the attempts that target the reported test. Before handing off the repair PR, obtain `repair_verified` with `agent.flake_repair_passes` consecutive passes (default 3, maximum 50) on that PR head. A push requires fresh evidence.

Each consecutive result must come from an execution of the test. Skips and empty test selections do not qualify.
