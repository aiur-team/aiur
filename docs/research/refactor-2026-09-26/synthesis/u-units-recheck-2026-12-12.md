# U-units acceptance recheck: 2026-12-12

**Result: incomplete.** This recheck started from `origin/main` at
`c0fff33ba1b175a4dd65a3fec7087fb108d3ef71`. The earlier
[member audit](u-units-acceptance.md) records the 29 merged member PRs and
their original mutation evidence. This record distinguishes those historical
results from checks actually repeated here.

## Blocking evidence

- U9-T02 ([#3498](https://github.com/aiur-team/aiur/issues/3498)) is open.
  The foreground multi-agent acceptance, loaded release stamp, and captures
  required by that ticket were not exercised.
- U7-T02 still needs the owner's decision on Linear; the conditional ticket was
  not filed. This recheck does not authorize the cut.
- The current-main [push CI run](https://github.com/aiur-team/aiur/actions/runs/48819607353)
  failed workflow security on the high-severity `decimal 3.2.0` advisory
  `EEF-CVE-2026-137152`. [#9028](https://github.com/aiur-team/aiur/issues/9028)
  owns the failure; [#9027](https://github.com/aiur-team/aiur/pull/9027) is an
  open dependency-update PR. A later scheduled CI run also failed that job.
- U8 closeout ([#3446](https://github.com/aiur-team/aiur/issues/3446)) and
  acceptance ([#3487](https://github.com/aiur-team/aiur/issues/3487)) are open.
  The style-plan archive itself merged in #8900; #3416 remains open.

No live daemon, runtime checkout or database was restarted or contacted. The
manual `--test`/`--test3` path was not run from this agent worktree: it resets
pinned sandbox tickets. A tmux binding fixture below is not a foreground
Aiur chat or an end-to-end acceptance run.

## Pinned records and census

The signed U0 disposition index still maps 986 unique canonical findings to
1,033 unique source IDs, exactly matching the original research corpus at
`6732f5f9f448b1857a9643993849635f85321e19`.

The U0 owner CSV has 378 unique
paths, with no missing paths, extra paths, or line-count mismatches at its
`7fe2fca3ff118fc700e8cfc6f149ceba9d051648` pin. Every row has an owner and
next action.

At the recheck SHA, the Git-blob counter finds 33 tracked text paths above
500 lines: 26 skill/vendor exemptions and seven generated lockfiles. There
are zero ordinary oversized paths. The current gate is a debt ratchet with
exemptions, so zero ordinary residue does not establish the plan's universal
zero-exemption gate.

`python3 scripts/check-file-size.py --census
7fe2fca3ff118fc700e8cfc6f149ceba9d051648
c0fff33ba1b175a4dd65a3fec7087fb108d3ef71` produced tree totals and move counts.

The comparison covers all intervening work and does not claim refactor savings.

| Area | Baseline | Recheck | Added | Removed | Moved |
| --- | ---: | ---: | ---: | ---: | ---: |
| Generated/vendor | 13,913 | 28,891 | 22,310 | 7,332 | 0 |
| Test | 376,790 | 695,397 | 505,855 | 186,969 | 744 |
| Source | 270,335 | 476,528 | 302,278 | 95,360 | 736 |
| Docs | 167,679 | 251,486 | 137,111 | 53,304 | 0 |
| Other | 93,528 | 194,112 | 142,478 | 43,429 | 66 |

The size-gate fixture script passed 68 cases, including 500/501 boundaries,
unchanged and growing debt, and deletion, move, copy and binary census cases.
The census counted 518 binary file changes; it excludes symlinks.

## Member results

The previous audit SHA is an ancestor of this recheck SHA, so its 29 merged
member PRs remain on this tree.

Pass means the listed checks passed; partial or blocked means at least one
member criterion remains unverified.

| Member | Result | Evidence or remaining criterion |
| --- | --- | --- |
| U0-T01 | Pass | Signed review and 986/1,033 mapping rechecked; three pinned anchors reopened. |
| U0-T02 | Pass | All 378 pinned ledger paths and counts match; owners and actions are present. |
| U0-T03 | Pass | 68 size-gate fixtures pass; required workflow wiring is asserted by the fixture. |
| U1-T01 | Pass | Coalesced authorization and real sandbox credential tests pass. |
| U1-T02 | Partial | Real child-process isolation passes; a second live instance's status was not checked. |
| U1-T03 | Partial | Four isolated tmux binding assertions pass; queued-message foreground capture is missing. |
| U2-T01 | Pass | Ticket-transition and direct-write guard tests pass. |
| U2-T02 | Pass | Terminal-verification and reconciliation tests pass. |
| U2-T03 | Pass | Fallback safety and label-write starvation tests pass. |
| U2-T04 | Partial | Waiting descriptor tests pass; live CLI owner/age capture is missing. |
| U2-T05 | Pass | Workspace ownership retention and waiting descriptor tests pass. |
| U3-T01 | Pass | Subscription replay ordering tests pass. |
| U3-T02 | Pass | Claims, principal renewal and CLI owner-demotion tests pass. |
| U3-T03 | Pass | Wake inbox and corrupt-tail recovery tests pass. |
| U4-T01 | Partial | Pause-containment tests pass; foreground queued-message capture is missing. |
| U4-T02 | Partial | No-op wait tests pass; the post-deploy remeasurement was not repeated. |
| U4-T03 | Pass | Claude process-tree and bounded startup diagnostics tests pass. |
| U5-T01 | Pass | Pagination and incomplete-result tests pass in the U5/U6 batch below. |
| U5-T02 | Pass | CODEOWNERS, trust, sanitizer and dashboard tests pass in that batch. |
| U5-T03 | Pass | Monotonic-deposit and reconciliation tests pass in that batch. |
| U5-T04 | Partial | Membership cleanup timed out in the batch; the test passed alone. |
| U6-T01 | Pass | Decision-journal outcome tests pass in the U5/U6 batch. |
| U6-T02 | Pass | Decision-projection recovery tests pass in that batch. |
| U6-T03 | Pass | Usage aggregate restart and resubscription tests pass in that batch. |
| U6-T04 | Partial | Read-model tests pass; matching foreground CLI/dashboard captures are missing. |
| U6-T05 | Pass | Cache-loader and unknown-cap presenter tests pass in that batch. |
| U7-T01 | Partial | Census and cut record exist; the research `features.json` is absent from current main. |
| U7-T02 | Blocked | Owner decision on Linear remains open; no cut is authorized. |
| U9-T01 | Pass | Before/after census above and its move/copy fixtures pass. |
| U9-T02 | Blocked | #3498 and the real foreground acceptance remain open. |
| U9-T03 | Partial | Full launcher run passes with one pre-existing skipped test; main CI is not green. |

## Focused runtime checks

Elixir tests ran with an isolated HOME and TMPDIR, no GitHub tokens, two
schedulers and two cases at most, and private PID and network namespaces.
The checkout was read-only apart from copied build/dependency paths; generated
`priv` and ExUnit temporary directories were mounted from scratch.

The following command ran from `src/`: 215 tests, zero failures, seed 35885.
It includes the real bubblewrap credential witness and the two-child stop
test. The ordinary quarantine and manual-sandbox exclusions remained active.
The host agent-token SHA-256 was unchanged after the run.

```sh
mix test --max-cases 2 \
  test/aiur/open_ai_compat/command_runner_budget_test.exs \
  test/aiur/opencode/chat_completions/operator_identity_test.exs \
  test/aiur_engine_stop_pidfile_test.exs \
  test/aiur/orchestrator/interrupts_test.exs \
  test/aiur/orchestrator_interrupt_test.exs test/aiur/agent_chat_test.exs \
  test/aiur/orchestrator/ticket_transition_guard_test.exs \
  test/aiur/orchestrator/ticket_transition_test.exs \
  test/aiur/orchestrator/terminal_verification_test.exs \
  test/aiur/orchestrator/reconciliation_tasks_test.exs \
  test/aiur/orchestrator/rate_limit_fallback_safety_test.exs \
  test/aiur/orchestrator/waiting_descriptor_test.exs \
  test/aiur/workspace/ownership_retention_test.exs \
  test/aiur/events/subscription_store_replay_test.exs \
  test/aiur/executor/claims_test.exs \
  test/aiur/executor_wake_inbox_recovery_test.exs \
  test/aiur/executor_wake_inbox_test.exs \
  test/aiur/agent_runner/queue_drain_pause_test.exs \
  test/aiur/agent_runner/turn_loop_noop_bound_test.exs \
  test/aiur/agent_runner/turn_loop_noop_wait_test.exs \
  test/aiur/claude/coding_agent_test.exs \
  test/aiur/codex/app_server_port_test.exs \
  test/aiur/codex/startup_failure_test.exs
```

`mix test --max-cases 2 test/aiur/executor/principal_test.exs
test/aiur/executor_attention/cli_test.exs:198` passed five tests at seed
`370251` (13 unselected by the line filter). The host token checksum was
unchanged after this run too.

The isolated `scripts/verify-ctrlc-binding.sh` fixture passed its four
assertions. Its temporary-directory cleanup line was omitted for this run;
the unique fixture tmux servers were stopped inside the private namespace.
The stub helper does not demonstrate queued-message delivery.

The U5/U6 batch used `ELIXIR_ERL_OPTIONS="+S 2:2"` and `--max-cases 2`.
It ran 397 tests with one failure and two excluded at seed `244449`.
The exclusions were the status CLI quota-observation and cap-binding tests.
`MembershipAccessTest` timed out in its cleanup `:sys.get_state(owner)`
after resuming the suspended store.

The same test passed alone in 15.2 seconds. That comparison does not establish
the cause or erase the batch failure.
An instrumented repeat of the batch stalled after more than two minutes and
was interrupted without a result.

A traced repeat passed 397 tests with the same two exclusions; its membership
test passed in 15.0 seconds. One usage-aggregate test deliberately waited 61.3
seconds for an outage alert. The temporary instrumentation only printed on
timeout and did not fire; it was removed after the run.

The host agent-token SHA-256 was unchanged after the completed runs; the
interrupted run had a read-only host filesystem.

```sh
mix test --max-cases 2 \
  test/aiur/github/comments_test.exs test/aiur/github/transport_test.exs \
  test/aiur/github/pull_requests_test.exs test/aiur/agent_runner/comment_context_test.exs \
  test/aiur/github/code_owners_test.exs test/aiur/github/codeowners_trust_snapshot_test.exs \
  test/aiur/codeowners_test.exs test/aiur/github/teams_test.exs \
  test/aiur/events/sanitizer_test.exs test/aiur/events/pr_command_scanner_test.exs \
  test/aiur/agent_runner/events_digest_test.exs \
  test/aiur_web/live/codeowners_trust_dashboard_test.exs \
  test/aiur_web/live/codeowners_trust_banner_test.exs test/aiur/github/config_test.exs \
  test/aiur/github/monotonic_deposit_test.exs test/aiur/github/resource_fetch/writes_test.exs \
  test/aiur/github/membership_access_test.exs test/aiur/github/reply_test.exs \
  test/aiur/build_order/reconciliation_test.exs test/aiur/decision_journal_outcome_test.exs \
  test/aiur/decision_projection_recovery_test.exs test/aiur/usage_aggregate/store_test.exs \
  test/aiur/orchestrator/status_read_model_test.exs test/aiur/orchestrator/status_cli/capacity_test.exs \
  test/aiur_web/presenter_test.exs test/aiur_web/control_center_cache_test.exs \
  test/aiur_web/operator_control_center/payload_loader_test.exs \
  test/aiur_web/operator_control_center/analytics/presenter_test.exs
```

## Launcher fixture

On the original main tree, `bun test test/launcher.test.mjs
test/postinstall.test.mjs` reported 91 passes and one timeout. The failing
fixture populated a temporary PATH by linking nearly every `/usr/bin` entry,
although its fake launcher needs only `bash` and must not find tmux.

The accompanying test-only change links `/bin/bash` alone. The same command
then passed 92 tests. In a detached worktree, injecting a 4 ms delay per link
made the original fixture time out; with the one-link change it passed. No
quarantine entry existed for this test.

An initial full `bun test` was interrupted after multiple failures. One
reproduced failure was caused by setting a synthetic `USER` in the sandbox:
cookie ownership validation correctly rejected it.

That individual control
test passed with the real OS username inside the private namespaces. The
interrupted full run is not a passing suite and is not evidence that the
remaining failures share that cause.

A later full run completed with 339 passes, four failures and one skip. Three
gateway-proof failures occurred with Bun missing from the child PATH; the
next run puts the same Bun binary on PATH. The fourth was a request-ID test
that made four sequential launcher calls under one five-second test budget.

The request-ID checks now run separately, preserving the assertions. In a
clean detached worktree, a 1.8-second delay before each `runRemote` call made
the original combined test time out; the four separated tests passed with the
same delay. The pre-fix tree had only the delay in its status. The test's
existing timeout was not increased.

The corrected full run then passed 345 tests, skipped one and timed out on
the compatibility test, which ran seven CLI calls within one five-second
budget.

With a 900 ms delay before each `runControl` call, the original
combined test timed out and the seven separated cases passed. This mutation
also started from a clean detached tree with only the delay added. The skipped
fan-out test remains tracked by [#6596](https://github.com/aiur-team/aiur/issues/6596).

After both fixes, `bun test --max-concurrency=1` passed 352 tests, skipped the
one quarantined fan-out test, and had zero failures across 55 files. This run
used the private PID/network namespaces, isolated HOME and TMPDIR, and Bun
1.4.2 on PATH.
