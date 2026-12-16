# Verification notes for BO-01 through BO-19

[Audit rows](01-19.json) use the [December 16 checkout](https://github.com/aiur-team/aiur/commit/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd).
Paths and line anchors were checked against that commit. Run these from the repository root with the audit files present. Results below refer to Node 24.22.3 on Linux.

## Offline checks

These commands use fixtures, the repository and temporary directories. They require Bash, Make, Git, Node and Python 3. The claim test replaces the daemon call. The GitHub Access suite uses a stub for GitHub CLI.

```sh
R=docs/research/2026-12-15-aiur-v1-component-review
make -C packages/gh-access test
node --test packaging/npm/aiur-cli/test/claim.test.mjs
node --test --test-isolation=none scripts/review-policy/review-policy.test.mts \
  scripts/test-ticket-intake-policy.mts packages/aiur-commands/test/*.test.mjs
node packages/aiur-commands/examples/host.mjs --self-check
(cd analytics && PYTHONPATH=lib python3 -m unittest discover -s tests -p 'test_experiment*.py')
python3 scripts/test-check-pr-body.py \
  PrBodyGateTests.test_passes_live_head_and_body_to_shared_checker_and_preserves_failure \
  PrBodyGateTests.test_ui_pr_needs_existing_design_export_and_components_line
bash scripts/test-check-components.sh
bash scripts/test-check-file-size.sh
node "$R/audit/probes.mts"
```

| Scope | Observed result | Limit |
| --- | --- | --- |
| BO-02 | 10 tests passed, including concurrent reads, invalidation and fresh verdicts | No real quota or latency measurement |
| BO-03 | CLI fixture passed for claim, renewal, release and rework arguments | No competing hosts or remote writes |
| BO-05 | Five experiment schema and offline command tests passed | No factory trial |
| BO-08, BO-14, BO-15 | Four intake, 31 review and 28 widget tests passed, plus the host rendering example | No daemon, approvals or account permissions exercised |
| BO-10 | Both selected PR-body cases passed, including expected missing-design diagnostics | Full evidence checking needs Elixir |
| BO-12 | Component ownership and file-size guard fixtures passed | No full Elixir dependency analysis |
| BO-18, BO-19 | [Planner and workflow probes](probes.mts) passed | No live trigger or provider run |

The planner returned stable IDs within a UTC window and on repeated delivery. An unrelated topic produced no plan. The workflow probe completed both branches, replayed identical results, rejected changed results and recovered a waiting human gate from a file. This proves a round trip through storage. It leaves process death during a write and enforcement of the responder’s identity for further tests.

In a disposable copy, replacing the planner’s event ID with a constant failed the distinct-ID assertion. Separately removing the workflow’s changed-output rejection failed the expected-exception assertion. Both probes passed after restoring the copied files.

## Distribution checks

BO-04 used a clean copy of the source package. The following steps can contact npm. The 176 tests and the packed TypeScript consumer passed.

```sh
scratch=$(mktemp -d)
cp -R packages/aiur-contracts "$scratch/"
(cd "$scratch/aiur-contracts" && npm ci --ignore-scripts --no-audit --no-fund && npm test && npm run pack:check)
```

Public registry checks on December 16 returned 404 for `@aiur/contracts` and `@aiur/commands`. That leaves public installation unconfirmed. The inspected `aiur-cli@0.0.8` tarball exposed only the `aiur` executable and contained no `gh-access`. The [source manifest](../../../../packaging/npm/aiur-cli/package.json) at 0.0.9 adds that executable. Recheck when a new release appears.

```sh
npm view @aiur/contracts version
npm view @aiur/commands version
npm view aiur-cli version
npm view aiur-cli@0.0.8 bin
npm pack aiur-cli@0.0.8 --ignore-scripts --pack-destination "$scratch"
tar -ztf "$scratch/aiur-cli-0.0.8.tgz"
```

## Source and release limits

Compared the cited sources with the local [December 15 image tag revision](https://github.com/aiur-team/aiur/commit/53025474c89fd24eba04b10e4e889b9f9b6167bb). The later [conversation settings change](https://github.com/aiur-team/aiur/pull/9045) adds effort handling, while the runner still enters through ticket dispatch. A tag describes source provenance. It cannot establish which build a consumer runs.

BO-01, BO-06, BO-07, BO-09, BO-11, BO-13, BO-16 and BO-17 rely on inspected code, callers, package boundaries and existing test cases. Elixir, Mix and mise were unavailable for these checks. With the pinned toolchain, `bash scripts/check-backends-consumer.sh` exercises the isolated GitHub, Linear and journal examples. That script can fetch dependencies. No work was dispatched, merged or published during the audit.
