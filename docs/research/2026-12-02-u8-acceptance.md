# U8 acceptance on 2026-12-02

**Result: acceptance incomplete.** The source baseline was GitHub `main`
at `26cd9c7ea71b2cc1a710b4c44fbf1ec18fda576e`. The automated checks below
ran against that source or identical tracked inputs. The daemon and physical
device checks are pending. [U8 acceptance issue][acceptance] · [U8 plan][plan]

## Member status and size gate

GitHub issue search returned 74 U8 member issues. It showed 70 closed as
completed, two superseded and two open. These are tracker dispositions.
Per-member merge proof remains part of the [ledger closeout][ledger].

- [#3416][style] remains open while the style plan stays active. The plan
  measured 787 tracked lines and is the only ordinary oversized path in the
  current census with an original U8 package ticket still open.
- [#3446][ledger] remains open. GitHub lists it as waiting on this acceptance
  ticket, so the final ledger should reconcile this report and run last.
- [#3392][skills] was superseded by the skill and vendor exemption in
  [PR #5297][exemptions]. [#3409][api-docs] was superseded by the documentation
  split in [PR #4372][docs-split].
- [#3253][queue] tracks MP-E1 Build Queue acceptance. Its member list and
  acceptance criteria cover a different feature.

The Git blob counter found 39 UTF-8 text paths above 500 lines. Of these,
28 matched the current skill or vendor exemptions and seven had recognized
lockfile names. Lockfile regeneration was not run for those seven files.
The four ordinary paths below fail the zero-residue criterion.

| Path | Lines |
| --- | ---: |
| `CONTRIBUTING.md` | 501 |
| `docs/aiur-style/plan.md` | 787 |
| `src/test/aiur_engine_pre_pr_test.exs` | 534 |
| `src/test/aiur_web/operator_control_center/analytics/presenter_test.exs` | 516 |

`bash scripts/test-check-file-size.sh` passed with the 500-line acceptance
and 501-line rejection fixtures, as well as the existing debt and exemption
fixtures. The deployed gate allows unchanged debt. The ledger closeout owns
the reconciliation of the live census with the size criterion. [Gate source][gate]

## Independent consumption

| U8 area | Consumer evidence or named blocker |
| --- | --- |
| Build Order renderer | The tarball rendered a review and graph in an isolated Node consumer. All 49 tests passed with the tracked contract fixtures present. This proves the public renderer boundary. Daemon projections still require the Aiur host. |
| Offline analytics | All 30 reducer and renderer tests passed in an archive containing only the analytics tree. This demonstrates a source-consumer seam. Callers that replace it need to preserve the summary schema and fixture outputs. |
| Daemon agent runner, orchestration, workspace and application | Standalone consumption remains blocked by single-app compilation, process and session ownership, and boot ordering. The audit names the backend contract, test doubles, and state that a replacement needs to preserve. |
| Daemon GitHub, Linear, events, config and decisions | Tracker and event interfaces exist. The audit identifies the shared credential selection, quota and cache, event replay, config discovery and decision state that prevent independent installation and replacement of these implementations. |
| CLI, TUI, dashboard and Stream Deck | The CLI and sidecar can run as processes. CLI control and TUI chat still depend on daemon RPC, release lookup and tmux. Dashboard presenters depend on Phoenix and daemon projections. The private Stream Deck sidecar exposes a channel and device boundary. Physical behavior requires the paired device and USB. |
| CI, build gate, publication, vendored skills and docs | These changes concern executable, artifact, or documentation boundaries. The size fixtures prove gate behavior, and the Build Order tarball proves its rendering artifact. Release assembly, workflow job names and publication parity need their owning evidence. |

The [module-boundary audit][audit] lists source and test seams for daemon
areas and separate packages. The isolated consumer results above establish
two specific boundaries. They leave independent daemon consumption unproven.

## Follow-up ownership

The acceptance blockers are the open style archive member, the ordinary
size residue, and the daemon capabilities with coupling named above. Keep
the decision to retain the active style plan on [#3416][style] and put the
size reconciliation in [#3446][ledger]. Use the replacement sequence and
existing work links in the [module-boundary audit][audit] for standalone
daemon boundaries. No lower-severity findings were logged in this pass.

## Operator smoke

The four checks from [PR #8474's Local tests][smoke-source] are pending on
current `main`. The issue workspace cannot restart the Executor daemon, launch
the sandbox that supplies the live dashboard and TUI, or operate the paired
Stream Deck+. [Smoke follow-up][smoke]

| Check | Result | Evidence to capture |
| --- | --- | --- |
| CLI | Pending | Dated restart and status output showing the loaded build matches the current `main` SHA. |
| TUI | Pending | Chat pane capture showing the sent smoke message, delivery state and agent reply. |
| Dashboard | Pending | Screenshots showing the smoke ticket's Build history and replies, the Analytics run source and chart, and the latest conversation entry in Streamdeck. |
| Stream Deck+ | Pending | Device and dashboard evidence showing the dictated phrase appears once and the deck displays the updated conversation. |

Record each pass or fail with the tested SHA, date and evidence in
[#8483][smoke]. File and link a separate ticket for each observed failure.

## Recheck on 2026-12-10

**Result: automated acceptance passes; the operator smoke is still not run.**
Tree: [PR #8900][archive] head `6fc90d6b72164bbcff37eedd920e00285fbedd6a`,
on `main` at `c91bfa87a1aabaa1d5649893b0a2045de668fc44`.

Of the 74 members, 72 are closed: 70 completed, each with a merged PR, and
the two superseded tickets above. [#3416][style] is open on PR #8900, which
archives the style plan. [#3446][ledger] is the ledger closeout and runs last.

Every follow-up ticket from this report is closed with a merged PR. The size
residue closed with [#8479][f8479] (PR #8495) and the lockfile rule with
[#8480][f8480] (PR #8494). Standalone consumption closed with [#8481][f8481]
(PR #8519) and [#8482][f8482] (PR #8520).

The size checks ran on that tree.

| Check at `6fc90d6b7` | Command | Result |
| --- | --- | --- |
| Paths above 500 lines | Git blob count with the gate's own exemption rules | 33: 26 skill or vendor exemptions, 7 listed lockfiles, 0 ordinary |
| Census against `main` | `python3 scripts/check-file-size.py --census origin/main HEAD` | Ordinary oversized files: 1 (base), 0 (head) |
| Gate on the change | `python3 scripts/check-file-size.py --base origin/main --head HEAD` | exit 0 |
| Gate fixtures | `bash scripts/test-check-file-size.sh` | 68 PASS, including new 500 and new 501 |
| Archive tool | `bash scripts/test-archive-historical-doc.sh` | ok |

[#8483][smoke] was closed when PR #8522 merged. That PR only recorded the
four smoke checks as pending; none has been run. They need the Executor at
the repo root, with the daemon rebuilt from `main` after PR #8900 merges.
The steps and the evidence for each check are in the table above.

[acceptance]: https://github.com/aiur-team/aiur/issues/3487
[api-docs]: https://github.com/aiur-team/aiur/issues/3409
[audit]: 2026-11-29-module-boundaries.md
[docs-split]: https://github.com/aiur-team/aiur/pull/4372
[exemptions]: https://github.com/aiur-team/aiur/pull/5297
[gate]: https://github.com/aiur-team/aiur/blob/26cd9c7ea71b2cc1a710b4c44fbf1ec18fda576e/scripts/check-file-size.py
[ledger]: https://github.com/aiur-team/aiur/issues/3446
[plan]: https://github.com/aiur-team/aiur/blob/6732f5f9f448b1857a9643993849635f85321e19/docs/plans/2026-09-29-001-refactor-production-readiness-plan.md#u8-retire-the-universal-file-size-debt
[queue]: https://github.com/aiur-team/aiur/issues/3253
[smoke]: https://github.com/aiur-team/aiur/issues/8483
[smoke-source]: https://github.com/aiur-team/aiur/pull/8474#local-tests
[skills]: https://github.com/aiur-team/aiur/issues/3392
[style]: https://github.com/aiur-team/aiur/issues/3416
[archive]: https://github.com/aiur-team/aiur/pull/8900
[f8479]: https://github.com/aiur-team/aiur/issues/8479
[f8480]: https://github.com/aiur-team/aiur/issues/8480
[f8481]: https://github.com/aiur-team/aiur/issues/8481
[f8482]: https://github.com/aiur-team/aiur/issues/8482
