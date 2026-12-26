# What manual coordination cost

**V1 planning review, 23 December 2026**

Open Game Maker’s longest reported delays came from work that fell out of sight. Agents also spent tokens waking to rediscover facts. All three audits describe rebuilding coordination tools, but none isolates how many tokens that took.

**V1 priority.** Give each result one owner. Put the approved way to get it in the next worker’s brief. A new PR should need a fresh verdict without anyone having to write another watcher.

The [report index][index] lists three completed audits at [c715b448][pin]. This review compares their full text with [V1 at 76a655c5][base]. No machine logs, private conversations, bills or independent timing data were available. The figures below are reported observations unless marked estimates or unknown. These audits cannot measure a before-and-after effect of leaving Aiur. The checks below are proposed acceptance cases. No implementation or runtime trial ran in this audit.

## Where the cost concentrates

Ranked by documented delivery impact first, then recurring consumption and breadth of exposure. Times and token counts remain in their original units. Incidents, work and wakes overlap. Do not add their totals.

| Rank | Shared cause | Strongest cost signal |
| ---: | --- | --- |
| 1 | Work existed only in the current session, a list or a message | [Two assignments waited about two days][di]. [Two lists stopped new tests for 14 h 34 min, a hold lasted about seven hours and 25 answers waited hours][si]. [Seven drafts were mistaken for landings][ci]. Silent work can consume no tokens and still be the most expensive delay. |
| 2 | Missing, stale or mismatched CI evidence triggered the wrong action | [About 20 hours and 28 runs before a billing refusal was understood][si]. [A saved retry cancelled current work twice, including 20 minutes the second time][di]. [Nine passing queue runs discarded in 5½ hours][ct]. Some retesting can be required after the candidate changes. |
| 3 | Models handled waiting, renewal, status and review transport | [1,150 of 2,295 automatic notices used no tool][sw]. [334 desktop wakes only rearmed a listener][dw]. [169M context tokens on 261 no-action coordination turns][cw]. Useful reasoning may require no tool. |
| 4 | Agents independently rebuilt and repaired the same operations | [92 of 109 shell scripts in one lane were sleep loops][sp]. [At least seven PR waiters and three restart scripts on desktop][dp]. [A cloud sweep was recreated over 200 times][cp]. Authoring, debugging and transfer costs are unknown. |
| 5 | A label or available machine stood in for ownership and capacity | [Duplicate repairs on three dates, an idle assignment, unintended paid usage and a 69-minute stop][di]. [Two prepaid jobs lost][si]. [Nine jobs waited on four runners][ci]. The spend, duplicate effort and wait attributable to each cause are unknown. |

### What the counts mean

| Source | Scope and limits | Interpretation |
| --- | --- | --- |
| [S, server][s] | 15 Dec 12:29 to 23 Dec 22:40 UTC. Local stop marker. Two coordinator sessions and 271 background agents, incomplete early coverage. | [867 of 1,136 child-wait notices][sw] used no tool. Another 41 only read and 228 acted. The 76% describes no tool, despite the broader wording in S1. Estimated work grouping assigns 21% of weighted usage to review relay and 12% to merging and publishing. This includes useful work. Weights approximate relative cost. |
| [D, desktop][d] | 16–23 Dec, gradual transition. Codex worker usage missing. Exclude the earlier muted-channel incident from the period. | [752 of 1,814 wakes][dw] counted as actions **by heuristic**, including status posts. No-action turns used about 472M of 2,221M tokens, largely cached, or 1.7M of 14.7M fresh input plus output. Those are different denominators. |
| [C, cloud][c] | 15 Dec 02:52 to 23 Dec 22:45 UTC. Exact stop unknown. One long session and 34 children. Seven short sessions lack complete usage. | [574M of 902M context tokens][cw] covered all coordination, including useful work. The rounded 60% headline cannot estimate avoidable usage. Messages count as action. The detailed 201 sweeps include one mixed wake beyond the 200 timer turns. [85 silent hours][ct] have unknown cause. Count no outage or savings from silence alone. |

- **One thread.** All three saw the same 1,139 comments over roughly 47–48 hours. [About 20 of 60 sampled comments][sm] repeated known facts. [About 315 of 1,139][dm] is a different heuristic for PR status. Neither establishes who read each comment. [Server][sm] counted 9,816 GitHub read commands and [desktop][dm] estimated 2,900. The API request count is unknown.
- **Overlapping windows.** [S reports 251 cancellations among 472 runs on 22 Dec][sc], [D reports 413 of 901 since 21 Dec][dt] and [C reports 146 of 405 PR runs on 22–23 Dec][ct]. They cover different scopes. D’s listed outcomes leave eight unspecified and C’s leave two. Six of C’s 39 queue runs have no listed pass or fail. Nine discarded greens are a subset of passes. D did not verify every cancellation cause. Count the 23 Dec cross-repository break once. D reports hours, C reports about an hour to repair. The endpoints may differ.
- **Different clocks.** [D’s last-check-to-merge medians][dt] were two and 37 minutes across two projects, with a 44-hour maximum in one. Opening-to-merge medians reverse the ordering. The cohorts differ and late checks shorten the first measure. [C’s quiet watcher acted on 14 of 21 turns versus 6 of 35 for a live stream][cw]. The workloads were unmatched. Compare matched workloads before predicting savings.

## Reuse before automation

Each new PR needs a current verdict. Reuse the listener, pagination logic and test selection rules across PRs. The [desktop estimate of at least 152 writes across 99 names][dp] includes tests. [Cloud wrote 97 scripts][cp], mostly product work. [Server backups and numbered relay handoffs][sp] show churn. None of those counts can identify independent rewrites or model calls.

**One repeated check shows both costs.** [S recorded seven versions of a test retry][sp]. [D lost a CI cycle by pushing before reading a local result][di]. [C reported about ten locally detectable failures taking 20–40 minutes each][ci]. They became rare after one gate script, but [that script copied the CI list and was revised twice][cp]. The reports describe the delay. The cost of maintaining each copy remains unknown. Use one reviewed project entry and check that a new nested test actually runs.

[Cloud also repeated full unit checks on eight PRs][cl] for a reported $0.61. A targeted helper fixed one named fault in 12 minutes for $0.48. Different tasks prevent a cost comparison. Preserve independent checks required by policy.

Use the [existing method lookup][reuse] in the first brief. Reuse a valid result when permitted. Otherwise invoke the same reviewed method with new inputs. A worker missing a capability contributes one scoped example to the existing owner. The next worker should find that result through the same route. This also applies to setup, research corrections, review decisions, artifact checks, release verification and recovery.

[Measure repeated effort][cost] separately from running the operation. Compare direct work, the current prototype and the shared path through verified delivery. Include finding, writing, correcting, reviewing, distributing and maintaining the method. Count shared setup once, include unsuccessful attempts and keep cached usage separate. Report unknown attribution without converting file counts to tokens. A tested native shortcut can remove the need for a helper entirely.

## What stays local

| Platform | Observed constraint | Keep or adapt |
| --- | --- | --- |
| [Server][sl] | Parked children could wake a long-lived parent. A session change broke listeners while host jobs survived. Some work was restricted to this host. | Keep the host's durable job and terminal receipt. Count any unavoidable parent wake. Keep restricted steps on an eligible destination. |
| [Desktop][dl] | Foreground use interrupts heavy work, disk reached 98%, and some tools are local. [266 of 336 monitor expirations][dw] only rearmed the listener. | Keep the working quiet/shared queue and local pause. Make renewal independent of the model. Use [retention checks][retention] before deleting anything. |
| [Cloud][cl] | A replacement environment lost timers. Messages could be one-way. Network and test environments differed. A helper was archived with half a result missing. | Require an authorized observer outside the lost session for unattended recovery. Expose unsupported delivery. Prefer a bounded helper with a named fault and collect its output. Preserve environment differences in diagnosis. |

## Findings and checks

S, D and C refer to section 8 of the [server][sr], [desktop][dr] and [cloud][cr] reports. Numbers identify recommendations. The evidence links point to the underlying observations. **Existing** refers to the reviewed plan. Delivery remains unverified. **Extend** identifies the missing check or decision. The issue links lead to the affected tickets. [One handoff source][cases] supplies both the per-ticket spec and agent brief.

| Finding | Evidence | Owning component and existing coverage | Spec and ticket changed | Check that would prove it |
| --- | --- | --- | --- | --- |
| S3, S6, D1, C10 — Invisible work and abandoned holds | [Lists, holds][si], [idle work][di] | Ticket Handling already derives eligibility. Build Queue owns desired order, Project Runtime owns project stops and the tracker owns manual labels. | Extend [cold recovery][cold] [#9093](https://github.com/aiur-team/aiur/issues/9093) | Remove local lists and the session. A complete pass finds both assignments and shows the orphaned hold. Expiring it cannot erase an independent stop. Check test, merge and publish separately. |
| D1, D8, D10, C3 — Competing writers and publication after a stop | [Repeated fixes][di], [late PRs][ci] | Intake matches intent. Work Claims fences the writer. The project owns fast checks. Workspace Manager retains the checkout. | Extend [publication][push] [#9071](https://github.com/aiur-team/aiur/issues/9071) | Race two repairs for one verified fault. One writer. Revoke its grant at commit or delete the base. No new draft or push. Preserve edits even under disk pressure. |
| S7, D2 — A delayed retry supersedes a live check | [Restart twice][di] | PR Check owns current proof. Workflow owns the successor and allowance. [Older coverage][l18] already rejects stale rework. | Extend [retry selection][retry] [#9098](https://github.com/aiur-team/aiur/issues/9098) | Save a failing run, queue a new attempt or advance the head, then fire the old helper. No submission or cancellation. Refuse an unfenced provider path. After proven recovery, race two signals for one authorized retry. |
| S7, D5, C2 — A queue entry vanishes | [Two green PRs][di], [ejection][ci] | Merge Queue owns admission and proof. [Draft][l02], [member association][l24] and [two green groups][prior] already disprove landing by status. | Extend [queue exit][eject] [#9102](https://github.com/aiur-team/aiur/issues/9102) | Fail a combined candidate. Remove a member. Confirm its actual state, responsible owner and next check. Neither disappearance nor a different repository’s PR with the same number can close it. |
| S4, C6 — An infrastructure incident looks like many code failures | [Refusal][si], [slow setup][ci] | CI Diagnosis owns cause. Incident Alerts owns the scoped episode. [Earlier coverage][l15] separates scheduling from testing. | Extend [pre-test failures][refusal] [#9189](https://github.com/aiur-team/aiur/issues/9189), [#9191](https://github.com/aiur-team/aiur/issues/9191) | Replay 28 confirmed refusals in one scope. One episode and no retries. Keep a setup timeout, unknown listing and an independent regression distinct. A shared name proves no shared cause. |
| D6, C7 — A moving dependency breaks unrelated PRs | [Desktop][di], [cloud][ci] | The consuming repo owns its pin. PR Check verifies scope. [Existing validation][games] covers the opposite dependency direction. | Extend [external inputs][inputs] [#9096](https://github.com/aiur-team/aiur/issues/9096) | Advance the upstream branch. Unchanged pins stay reproducible. Reject stale proof for a changed pin. A separate compatibility check reports drift without mass restarts. |
| D9 — Joint test on mixed versions | [Partial rollout][di] | Release Manager owns serving proof for each target. Workflow owns the join. | Extend [joint verification][joint] [#9276](https://github.com/aiur-team/aiur/issues/9276) | One target serves the old version. After it catches up, switch the other during the probe. Neither result verifies the approved pair. |
| S1, S2, D4, C1, C5 — Polling and lost waits | [Child notices][sw], [rearms][dw], [lost timers][ci] | Workflow owns the saved condition and deadline, Triggers the occurrence, Runner the attempt. [Registration recovery][park] already covers a lost hook. | Extend [quiet waits][wait] [#9063](https://github.com/aiur-team/aiur/issues/9063), [#9128](https://github.com/aiur-team/aiur/issues/9128), [#9131](https://github.com/aiur-team/aiur/issues/9131) | Lose the host between subscription and park. Overlap an event, timer and deadline. No renewal turn, at most one authorized continuation. An uncollected result prevents destructive archive. Also lose an active child before any PR. One overdue alert, no automatic replacement. |
| S9, D3, C1 — Repeated reads still miss changes | [Quota exhaustion][si], [page gap][ci] | GitHub Access owns budget and reads. Repo Events owns the source checkpoint. Message Bus owns retained delivery offsets. | Extend [shared observations][reader] [#9068](https://github.com/aiur-team/aiur/issues/9068), [#9125](https://github.com/aiur-team/aiur/issues/9125) | Two compatible refreshes share one call. Passive views add zero. Interrupt page two and race an edit of comment 101 with replay. Observe each version once. |
| D3, C4 — Connected but unread | [Missed instructions][di], [one-way channel][cl] | Capability Routing checks direction. Message Delivery owns recipient receipts. The action owner proves completion. | Extend [directions][directions] [#9253](https://github.com/aiur-team/aiur/issues/9253) | Replace the endpoint after enqueue. Keep the intended turn unconfirmed and signal a missed deadline once. A reconnect cannot silently redirect the order. |
| S5, D9 — An answer waits or resurfaces | [25 answers][si], [four restored cards][di] | Request owns the Command. Attention Inbox projects open revisions. Worker consumption has a separate [pilot check][pilot]. | Extend [answer projection][answer] [#9198](https://github.com/aiur-team/aiur/issues/9198) | With no agent running, reflect each of 25 structured answers in authorized work views within one minute in the fixture. Rebuild without restoring decided cards or hiding a newer question. |
| S8, S10, D9, C4, C9, C10 — Status and policy rebuilt by hand | [Repeated state][sm], [summaries][cp] | Fleet View reads authorized snapshots. Configuration owns effective rules. Runner binds them. Executor adds judgment only. | Extend [current work][cold] [#9207](https://github.com/aiur-team/aiur/issues/9207), [#9345](https://github.com/aiur-team/aiur/issues/9345) | Cold start without local IDs. Distinguish empty, absent and parked work. Show the next check. Reject obsolete rules at the next affected action. No passive API traffic. |
| D7, D8, C8 — Capacity differs across hosts | [Local queue][dp], [waiting jobs][ci], [credit race][si] | Host Capacity owns local permits, Scheduler placement and Spend Limits shared reservations. [Landing pressure][pressure] already meters intake. | Extend [eligible pools][host] [#9174](https://github.com/aiur-team/aiur/issues/9174), [#9153](https://github.com/aiur-team/aiur/issues/9153) | Nine waiting on four runners. Only compatible, unsubmitted work can move. Reject unfunded overflow. Race two aliases for the last prepaid units. At most one grant. |
| S2, D2, D10, C1, C9 — Agents recreate existing methods | [Versions][sp], [variants][dp], [overlap][cp] | The project or component owns its method. Skill Directory locates it. Code Health distinguishes consumers from conflicting declarations. | Extend [second caller][reuse] [#9220](https://github.com/aiur-team/aiur/issues/9220), [#9221](https://github.com/aiur-team/aiur/issues/9221), [#9105](https://github.com/aiur-team/aiur/issues/9105) | A fresh caller runs the right method on a different subject with no new script. A second public caller passes. A duplicate definition is flagged. Keep the direct path if faster. |
| Cross-report follow-up — Unknown cost of reinvention | [Weights][sw], [cached reads][dw], [context][cw] | Usage Ledger owns metering. Analytics records coverage. Optimize assesses alternatives. | Extend [method cost][cost] [#9187](https://github.com/aiur-team/aiur/issues/9187), [#9292](https://github.com/aiur-team/aiur/issues/9292) | One setup mirrored twice counts once. Two independent rewrites count twice, even when one is discarded. Missing authoring usage stays unknown. Do not recommend a wrapper on file counts alone. |

## Where a decision belongs

| Deterministic once authorized | Requires judgment |
| --- | --- |
| Apply current priority, eligibility, holds, scope and resource limits. Reconcile receipts after loss. | Decide priority, whether two reports describe the same fault and whether a capability belongs in the product. |
| Check identity, versions, deadlines, duplicate events, proof coverage and established retry conditions. | Interpret free text, diagnose an unfamiliar failure or conflict and decide which evidence would change the conclusion. |
| Verify a deployment, deliver a recorded decision and reconstruct outstanding work. | Judge the visual result, resolve conflicting instructions and authorize production under the project’s rules. |

### Differences and rejected shortcuts

- **Release.** S favors shipping tested work on green. D and C retain a human go decision. Keep [explicit authority][authority] and the existing reversible preview option. Reject an automatic 12-hour release. An expiring hold cannot satisfy a binding review.
- **One ledger or transport.** D favors one ledger and one channel. C favors replacing the status thread. Keep one record per fact and a shared view. The reports also credit direct messages with finding faults. Keep permitted conversations, including durable public decisions, without mirroring all traffic or assuming native delivery works both ways.
- **Every minute or never.** C proposes minute polling and no timer wakes. A bounded host check can reconcile a real obligation without a model. Honor budgets and backoff. A lost heartbeat cannot prove exit. Expose degraded or manual recovery when a host cannot survive session loss.
- **One-line waits.** Keep the [short request][wait] and defer a dedicated command until a caller needs one. An arbitrary callback would bypass the component responsible for the action.
- **Always retry, evict or skip.** Reject unconditional requeue, blanket restarts, grouping by test name, blanket repair exemptions and reusing a green result on a different tree. Keep [one landing path][path], a bounded reserve, exact proof and [test protections][health]. A protected branch may require a fresh run.
- **Local thresholds.** Four slots, a two-minute overflow delay, a 31-PR stop, device-specific usage thresholds and immediate checkout deletion are unsuitable defaults. Preserve permissions, reserves, measured capacity, paid-use controls and recovery.
- **Different first choices.** S starts with waits and holds, D with stale retries, C with the reader and queue exits. Preserve the held pilot and early reader. [Move 18 existing tickets earlier][priority] for unattended operation. A named caller can take the smaller missing piece first. No new component or required service.

## Evidence to keep from day one

[Ordinary test baselines](../2026-12-15-aiur-v1-component-review/implementation/integration/EXPERIMENTS.md#ordinary-component-checks) now record duration and coverage. They preserve failures and missing observations. To evaluate [reusing an approved operation][cost], compare equivalent verified outcomes and attributable usage. The three reports supply no measured token savings for that change.

## What would change the recommendation

On approved, comparable work, label urgent actions missed or incorrectly delayed, useful wakes, routine rearming, irreducible provider wakes and verified delivery separately. Check S’s suggested 5% non-deferrable threshold before suppressing parent notices and whether at least half the 92 loops fit a typed wait. Check D’s 70% actionable target over a week and C’s at-most-20% no-action target separately. Use a common rubric before a direct comparison. Treat S’s suggested one-third drop in total messages as a hypothesis, separate from the share of sampled comments repeating facts. Check that no decision or evidence is lost.

A lost instruction, duplicate effect, missed test or unauthorized charge defeats a local efficiency win. Compare total CI minutes per landing, median and slowest-tenth request-to-verified delivery, unmet obligations and human interventions. Compare context per verified repair and per merged repair for a small current brief versus a long session. Include unresolved attempts. Any live comparison requires [separate approval][trial]. The current evidence supports prioritizing these checks. It cannot establish a percentage saved.

[index]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/README.md
[pin]: https://github.com/aiur-team/aiur/tree/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead
[base]: https://github.com/aiur-team/aiur/blob/76a655c581006a160ff4a498f5a753346c5de0bf/V1.md
[s]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/nuc.md#L7-L14
[sw]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/nuc.md#L18-L42
[sm]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/nuc.md#L44-L54
[sc]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/nuc.md#L77
[si]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/nuc.md#L62-L75
[sp]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/nuc.md#L79-L93
[sl]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/nuc.md#L112-L128
[sr]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/nuc.md#L130-L145
[d]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/pc.md#L7-L13
[dw]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/pc.md#L17-L44
[dm]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/pc.md#L46-L60
[dt]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/pc.md#L62-L71
[di]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/pc.md#L77-L93
[dp]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/pc.md#L95-L110
[dl]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/pc.md#L127-L146
[dr]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/pc.md#L148-L215
[c]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/claude-cloud.md#L5-L13
[cw]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/claude-cloud.md#L17-L52
[ct]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/claude-cloud.md#L71-L76
[ci]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/claude-cloud.md#L80-L96
[cp]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/claude-cloud.md#L98-L115
[cl]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/claude-cloud.md#L132-L150
[cr]: https://github.com/aiur-team/aiur/blob/c715b4489516da6bd4342a74e3fc5b683b13f84c/docs/research/2026-12-23-coordination-overhead/claude-cloud.md#L152-L165
[cold]: ../2026-12-15-aiur-v1-component-review/implementation/integration/COORDINATION.md#recover-the-current-work
[push]: ../2026-12-15-aiur-v1-component-review/implementation/integration/LANDING.md#before-a-managed-push
[retry]: ../2026-12-15-aiur-v1-component-review/implementation/integration/LANDING.md#before-a-delayed-retry
[eject]: ../2026-12-15-aiur-v1-component-review/implementation/integration/LANDING.md#recover-a-removed-entry
[refusal]: ../2026-12-15-aiur-v1-component-review/implementation/integration/LANDING.md#classify-a-run-that-never-tested
[inputs]: ../2026-12-15-aiur-v1-component-review/implementation/integration/LANDING.md#pin-inputs-across-repositories
[joint]: ../2026-12-15-aiur-v1-component-review/implementation/launch/POST-MERGE.md#joint-verification
[wait]: ../2026-12-15-aiur-v1-component-review/implementation/integration/HANDOFFS.md#a-wait-that-outlives-its-caller
[reader]: ../2026-12-15-aiur-v1-component-review/implementation/integration/FRESHNESS.md#one-observation-for-many-consumers
[directions]: ../2026-12-15-aiur-v1-component-review/implementation/launch/PROGRESS.md#directions-that-need-a-reply
[answer]: ../2026-12-15-aiur-v1-component-review/implementation/integration/REQUEST.md#project-an-answer
[host]: ../2026-12-15-aiur-v1-component-review/implementation/integration/HOST-CAPACITY.md#before-offering-another-pool
[reuse]: ../2026-12-15-aiur-v1-component-review/implementation/integration/HANDOFFS.md#before-writing-a-helper
[cost]: ../2026-12-15-aiur-v1-component-review/implementation/integration/OPTIMIZE.md#the-cost-of-rebuilding-a-method
[retention]: ../2026-12-15-aiur-v1-component-review/implementation/integration/RETENTION.md#proposed-v1-process
[cases]: ../2026-12-15-aiur-v1-component-review/implementation/integration/handoffs.json
[pilot]: ../2026-12-15-aiur-v1-component-review/implementation/launch/PILOT.md#first-product-test
[authority]: ../2026-12-15-aiur-v1-component-review/implementation/launch/REVIEW-CYCLE.md#review-and-merge-authority
[path]: ../2026-12-15-aiur-v1-component-review/implementation/integration/QUEUE-PROVIDERS.md
[pressure]: ../2026-12-15-aiur-v1-component-review/implementation/integration/LANDING.md#decide-intake
[health]: ../2026-12-15-aiur-v1-component-review/implementation/integration/TEST-HEALTH.md
[priority]: ../2026-12-15-aiur-v1-component-review/implementation/launch/PRIORITIES.md#if-the-next-worker-repeats-setup
[park]: ../2026-12-15-aiur-v1-component-review/implementation/integration/HANDOFFS.md#finish-what-can-run-park-and-resume
[games]: ../2026-12-15-aiur-v1-component-review/implementation/integration/OGM-GAMES.md
[l02]: ../2026-12-15-aiur-v1-component-review/implementation/integration/history/landing.md#land-02
[l15]: ../2026-12-15-aiur-v1-component-review/implementation/integration/history/landing.md#land-15
[l18]: ../2026-12-15-aiur-v1-component-review/implementation/integration/history/landing.md#land-18
[l24]: ../2026-12-15-aiur-v1-component-review/implementation/integration/history/landing.md#land-24
[prior]: https://github.com/aiur-team/aiur/issues/9102#issuecomment-8003756912
[trial]: ../../../V1.md#build-order
