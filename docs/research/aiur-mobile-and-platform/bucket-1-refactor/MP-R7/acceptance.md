# MP-R7 acceptance evidence

[#3485](https://github.com/aiur-team/aiur/issues/3485) remains open until the
Executor smoke below is attached.

The first audit ran on 2026-11-28 UTC against `main` at
`fd275826bbafedb78d18db16cce3a02f848f82d3`. The 2026-12-10 UTC recheck ran
every automated check again on `main` at
`0fd30d870bfd2492f613b9db37af3ac9d7ae917f`. The later recheck is recorded
at the end of this file.

The [original acceptance criteria](https://github.com/aiur-team/aiur/blob/6732f5f9f448b1857a9643993849635f85321e19/docs/research/aiur-mobile-and-platform/bucket-1-refactor/MP-R7/plan.md#acceptance-criteria)
govern the behavior-preservation checks. The
[promotion recheck](plan.md#c4-t03-in-tree-recheck-2026-11-21) governs
physical packaging.

## Member audit

All 20 member PRs have merge commits on the recheck SHA; C5-T02 needed no PR.

| Members | Evidence |
| --- | --- |
| C1-T01–T04 (#3463–#3466) | #4208, #4226, #4222, #4428 |
| C2-T01–T03 (#3467–#3469) | #5025, #4427, #5441 |
| C3-T01–T06 (#3470–#3475) | #4426, #3504, #5174, #5172, #5440, #5477 |
| C4-T01–T03 (#3476–#3478) | #5200, #5475, #8091. T03 improved the in-tree boundary and kept physical promotion at no-go. |
| C4-T04 (#3479) | #8126 merged the deferral record. The physical adapter move is deferred. |
| C4-T05 (#3480) | [#8194](https://github.com/aiur-team/aiur/pull/8194) merged on 2026-12-02. CI builds the release and checks that every registered adapter loads from it. Main CI run 48415100924 passed that step at the recheck SHA. |
| C5-T01 (#3481) | #5034 |
| C5-T02 (#3483) | Completed by filing [aiur-claude#9](https://github.com/aiur-team/aiur-claude/issues/9), which is still open. |
| C6-T01 (#3484) | #5479 |

## Acceptance criteria

All six criteria are scored below.

| Criterion | Evidence |
| --- | --- |
| 1. Registry contract | The tagged run passed the registered-adapter, required-key, and immediate-delivery checks. |
| 2. Delivery policies, queue flags and provider frames | The tagged suite passed all 173 tests, both in the standard invocation and with only the 26 tagged files loaded. |
| 3. Adapter boundary | `bash scripts/check-components-ci.sh` passed, including 13 ratchet tests. The checker applies to the in-tree component under the promotion decision and retains its agreed allowlist. |
| 4. Existing control capability output | The tagged suite checks equality across 42 fixture profiles (6 harnesses by 7 entry states) with current listener defaults. It compares Elixir terms and excludes the later listener field. |
| 5. Config, CLI and rendered text stay unchanged | The harness capabilities, backend catalog and priority routes tests passed (47 tests). Member diffs touch config validation, the catalog and, through #8194, the CI release check. No member changed CLI, dashboard or TUI paths. The foreground smoke remains pending. |
| 6. Foreground Codex and Claude delivery | Pending Executor smoke. |

The 2026-11-28 standard invocation reported 20 failures from a missing suite
`test.yaml`, matching [#6514](https://github.com/aiur-team/aiur/issues/6514)
and [#7232](https://github.com/aiur-team/aiur/issues/7232). The recheck
standard invocation had no failures.

The recheck ran from `src/` with 4 schedulers, `nice`, an isolated `HOME` and
GitHub tokens unset:

```sh
mix test --only r7_characterization --max-cases 4
mix test --only r7_characterization --max-cases 4 $(rg -l 'r7_characterization' test | sort)
mix test --max-cases 4 test/aiur/harness/capabilities_test.exs test/aiur/config/backend_catalog_test.exs test/aiur/config/priority_routes_test.exs
```

## Executor smoke

1. Use a clean, up-to-date main
   checkout at the Executor repository root. Record its full SHA and UTC time.
2. Follow the [foreground tmux recipe](../../../../../docs/manual-testing.md#driving-the-tui-from-a-non-tty-agent-environment)
   with `scripts/aiurdev --test --force --allow-remote`. The harness scopes
   dispatch to one sandbox ticket. From a fresh shell targeting that sandbox,
   use `scripts/aiurdev redispatch <sandbox-issue> --backend codex` for the
   first capture, then repeat with `--backend claude` for the second.
3. Use the socket and session printed by the foreground run. Select each
   running agent in pane `0.0` and press Enter. In pane
   `0.1`, ask Codex to reply with `R7-CODEX` and Claude to reply with
   `R7-CLAUDE`. Submit each message with Enter. Wait for delivery and
   capture the submitted text and matching rendered reply with
   `tmux -L "$AIUR_SOCKET" capture-pane -p -t "$AIUR_SESSION:0.1" -S -200`.
   Attach both captures to #3485 with the UTC time and tested main SHA.
   Stop the sandbox test instance using the recipe.
4. Run `scripts/aiurdev restart` on the intended daemon after the sandbox
   stops. Capture the verified release SHA and healthy `scripts/aiurdev status`
   output. Check that the verified SHA matches the checkout.
5. List any P0/P1 blockers in the acceptance PR body. Record P2/P3 findings
   in the [deferred ledger](../../../../../docs/build-order/deferred-findings.md).

## Recheck on 2026-12-12

The sampled `origin/main` was `c0fff33ba1b175a4dd65a3fec7087fb108d3ef71`.
All 21 member issues are closed, and the merge commits of the 20 member PRs
listed above are ancestors of that SHA. C5-T02 was an issue-only action.
Closed issues do not by themselves prove the current acceptance criteria.

The live daemon and its runtime checkout were not touched. The Executor's
[2026-12-10 foreground captures](https://github.com/aiur-team/aiur/issues/3485#issuecomment-7598832468)
show delivery to both harnesses at `c91bfa87a1aabaa1d5649893b0a2045de668fc44`;
they do not establish foreground delivery at the sampled SHA. The live
restart, loaded-build check, and current-main TUI captures remain open.

### Member-by-member results

These results separate the delivered member from the later physical-promotion
decision. The foreground requirement remains open for the feature as a whole.

| Member | Result | Current evidence |
| --- | --- | --- |
| C1-T01 #3463 | Pass | Registry contract is in the 173-test characterization run. |
| C1-T02 #3464 | Pass | Entry-point and delivery-matrix tests passed in that run. |
| C1-T03 #3465 | Pass | Provider-frame goldens passed in that run. |
| C1-T04 #3466 | Pass | The unfiltered four-case command passed on clean main and after the fixture edit. |
| C2-T01 #3467 | Pass | Delivery-primitives and registry contract tests passed. |
| C2-T02 #3468 | Pass | Optional-callback and registry contract tests passed. |
| C2-T03 #3469 | Partial | Read-model tests and 42 term-level profiles passed; byte identity and the newer listener field were not checked. |
| C3-T01 #3470 | Pass | AgentTools dispatch/catalog and provider-frame tests passed. |
| C3-T02 #3471 | Pass | Checkpoint classification tests passed; runner has no `Codex.SessionRecovery` reference. |
| C3-T03 #3472 | Partial | Telemetry, tailer and fallback tests passed; foreground RC display remains unchecked. |
| C3-T04 #3473 | Partial | Interrupt and pane-routing tests passed; foreground interrupt remains unchecked. |
| C3-T05 #3474 | Pass | Component checker and its 13 ratchet tests passed. |
| C3-T06 #3475 | Pass | Backend-catalog, config, schema and priority-route tests passed. |
| C4-T01 #3476 | Pass | Harness child-spec and application composition tests passed. |
| C4-T02 #3477 | Pass after fix | The no-start selection passed after the fixture repair; the promotion report remains no-go. |
| C4-T03 #3478 | Fail | 44 live keys exceed the re-scoped total target of 40. |
| C4-T04 #3479 | Deferred | The physical move is parked by the recorded no-go; #8126 records the deferral. |
| C4-T05 #3480 | Partial | Isolated release and exact-head main CI loaded adapters; fresh foreground smoke remains open. |
| C5-T01 #3481 | Pass | Adapter replay passed; the pinned sibling matched 84 frames. Current sibling differs only in its advertised version. |
| C5-T02 #3483 | Pass | [aiur-claude#9](https://github.com/aiur-team/aiur-claude/issues/9) exists; the sibling fix merged separately. |
| C6-T01 #3484 | Pass after fix | Main omitted the optional callback names; this change restores them, and all six names and 11 links were checked. |

### Automated recheck

The commands below ran from `src/` at the sampled SHA with a temporary `HOME`
and `TMPDIR`, GitHub tokens absent, and `ELIXIR_ERL_OPTIONS='+S 2:2'`. The
pinned mise environment was resolved before replacing `HOME`. The host
`github-budget/agent-token` hash was unchanged after each completed Mix run.

```sh
mapfile -t files < <(rg -l r7_characterization test --glob '*_test.exs' | sort)
mix test --only r7_characterization --max-cases 2 "${files[@]}"
# 173 tests, 0 failures

mix test --max-cases 2 \
  test/aiur/harness/capabilities_test.exs test/aiur/harness/callback_support_test.exs \
  test/aiur/coding_agent_test.exs test/aiur/agent_tools/dispatch_test.exs \
  test/aiur/agent_tools/catalog_test.exs test/aiur/agent_runner/checkpoint_delivery_test.exs \
  test/aiur/agent_runner/session_lifecycle_test.exs \
  test/aiur/agent_runner/session_lifecycle/display_tail_test.exs \
  test/aiur/agent_runner/session_lifecycle/startup_test.exs \
  test/aiur/claude/telemetry_test.exs test/aiur/claude/display_tailer_test.exs \
  test/aiur/orchestrator/interrupts_test.exs test/aiur/orchestrator_interrupt_test.exs \
  test/aiur/config/backend_catalog_test.exs test/aiur/config/priority_routes_test.exs \
  test/aiur/coding_agent/config_catalog_test.exs test/aiur/application_test.exs
# 215 tests, 0 failures
```

The characterization command selects tagged test files explicitly; it does
not itself establish the broader single-command load. The unfiltered command
also passed on clean main and after the fixture change. The component CI
check and its 13 ratchet tests passed.

```sh
mix test --only r7_characterization --max-cases 4 # clean main and after fixture edit
# Each: 173 tests, 0 failures, 25,149 excluded
```

The prescribed independent-test selection did not finish on the sampled
main. With seed `689476`, one Codex handshake test returned
`{:error, :account_read_failed}` and the command reached its 240-second
process limit. No final test count is available. The token hash was unchanged
after that bounded run.

```sh
mix test --no-start --max-cases 2 --seed 689476 \
  test/aiur/codex test/aiur/claude test/aiur/muse test/aiur/open_ai_compat \
  test/aiur/coding_agent test/aiur/app_server test/aiur/agent_tools \
  test/aiur/coding_agent_test.exs
# After the fixture edit: 2 properties, 1,597 tests, 0 failures, 1 excluded
```

An earlier unbounded attempt was interrupted after it stopped reporting
progress. Its wrapper did not reach its post-run hash comparison; the token
file's modification and change times observed afterwards predate both runs.
That attempt is not counted as a pass.

The handshake fixture now waits for the fake shell's readiness message before
starting the account read. A two-second delay before that shell starts made
the affected test fail on the original fixture and pass with the readiness
barrier. This reproduces one possible cause of the earlier failure; the
original error did not identify its precise cause. The full handshake file
passed after the change: 20 tests, 0 failures.

The config, schema, max-turns and state-owner test files passed together:
56 tests, 0 failures. Their nested Mix fixture used its own build directory,
separate from the parent test build.

The sibling replay against `b1ea979c3655b0dbec13d30de6a402da26007ebd`
matched all 84 frames. A separate isolated build of sibling `main` at
`123b5f5a446cc4fd8fa6d243277db5f6b9bd8849` returned a nonzero raw diff:
six initialization frames advertised version `1.3.1` instead of `1.1.0`.
Removing only those version fields from the comparison made all 84 frames
equal. This is a reviewed version drift, not an exact fixture match.
The filed [sibling issue](https://github.com/aiur-team/aiur-claude/issues/9)
remains open, but the fix was merged in
[aiur-claude#12](https://github.com/aiur-team/aiur-claude/pull/12). The
[MP-E7 follow-up](https://github.com/aiur-team/aiur/issues/6495) records the
fix as shipped in version 1.3.0.

### Boundary and release

The component checker passed and its ratchet passed 13 tests. Its promotion
report found **44 live allowlist keys: 31 inbound and 13 outbound**. The
[C4-T03 target](plan.md#c4-t03-in-tree-recheck-2026-11-21) was at most 40
(29 inbound, 11 outbound at the previous recheck), so that current target
fails even though the checker permits the reasoned allowlist.

Since the C4-T03 merge, daemon publication added two outward keys for
`Aiur.GitHub.Config` (#5701). The current inbound report also includes
`Aiur.CodingAgent.CapacityGate` and `Aiur.CodingAgent.HeadroomDispatch`.
The latter were already allowlisted at the C4-T03 merge; this comparison
does not establish when their references became live. No package move is
authorized: physical promotion remains no-go.

The latest stable Aiur release remains `v0.0.8` (2026-09-30), before the
boundary rule merged on 2026-10-20; nightly prereleases do not establish two
qualifying stable releases. The manifest still makes harness-adapters the
`agent` config owner, and the checker reports each config section owned once.

An isolated `MIX_ENV=dev mix release --path <scratch>/aiur` followed by
`bash scripts/check-release-adapters.sh <scratch>/aiur` printed `true` and
exited 0. This adapter-loading check did not start Aiur or build the browser
layout assets. The exact-head [main CI build job](https://github.com/aiur-team/aiur/actions/runs/48814540156/job/150087199245)
passed its `Build release and check registry adapters` step. A later CI run
on the same SHA failed the workflow-security and quarantined-tests jobs;
the earlier build result is not a claim that the later run was green. The
[workflow-security job](https://github.com/aiur-team/aiur/actions/runs/48907056655/job/150414389917)
reported four Hex advisories without dated allowlist entries for `decimal`
and `hpax`. This is a main CI failure, not an MP-R7 behavior result.

### Earlier foreground findings

The redispatch hold observed on December 10 was filed as
[#8946](https://github.com/aiur-team/aiur/issues/8946). Its fix,
[#8947](https://github.com/aiur-team/aiur/pull/8947), is on the sampled main.
It kills an orphaned hook when its runner dies and waits for the lease to be
released; a fresh foreground redispatch has not been tested here.

The duplicated Codex pane text was tracked as
[#2857](https://github.com/aiur-team/aiur/issues/2857), with fix
[#8940](https://github.com/aiur-team/aiur/pull/8940) on the sampled main.
The December 10 observation predates that fix; it has not been retested in a
foreground pane. The other two observations are in the deferred ledger.
