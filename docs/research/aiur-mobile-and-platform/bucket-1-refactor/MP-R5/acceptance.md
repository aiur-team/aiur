# MP-R5 acceptance evidence

All nine members have merged. [#3459](https://github.com/aiur-team/aiur/issues/3459)
stays open for the Executor host checks and the two-nightly promotion recheck.

## 2026-12-11 recheck

Main was `c0fff33ba1b175a4dd65a3fec7087fb108d3ef71`.

| Check | Result | Evidence |
| --- | --- | --- |
| Criterion 1. Core callers use the voice port | Pass | The build-home usage strip calls `Aiur.Voice.quota_snapshot/0`. The core-only job runs a boundary test that fails on provider references under `src/lib`. [#8892](https://github.com/aiur-team/aiur/pull/8892), [CI run](https://github.com/aiur-team/aiur/actions/runs/48819607808) |
| Criterion 4. Core builds without the voice provider | Pass | `voice-core-only` compiled with warnings treated as errors and passed the seam, absent-provider, and leftover-config tests. [#8927](https://github.com/aiur-team/aiur/pull/8927), [CI run](https://github.com/aiur-team/aiur/actions/runs/48819607808) |
| Criterion 5. Config docs | Pass | `python3 scripts/check-config-docs.py` found all 421 keys documented. |
| Dashboard dictation | Pass on the December 10 PC build | The Executor used Chromium's synthetic microphone, checked the transcript in the composer, sent it, and saw it reach the agent. [Executor captures and timeline](https://github.com/aiur-team/aiur/issues/3459#issuecomment-7598833363) |
| Voice package promotion window | Pending | `python3 scripts/check-components.py --report --component voice-elevenlabs` reported zero rows on this SHA. Two successful post-merge nightlies are still needed. The latest run failed in publish. [Promotion record](package-promotion-record.md), [nightly run](https://github.com/aiur-team/aiur/actions/runs/48822671846) |

The Executor still needs to record the loaded SHA after restarting the daemon
and run the physical Stream Deck Mic check below. The dashboard observation
about the TUI pane is recorded in [DF-017](../../../../build-order/deferred-findings.md#df-017--dashboard-dictation-text-in-the-tui).

## 2026-12-10 evidence

The recheck ran on 2026-12-10 UTC against `main` at
`af47166dc16557277407298a00cbf4be8b7bae99`. The
[acceptance criteria](https://github.com/aiur-team/aiur/blob/6732f5f9f448b1857a9643993849635f85321e19/docs/research/aiur-mobile-and-platform/bucket-1-refactor/MP-R5/plan.md#7-acceptance-criteria)
come from the research plan, which is not on main.

## Member audit

Eight of nine members have merge commits on the recheck SHA.

| Member | Issue | Evidence |
| --- | --- | --- |
| C1-T01 voice port | #3450 | #4211, merged 2026-10-11 |
| C1-T02 dashboard channel | #3451 | #4405, merged 2026-10-14 |
| C1-T03 deck channel and projection | #3452 | #4424, merged 2026-10-15 |
| C1-T04 not-installed state | #3453 | #5028, merged 2026-10-18 |
| C2-T01 quota and supervision | #3454 | #4411, merged 2026-10-15 |
| C2-T02 config and init registry | #3455 | #4407, merged 2026-10-15 |
| C3-T01 optional package | #3456 | **Open.** [#8215](https://github.com/aiur-team/aiur/pull/8215) records a promotion no-go and is not merged. |
| C4-T01 responsibility docs | #3457 | #3523, merged 2026-10-08 |
| C4-T02 delete sidecar TTS | #3458 | #3552, merged 2026-10-08 |

`git merge-base --is-ancestor <merge-commit> origin/main` passed for all
eight merge commits.

## Acceptance criteria

| Criterion | Result | Evidence |
| --- | --- | --- |
| 1. No caller outside voice names `Aiur.ElevenLabs.*`; a script check asserts it | **Fail** | One product caller; no script check. See below. |
| 2. Existing voice and deck tests pass | Pass | 137 tests, 0 failures. The external latency test also passed with a live provider. |
| 3. Absent-provider test, with mutation check | Pass | 3 tests pass. With the mutation, 1 test fails. |
| 4. Core compiles without the voice package (C3) | Not met | C3-T01 is open, and its promotion gate is still no-go. |
| 5. Config keys and env var unchanged; config docs check | Pass | All three keys and `ELEVENLABS_API_KEY` remain; the docs check passes. |
| 6. Responsibility table in `apis/elevenlabs.md` | Pass | The capture, transport, transcription, delivery and retention rows are present. |

The plan says MP-R5 is complete without C3. The ticket lists C3-T01 as a
dependency, so criterion 4 is recorded as not met, not as waived.

### Criterion 1: the build-home usage strip bypasses the voice port

```sh
git grep -n "ElevenLabs\." -- src/lib ':!src/lib/aiur/eleven_labs*'
```

The command gives six lines. Five are expected:

- `voice.ex` (four lines) is the facade. It uses `Aiur.Init.ElevenLabs`,
  which is allowlisted in `scripts/components/allowlist/voice-stt.tsv` until
  C3-T01.
- `config/schema.ex` casts the `elevenlabs` config section that voice owns.
- `streamdeck/render/views.ex` mentions ElevenLabs only in help text.

`src/lib/aiur_web/build/usage.ex` is a defect. It aliases
`Aiur.ElevenLabs.Quota` and calls `snapshot/1`, and it does not use
`Aiur.Voice.quota_snapshot/0`. #3930 added it on 2026-10-11, four days
before C2-T01 moved quota behind the port, so the C2 census missed it.

There is no user-visible effect today. With no provider, the quota process
does not start, `snapshot/1` falls back to `:unconfigured`, and the strip
shows no ElevenLabs row. The direct call would stop core compiling once C3
moves the provider. No script fails on it: `components/voice-stt.json`
declares `facades: ["*"]`.

### Commands

The tests ran from `src/` with `nice -n 10`, `+S 4:4`, an isolated `HOME`,
and `GH_TOKEN`, `GITHUB_TOKEN` and `ELEVENLABS_API_KEY` unset. The host
agent-token hash matched after every run.

```sh
mix test --max-cases 4 test/aiur_web/voice_channel_test.exs \
  test/aiur_web/streamdeck_channel_test.exs test/aiur_web/streamdeck_channel_voice_test.exs \
  test/aiur_web/streamdeck_voice_latency_test.exs test/aiur/eleven_labs \
  test/aiur/voice_test.exs test/aiur/voice_quota_test.exs test/aiur_web/voice_absent_test.exs \
  test/aiur_web/live/dashboard_live/voice_test.exs test/aiur_web/voice_reason_code_test.exs \
  test/aiur_web/voice_dictate_join_test.exs test/aiur_web/voice_join_payload_test.exs
```

Result: 137 tests, 0 failures, 1 excluded. The excluded test is the
`:external` latency test, run next.

```sh
AIUR_VOICE_FIXTURE=<speech-country.raw> ELEVENLABS_API_KEY=<operator key> \
  mix test --max-cases 4 --only external test/aiur_web/streamdeck_voice_latency_test.exs
```

The fixture is the Executor's 3.5 s, 16 kHz synthesized speech file from
2026-10-29. Result at 02:53:30Z: 1 test, 0 failures. There were 3 partial
updates, with a partial lag of 5/21/89 ms (min/median/max). Release to final
took 186 ms, and the transcript was correct.

Mutation check for criterion 3: in `Aiur.Voice.availability/0`, change the
`nil` branch reason from `:not_installed` to `:unconfigured`. Before the run,
`git status --porcelain --untracked-files=no` showed only
` M src/lib/aiur/voice.ex`.

```sh
mix test --max-cases 4 test/aiur_web/voice_absent_test.exs
```

With the mutation: 3 tests, 1 failure, which is the absent-provider test.
With the source restored: 3 tests, 0 failures, and the tree is clean.

```sh
python3 scripts/check-config-docs.py
```

Result: "all 421 config keys are documented", exit 0.

## Executor checks

These checks need the live daemon, a browser session and a microphone. A
background agent cannot run them.

1. From a clean Executor checkout of current main, record the full SHA and
   UTC time. Run `scripts/aiurdev restart` and confirm that the verified
   release SHA matches the checkout.
2. On the dashboard, open an agent's chat, start dictation, speak a unique
   sentence and stop. Confirm the transcript is in the composer before you
   send it. Send it, and confirm the agent's chat shows the message.
3. On the Stream Deck, focus an agent, hold Mic, speak and release. Send the
   text, and confirm the focused agent receives it.
4. Attach the SHA, UTC times and captures to #3459. File P0/P1 findings
   against the owning member. Record P2/P3 findings in the
   [deferred ledger](../../../../../docs/build-order/deferred-findings.md).

Record the remaining steps against the SHA loaded on the Executor and attach
the two-nightly boundary recheck before closing the ticket.
