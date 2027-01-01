# What the field evidence supports

[December 31 answer](SECOND.md) · [Receiver experiments](RECEIVE.md) · [Earlier measurements](MEASUREMENT.md)

**Leave OGM in control of real writes.** The installed operations can inform a decision. Keep the current path available and measure the result of that decision separately. A replay cannot make a claim about actual time saved.

## Putting real arrival pressure through the installed scheduler

[Scheduler evidence](https://github.com/aiur-team/aiur/issues/10235#issuecomment-8243527946) · [Public OGM data at af304ab1](https://github.com/aiur-team/open-game-maker/tree/af304ab1ae2e2838ac58529ce2ac1e32d438cf06/docs/research/2026-12-16-merge-throughput/data) · [Original study and definitions](../2026-12-15-aiur-v1-component-review/implementation/integration/OGM-THROUGHPUT.md)

**Observed.** On December 12, 09:00–11:00 UTC, core opened 40 PRs and landed four. The queue rose from 42 to 78. Both hours were busy, with 19 and 21 openings. All 40 arrivals had landed by the end of the published sample. Eleven had sync evidence (70 markers), one had a force-push marker and eight had conflict evidence. Those markers can include events after the burst. They cannot count real rebases or date every conflict.

| UTC window, 2026 | Open at start → end | Opened | Landed | CI runs on landed PRs | Runs per landing | Ready to merge, median / p90 | Landed with sync / force / conflict evidence |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Dec 11 | 22 → 43 | 102 | 79 | 148 | 1.87 | 1.56 / 3.76 h | 15 / 1 / 0 |
| Dec 12 | 43 → 128 | 169 | 82 | 244 | 2.98 | 5.13 / 9.65 h | 19 / 2 / 5 |
| Dec 12, 09–11 | 42 → 78 | 40 | 4 | 8 | 2.00 | 1.51 / 1.77 h | 0 / 1 / 0 |

Read each row's wait and CI columns by **merge time**. The four landings during the burst may have arrived much earlier. The table does not assign their CI runs or waits to all 40 arrivals. Median averages the middle pair. P90 uses nearest rank. On December 12, two closed unmerged, explaining the difference between 87 net arrivals and 85 additional open PRs. Zero observed conflict markers is not proof that the work was conflict-free.

**Replay.** We used [sampleIntake](../../../components/group-tickets/src/intake.ts#L102) and [paceStart](../../../components/group-scheduler/src/pace.ts#L99) from the [same installation](RECEIVE.md#how-to-read-these-results). Both are decisions. The actual grant and any effect still belong to the host and current claim authority.

| Check | Actual advice from the replay | How to interpret it |
| --- | --- | --- |
| Normal | Dec 11 had 6 hourly readings in normal and 18 finish-first. All 102 hypothetical offers passed, including 76 below the metering threshold. | Finish-first can preserve capacity for new work when near-ready demand is small. |
| Finish first | Dec 12 stayed in finish-first. 68 offers passed and 101 waited. During the burst, 3 passed at 09 and 2 at 10. Observation mode enforced zero pressure holds. | Enabling pacing changes advice into a hold. It does not grant a slot. |
| Sensitivity | Replacing the four-hour horizon with two or six changed the Dec 12 result to 59 or 76. Counting only non-drafts at four hours still gave 68. | The horizon is an analysis setting. Do not copy 14 as a fixed product limit. |
| Last-resort hold, injected | Remove landing events at 09–12 and hold the next three occupancy readings at 78 with no progress. The target stopped fresh starts at 11 and 12 (14 offers), then returned to finish-first at 13. | A separate empty target accepted an eligible candidate on every reading. Repairs bypass this fresh-start control. A stopped intake is local to one target. |
| Missing sample, injected | An incomplete 10:00 read held all 21 offers that hour under pacing. Repeated identical readings did not advance the pressure state. | Unknown evidence never supplied fresh capacity. Existing hard holds stayed effective even in observation mode. |

### Reproduce the pressure test

1. Verify the public blobs for `prs_core.csv`, `open_queue_hourly.csv`, `core_merged_ci.csv` and `conflict_events_host.csv` against the [pinned recount](../2026-12-15-aiur-v1-component-review/implementation/integration/ogm-throughput.mts#L10). Read only core. Join CI by PR number. Count a conflict marker when either conflict comments or host events were reported. Compare every hourly opening and landing count with the PR timestamps.
2. Start each UTC day with a new advisory history. Set the window to the previous day's landing count × horizon hours ÷ 24, rounded up. Use four hours for the central estimate, giving 15 and 14 respectively. Use hourly samples, default ratios and only the previous hour's arrival, landing and progress counts. Do not use the current hour's totals to decide its starts.
3. Use that hour's opening inventory as both place count and near-ready demand. Treat each PR opening as a hypothetical eligible fresh offer. Within each hour, interleave actual landing times and opening times, landings first on ties, then ascending PR number. Keep the history since the start of finish-first. Charge each successful preview once and credit each confirmed landing once. Compare the hold flag in both modes on the same input. Do not feed a different completion history back into the trace.
4. The trace lacks actual launch times, granted writers, work old enough to act on, complete conflict clocks and reliable base health. This sensitivity analysis assumed no incident, no current conflicts and zero overdue age. It used demand counts as stand-ins and did not reschedule withheld openings. In a real host an incomplete source stays unknown. Never authorize work from these assumptions.
5. Capture the active repository queue, base, merge receipts, actual grant and restart times, runner availability, rebases distinguished from syncs, failed and repeated checks, completed repairs and human interventions before tuning [#10235](https://github.com/aiur-team/aiur/issues/10235). Keep required hosted checks. Reuse the [existing landing contract](../2026-12-15-aiur-v1-component-review/implementation/integration/LANDING.md) for native queues and protected alternatives. Direct spare capacity to existing PRs first.

## A silent command

[Runner](../../../components/group-runner/src/session.ts#L307) asks for progress when it dispatches an eligible turn. [Progress](../../../components/group-runner/src/progress.ts) timestamps an estimate at the attempt owner and distinguishes a voluntary milestone from a reply. The request interval does not wake a silent model.

Extend the [installed example](../../../scripts/packages/cases/progress.test.mjs) with a synthetic clock. Start at 20% from a worker milestone, configure a minute interval and keep a command silent for twelve simulated minutes. Run twice. A read at the end and the next eligible turn are common to both.

| Policy | Reads during the command | Extra model turns | Display just before the next turn | Next reply |
| --- | ---: | ---: | --- | --- |
| Next turn | 0 | 0 | Last worker milestone 20%, 12 min old | 70%, just reported |
| Read local status every minute | 12 | 0 | Same milestone and age | Same reply |

Keep next-turn as the default. Display source, last observed time, step and age from the owner's clock. If no estimate exists show unknown. Show an independently observed tool completion separately. An opt-in local read can discover such evidence. Refreshing the same estimate must never refresh its age. No real command duration, network cost or time saving was measured. Preserve consent separately from progress and any turn pause under [#10374](https://github.com/aiur-team/aiur/issues/10374).

## Commitments across callers

[Result and next receiver check](https://github.com/aiur-team/aiur/issues/10234#issuecomment-8243634148) · [Intake host](../../../components/group-intake/examples/outcomes.mts) · [Acceptance](../../../components/group-tickets/src/acceptance.ts#L192)

We ran 18 short-lived calls from two client directories against the same host-owned SQLite store. Each had its own simulated login. A recorded and released three distinct obligations for preview, saving and title. B replayed the same input. Denying A ended its reads. B added offline support to saving. Replaying both message revisions left three tickets and versions **1, 2, 1**. An online-only pass against the offline agreement returned unknown. A matching independent check passed. Simulating native closure of the preview left both other tickets open. B's restricted list did not expose the original private wording.

The experiment used a mock tracker and supplied the versioned agreement, actual test identity, serving facts and external closure. It did not use two physical gateways, real identities or a real product build. Reuse [PR #10402](https://github.com/aiur-team/aiur/pull/10402) for the independent performed-check read. Its 32 synthetic cases cannot establish completeness of an intake conversation. Keep the raw commitment private. Link only reviewed public work and its evidence.

Recheck repeated faults under [#10236](https://github.com/aiur-team/aiur/issues/10236) and recover outstanding promises under [#10238](https://github.com/aiur-team/aiur/issues/10238) with an independent observation under [#10239](https://github.com/aiur-team/aiur/issues/10239) even when the work appears to have succeeded. Deterministically compare coverage, linked versions, terminal receipts and current serving evidence first. Give Meta Improve only approved excerpts and a sample of apparent successes. Count unsupported accusations, missed promises and cost. Ask the creator through Request only if the answer can change the outcome.

## One decision across three views

[Request Service and widget contract](../../../components/request/examples/REVIEWS.md) · [Waits](../../../components/request/examples/WAITS.md) · [Correction race](../../../components/group-intake/test/parallel-intake.test.mts#L162) · [OGM case](https://github.com/aiur-team/open-game-maker/issues/4850)

**Implemented in pieces.** [PR #10314](https://github.com/aiur-team/aiur/pull/10314) retains one versioned judgment, individual likes, dislikes, notes, general feedback and a request to review again. Rejecting every option selects none. It cannot silently choose the recommendation. Only an explicit current approval with a positive choice and no new review opens the gate. [PR #10370](https://github.com/aiur-team/aiur/pull/10370) rechecks the signer on reads. Neither operation proves what the creator saw.

| Boundary to exercise | What has to agree | If delivery is interrupted |
| --- | --- | --- |
| Chat, Dashboard and OGM | One project, authorized viewer, Request ID, step, revision, card IDs and exact image evidence. Show two screenshots with independent ratings and notes. Keep the media in the host. | Lose the reply and reconnect through a different view. Read the submission by its original key and responder. Replay twice. Expect one Command and one notification intent. The legacy writer remains authoritative if a client cannot carry the whole review. |
| Answer before landing | Resolve the current ticket and claim again. Amend only the active work, preserve the changed criterion and notify its current worker. | Move the merge between the read and the write. Refuse an obsolete update. Re-read the actual landing and reconcile the original operation before changing routes. |
| Answer after landing | Retain the shipped ticket. Open or reuse one correction linked to that revision and the changed agreement. | The parallel Intake test replays two callers, lost create and notice replies, and a changed owner. It proves one correction in that fixture. The next worker must actually receive the decision, relevant context, landed revision and new acceptance check. Remove each in turn. A notification by itself fails this check. |

The combined test is still open under [#10295](https://github.com/aiur-team/aiur/issues/10295), [#10237](https://github.com/aiur-team/aiur/issues/10237) and [#10234](https://github.com/aiur-team/aiur/issues/10234). Keep [#9133](https://github.com/aiur-team/aiur/issues/9133) for the gate and [#10406](https://github.com/aiur-team/aiur/issues/10406) for the receiving worker. We did not send a real creator answer, run three live clients, or observe that corrected product in service.

## What OGM actually uses

| Evidence | Consequence |
| --- | --- |
| [Eight development tickets](https://github.com/aiur-team/aiur/issues/10231#issuecomment-8204173317) used two adapter checks and 13 saved preview runs across the other six. Five had a merged PR at first observation. An exact file match helped separate edits. One word match was wrong. | Use suggestions while building OGM. OGM's coordinator still decided and shipped the work. The sample has no untreated comparison. |
| [Real plan replay](https://github.com/aiur-team/aiur/issues/10231#issuecomment-8216630675) kept the order of 119 steps and explained 15 of 16 open prerequisites. Four incomplete lists hid eight outside dependencies. | Carry incomplete coverage into the view. A partial list cannot establish readiness. Compare both readers on the same authorized input. |
| At the Dec 31 04:15 UTC check, [task conversation details](https://github.com/aiur-team/open-game-maker/pull/4800) and [open decisions and running work](https://github.com/aiur-team/open-game-maker/pull/4812) had merged with switches off. [Build Order](https://github.com/aiur-team/open-game-maker/pull/4801) was still a draft. | These are embedded readers. Check a clean first load, a task selection, new evidence, revocation, reconnect and fallback under each switch. Record which reader rendered the result. Merging a switch does not turn it on. |
| [Observed withdrawal delay](https://github.com/aiur-team/aiur/issues/10291#issuecomment-8240695027) was 10–55 seconds for the existing display. | Accept that observation for this view. It is neither a permission lifetime nor a service guarantee. On the next operation recheck authority and clear denied content. No remediation ticket for the accepted delay. |

Use a pinned individual export for a consumer. Keep creator scope, presentation, game rules and playability checks in OGM. Keep dispatch and writes there until one approved writer can replace the old route with a verified receipt and rollback. Do not dual-write. [Proposed destinations for all 48 groups](https://github.com/aiur-team/aiur/blob/92542918610cea651da3d95be3dd0def96254c2d/docs/research/2026-12-30-build-state/COMPONENTS.md) describe intended boundaries.

**Defer the broad productivity study.** After the joined factory works, compare similar changes through serving and a playable result. Include failures, retries, corrections, operator intervention, repeated scripts, token and CI cost, code clarity and usability. Save the old decision before suggesting a different one. A shorter local check, a closed ticket or more PRs per hour cannot demonstrate a better game. See [the measurement design](MEASUREMENT.md).
