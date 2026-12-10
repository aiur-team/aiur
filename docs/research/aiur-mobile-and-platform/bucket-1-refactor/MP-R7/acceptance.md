# MP-R7 acceptance evidence

[#3485](https://github.com/aiur-team/aiur/issues/3485) remains open until the
Executor smoke below is attached.

The first audit ran on 2026-11-28 UTC against `main` at
`fd275826bbafedb78d18db16cce3a02f848f82d3`. The 2026-12-10 UTC recheck ran
every automated check again on `main` at
`0fd30d870bfd2492f613b9db37af3ac9d7ae917f`. This file records the recheck.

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
5. File any P0/P1 findings against their owning member. Record P2/P3
   findings in the [deferred ledger](../../../../../docs/build-order/deferred-findings.md).
