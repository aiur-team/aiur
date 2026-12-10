# MP-R6 acceptance evidence

[#3462](https://github.com/aiur-team/aiur/issues/3462) stays open until the
Executor checks below have dated evidence.

The recheck ran on 2026-12-10 UTC against `main` at
`af47166dc16557277407298a00cbf4be8b7bae99`. It replaces the automated part of
the [2026-10-18 report](../../../../diagnostics/2026-10-18-mp-r6-acceptance.md).

The [acceptance criteria](https://github.com/aiur-team/aiur/blob/6732f5f9f448b1857a9643993849635f85321e19/docs/research/aiur-mobile-and-platform/bucket-1-refactor/MP-R6/plan.md#7-acceptance-criteria)
come from the research plan, which is not on main.

## Why the ticket carries `needs-triage`

The Executor added `needs-triage` and `agent:parked` on 2026-10-25. The
remaining checks need live restarts and `--test` runs, which an issue
workspace cannot do. The 2026-10-29 Executor run passed the build-stamp and
voice-latency checks. It did not reach the TUI and dashboard checks because
of #4741 and #7073.

Those blockers have changed since then:

- #4741 (live daemon dispatches sandbox tickets) closed on 2026-10-29.
- #7073 (sandbox dashboard refuses `0.0.0.0`) closed on 2026-10-29.
- #5181 (deck Logs mode shows one event) is still open. Its last comment says
  to close it when SD-304 (#6040) merges. #6040 closed on 2026-10-29, and
  #7097 deleted the Logs mode.

## Member audit

All three members have merge commits on the recheck SHA.

| Member | Issue | Evidence |
| --- | --- | --- |
| C1-T01 anchors | #3406 | #3525, merged 2026-10-08 |
| C2-T01 visual contract | #3460 | #4216, merged 2026-10-16 |
| C3-T01 docs | #3461 | #5023, merged 2026-10-18 |

`git merge-base --is-ancestor <merge-commit> origin/main` passed for all
three merge commits.

## Later Stream Deck redesign

The Stream Deck redesign changed the surfaces that criteria 1, 4 and 6 name:

- #7014 (2026-10-28) moved key rendering to the daemon, which sends SVG
  frames. #7097 (2026-10-29) deleted the key-face contract JSON, its sidecar
  mirror, `StreamdeckLogs` and `streamdeck_logs_test.exs`.
- The anchors module now serves `Aiur.Conversation.History` and
  `AnchorResolver`, not only the deck.
- `logs` and `transcript` events became `chat` and `chat_page`. `frame`,
  `settings` and `ticket` are new.

The redesign gives the daemon more ownership than C2 planned. These changes
are not MP-R6 regressions.

## Acceptance criteria

| Criterion | Result | Evidence |
| --- | --- | --- |
| 1. `streamdeck_logs_test.exs` passes unmodified after C1 | Pass at C1; superseded | Unmodified by #3525 (2026-10-18 report). #7097 deleted the test with Logs mode. |
| 2. Anchor tests; mutations A and B fail | Pass | 39 tests pass. Mutation A: 3 failures. Mutation B: 1 failure. |
| 3. No `StreamdeckKeyFaceContract` in `src/lib/aiur/` | Pass | The grep is empty. The module no longer exists. |
| 4. Core compiles with `packages/streamdeck` absent | Pass | A forced compile of 3,272 files passed with warnings as errors. The contract mirror is gone. |
| 5. Hold-to-dictate and targeting | Automated pass; live part open | 336 deck tests pass, and the latency test passed live. The emulator targeting check needs the Executor. |
| 6. R6 does not change `streamdeck:fleet` events | Pass | The member diffs touch no channel code. Later event changes came from the redesign. |

### Commands

The tests ran from `src/` with `nice -n 10`, `+S 4:4`, an isolated `HOME`,
and `GH_TOKEN` and `GITHUB_TOKEN` unset. The host agent-token hash matched
after every run.

```sh
mix test --max-cases 4 test/aiur/conversation/anchors_test.exs \
  test/aiur/conversation/anchors_causal_test.exs test/aiur/conversation/anchors_position_test.exs \
  test/aiur_web/streamdeck_package_independence_test.exs test/aiur/regression/compile_time_paths_test.exs \
  test/aiur_web/streamdeck_channel*_test.exs test/aiur_web/streamdeck \
  test/aiur_web/live/streamdeck_live_test.exs test/aiur_web/live/streamdeck_live_commands_test.exs \
  test/aiur_web/live/streamdeck_live_chat_test.exs test/aiur_web/live/streamdeck_live_nav_test.exs
```

Result: 336 tests, 0 failures, 2 excluded. The two excluded tests are
quarantined `StreamdeckChannelTurnsTest` cases (#8232, #8756).

Mutations ran on `src/lib/aiur/conversation/anchors.ex`. Before each run,
`git status --porcelain --untracked-files=no` showed only that file.

- Mutation A: in the attach comparison, change
  `DateTime.compare(at, edge) != :lt` to `== :gt`. Result: 39 tests,
  3 failures, including the exact-boundary test.
- Mutation B: change `event_identity/2` to return `{:bus, id}`. Result:
  39 tests, 1 failure, the emitted/consumed twins test.
- With the source restored: 39 tests, 0 failures, and the tree is clean.

```sh
git grep -n "StreamdeckKeyFaceContract" -- src/lib/aiur/
```

Result: no output.

For criterion 4, `packages/streamdeck` was moved out of the worktree. Then
this command ran from `src/`:

```sh
mix compile --force --warnings-as-errors
```

Result: "Compiling 3272 files", "Generated aiur app", exit 0. The directory
was restored, and the tree was clean after that.

The voice-latency test ran on the same SHA with the Executor's 2026-10-29
speech fixture. It passed with 3 partial updates, a median partial lag of
21 ms, and 186 ms from release to final. The MP-R5 record in
[#8890](https://github.com/aiur-team/aiur/pull/8890) has the command.

## Executor checks

These checks need the live daemon, the TUI and a browser. A background agent
cannot run them. The voice-latency check is complete, so the physical deck
dictation run is optional.

1. From a clean Executor checkout of current main, record the full SHA and
   UTC time. Run `scripts/aiurdev restart` and confirm that the verified
   release SHA matches the checkout.
2. Follow the
   [tmux recipe](../../../../../docs/manual-testing.md#driving-the-tui-from-a-non-tty-agent-environment)
   with `scripts/aiurdev --test --force --allow-remote`. Select the running
   sandbox agent in pane `0.0` and press Enter. In pane `0.1`, send a unique
   message and capture the pane with
   `tmux -L "$AIUR_SOCKET" capture-pane -p -t "$AIUR_SESSION:0.1" -S -200`.
3. With no sidecar connected, open the sandbox dashboard `/streamdeck`. Focus
   the sandbox agent, and confirm that the turn keys show its conversation.
   Page older turns with dial 4, press LIVE to return to the newest turn,
   and open its Commands. Take screenshots, and confirm that the focused
   identifier matches the TUI.
4. Stop the sandbox. Attach the SHA, UTC times and captures to #3462. File
   P0/P1 findings against the owning member. Record P2/P3 findings in the
   [deferred ledger](../../../../../docs/build-order/deferred-findings.md).
