# Verification notes for BO-20 through BO-39

[Audit rows](20-39.json) cover the [PR revision](https://github.com/aiur-team/aiur/commit/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd) as inspected on 2026-12-16. Run commands from the repository root in Bash. The fixtures use temporary paths and require no paid providers, ticket changes or remote gateways.

## Gateway follow-up

The [gateway replay](../implementation/integration/GATEWAYS.md#offline-replays) corrects the original BO-30 interpretation. V0 stores a weight (BO-29) and passes weighted allocator tests. The broker still calls strict priority. The same check exposes a tighter parent limit (BO-28). Registration and shared placement have different prerequisites (BO-38). The source revision and status totals are unchanged.

## Which version exposes each operation?

The [source launcher](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packaging/npm/aiur-cli/libexec/aiur-engine.sh) is ahead of the published package inspected. Its [manifest](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packaging/npm/aiur-cli/package.json) says 0.0.9. Use [scripts/aiurdev](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/scripts/aiurdev) with the matching development release to target that source. A command found here may be missing from a previously installed CLI.

| Read | Published aiur-cli 0.0.8 launcher | Inspected source |
| --- | --- | --- |
| Message | Send with an optional message ID | Adds receipt lookup with `message --status` |
| Usage | `usage` accepts no arguments | Provider filter, JSON and deprecated `ticket-usage` alias |
| Status | `status` accepts no arguments | JSON and reconciled gateway selection |
| Attention | `commands` and `alerts --needs-attention` | Adds the singular `command` interface |
| Configuration and placement | No `config explain`, `queue show`, `--project` or gateway selectors | Explicit project selection, source explanation and gateway reads |

These are launcher comparisons. No platform daemon was installed. The public tarball SHA-256 was `9cc46a2fb6a5bff23d2affb49a51a255bf37d0e9f8fb6a6dc3522c04803799db`. This step reads npm without executing package scripts.

```sh
scratch=$(mktemp -d)
npm pack aiur-cli@0.0.8 --ignore-scripts --pack-destination "$scratch"
sha256sum "$scratch/aiur-cli-0.0.8.tgz"
tar -xOzf "$scratch/aiur-cli-0.0.8.tgz" package/libexec/aiur-engine.sh > "$scratch/engine.sh"
sed -n '448,490p;2576,2587p;2635,2650p;4074,4128p' "$scratch/engine.sh"
sed -n '76,181p' packaging/npm/aiur-cli/libexec/aiur-engine.sh
```

Also compared cited files to [the December 15 image tag source](https://github.com/aiur-team/aiur/commit/53025474c89fd24eba04b10e4e889b9f9b6167bb). [PR #9045](https://github.com/aiur-team/aiur/pull/9045) added conversation model and effort settings after that snapshot. An effort setting does not establish that a retry can reserve a surplus or enforce the task minimum across providers.

## Native baselines and isolated policy checks

On Linux, two Git worktrees at the reviewed commit kept independent edits. Removing the clean checkout preserved the other checkout's file and commit. This checks the BO-26 native baseline only. The hooks, warm fallback and interrupted setup remain to test.

```sh
scratch=$(mktemp -d)
rev=9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd
git clone --quiet --no-checkout --shared . "$scratch/base"
git -C "$scratch/base" worktree add --detach "$scratch/one" "$rev"
git -C "$scratch/base" worktree add --detach "$scratch/two" "$rev"
echo 'only in two' > "$scratch/two/sibling-sentinel"
git -C "$scratch/base" worktree remove "$scratch/one"
test -f "$scratch/two/sibling-sentinel"
test "$(git -C "$scratch/two" rev-parse HEAD)" = "$rev"
```

Rust 1.97.1 compiled the same three source files the [release compiler](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/native_policy_compiler.ex) embeds. Run without a daemon.

```sh
scratch=$(mktemp -d)
rustc --edition=2021 src/lib/aiur/gateway/placement_policy.rs -o "$scratch/place"
rustc --edition=2021 src/lib/aiur/gateway/reconcile_policy.rs -o "$scratch/view"
rustc --edition=2021 src/native/flake_policy.rs -o "$scratch/flake"
"$scratch/place" rank gpu -- 1,2,gpu,a 1,2,gpu,b
"$scratch/place" rank gpu -- 1,2,gpu,b 1,2,gpu,a
"$scratch/place" rank gpu -- 1,0,gpu,a 1,2,cpu,b
printf 'a/1\th1\t1\t1\t101\t5\th1\na/1\th2\t1\t1\t102\t5\th2\nb/1\th1\t1\t0\t99\t4\th1\n' > "$scratch/claims"
"$scratch/view" "$scratch/claims"
sed 's/102\t5/102\t6/' "$scratch/claims" > "$scratch/next"
"$scratch/view" "$scratch/next"
"$scratch/flake" suspected a inputs job 1 failure a inputs job 2 success
if "$scratch/flake" suspected a inputs job 1 failure b inputs job 2 success; then exit 1; fi
```

- **BO-30** returned `0 2` for both ties and `none` when neither candidate qualified. Index zero changes identity on reversal. The existing [Elixir caller](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/gateway/placement.ex#L73-L77) already sorts by gateway ID and daemon key. Preserve that ordering when extracting the ranker. The isolated result gives no evidence of a live discovery-order bug.
- **BO-39** returned a blank owner on conflicting epoch 5 claims in either order. At epoch 6 the owner became h2. The other key retained h1. The current output collapses conflict and missing ownership, so a consumer needs a reason before displaying an available ticket.
- **BO-34** accepted an adjacent failure and success on identical inputs. Changing the head failed the predicate. The result is evidence of possible intermittence only. The separate failure-reporter script passed its mocked Actions tests.

## Fixture checks

Bun 1.4.2 with simulated control calls and loopback peers passed all 28 tests in the eight launcher files, plus five selected control tests. The first sandboxed run failed to open the local mock listener. The loopback-capable rerun passed without changing source. Node 24.22.3 passed both watchdog tests after a local shell fixture timed out in the first environment. See the [contract checks](verification-01-19.md#distribution-checks) for the corresponding package. A separate clean copy also passed all eleven contract test files, including unknown capacity, stale ticket usage and terminal budget evidence.

```sh
(
  cd packaging/npm/aiur-cli
  bun test --timeout 25000 ./test/launcher-config-explain.test.mjs ./test/launcher-projects.test.mjs \
    ./test/launcher-project.test.mjs ./test/launcher-capacity.test.mjs ./test/queue.test.mjs \
    ./test/queue-recovery.test.mjs ./test/launcher-gateway.test.mjs ./test/launcher-reconciled-gateways.test.mjs
  bun test --timeout 25000 -t 'message |singular command lists|usage compatibility|alerts supports' ./test/launcher-control.test.mjs
)
node --test scripts/host-alerts/host-alerts.test.mjs
bash scripts/test-report-ci-failures.sh
```

For BO-31 and BO-33, the independent Python import and summary reported 17 records, two tickets, one merged and one open in session A. The 41 targeted reducer, source and rendering tests passed. In the first 181-test run the power-analysis timing test took 7.48 seconds against its 6.67-second ceiling. It passed alone in 6.32 seconds. A second full run in a disposable checkout passed all 181 tests in 81.96 seconds.

```sh
scratch=$(mktemp -d)
analytics/reduce --telemetry analytics/tests/fixtures/session-a --state-node "$scratch" --json
analytics/run-summary --telemetry analytics/tests/fixtures/session-a --state-node "$scratch" boot-a --json
PYTHONPATH=analytics/lib:analytics python3 -m unittest tests.test_reduce tests.test_sources tests.test_render
PYTHONPATH=analytics/lib python3 -m unittest discover -s analytics/tests -t analytics
PYTHONPATH=analytics/lib:analytics python3 -m unittest tests.test_stats_power.PowerTest.test_primary_at_n200_within_per_metric_runtime_budget
```

The checkout lacked Mix and Elixir. For the daemon paths the evidence is caller and test inspection, supplemented by the isolated checks above. The [earlier multi-gateway review](https://github.com/aiur-team/aiur/pull/8906) also leaves coupled live trials open. A mock passing a command to a named project cannot establish restart isolation, cross-host budget enforcement or gateway replay after an actual partition.
