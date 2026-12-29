# Track the result a creator asked for

**V1 plan, 29 December 2026.** [#10231][plan] defines checks for [nine follow-ups](../launch/ORDER.md#creator-outcomes). No jobs, new grants or dispatch.

**40 of 48 unfinished bugs and features already had tickets.** Track each result the creator asks for. One outcome can span tickets and one ticket can serve multiple outcomes. Reserve [Request](REQUEST.md#the-smallest-decision) for a decision about a step.

## What failed and what exists

The [Open Game Maker audit][audit] studied one project, two sessions and two logins over 22–29 December. It did not test Aiur. See the [project handoff][mapping].

[546 entries][counts] contained **377 requests**. At week’s end 243 were done, 59 answered, 28 active, 27 stale, nine superseded, six waiting on the creator and five forgotten. Of 189 bugs and features, 111 got tickets unprompted, 24 after a reminder and four by creator direction. Another 46 got none, often going straight to a PR. Four needed none.

One reader assessed each part. A merge, live version or file could count as done. The team corrected one access finding and did not replay the app. Patterns overlap. The [cost ranking][patterns] reflects judgment without measured hours or dollar losses.

The middle column links to [V1 source at review][base]. A skill provides guidance. The last column separates existing plans from unverified guarantees.

| Finding | Evidence in V1 | Planned work and remaining gap |
| --- | --- | --- |
| [1. Expired freeze][p1]. Ten tickets and three PRs stayed held. Three more items waited. | [Tickets code][decide] separates timed, manual and per-step stops. | [Coordination](COORDINATION.md#give-paused-and-blocked-first-class-treatment) preserves other stops. [#10233][holds] needs event recovery and priority restoration. |
| [2. False completion][p2]. A feature stayed off. At least seven tickets stayed open after delivery. | [Closure code][close] checks acceptance. The [Release skill][release] checks serving build and audience. | [Post-merge checks](../launch/POST-MERGE.md) separate proofs. [#10234][proof] needs per-outcome delivery and regression checks. |
| [3. Missing parts][p3]. Two of four asks stayed in a plan. | The [Intake skill][compare] compares outcomes. [Submission code][submit] checks keyed writes. | [Shared handoff](INTAKE.md#shared-handoff) recovers a write. [#10232][capture] needs every part accounted for before reply. |
| [4. Invisible waits][p4]. Six waited. Dead channels and redundant confirmations may overlap. | [Request code][answer] records revision-bound answers. [Inbox][inbox] filters visible evidence. | [Decision rules](REQUEST.md#the-smallest-decision) limit blocking. [#10237][waits] needs working routes and a recheck after permission changes. |
| [5. Stopped workers][p5]. One stopped after 11 minutes. Another hit a spending limit. | [Tickets][reconcile] reconciles attempts, controls and PRs. | [Recovery](COORDINATION.md#recover-the-current-work) rebuilds work. [#10238][return] needs a promise and recipient to recover. |
| [6. Diverging orders][p6]. An estimated 81 lost priority without a decision. | [Build Order][order] analyzes edges. [Queue][queue] checks edits. | [Pickup](../launch/PLANNING.md#pickup) checks eligibility. [#10235][priority] needs explanations, omissions and idle time. |
| [7. Recurring defects][p7]. 110 requests drew 217 repeats including reminders. Regression count unknown. | [Intake][match] validates scope, candidates and claim revisions. | [Mixed feedback](INTAKE.md#mixed-feedback) separates effects. [#10236][repeat] must tie recurrences to gaps in earlier tests. |
| [8. Missing safeguard][p8]. An hourly check stopped for six days. Downstream losses unknown. | [Triggers][window] checks the latest window and skips unchanged inputs. | [Recovery reads](HANDOFFS.md#a-wait-that-outlives-its-caller) help known waits. [#10239][daily] needs independent missed-run detection. |
| [9. Noise][p9]. 53 preview tickets in three days. Common cause unproven. | [Alerts][signal] groups episodes and [records notices][notice]. | [Incident handling](../launch/POST-MERGE.md) reuses repairs. [#10240][alarms] needs one optional ticket per episode and separate filters. |

Existing fixtures exercise [lost tracker replies][prior-write] and [recovery of open incidents][prior-incident]. Reuse them. They leave the four-part handoff and the daily check’s own absence untested.

## One source for each fact

Join owner records by scoped references on the authorized host or tracker. A dashboard, handoff or session is a view. Keep original words, attachments and identities at the protected source. Filter summaries, links, counts and notices by current access.

1. **Intake** owns identity, intent revisions, agreed checks and work links. **Tickets** owns promises, recipients, managed holds and outstanding results. The tracker retains its lifecycle.
2. **Runner** observes attempts. **Work Claims** owns holder and generation. **Merge Queue** confirms landing. **Release** supplies serving identity and exposure. Independent verification supplies behavior evidence.
3. **Build Order** owns dependencies. **Build Queue** records priority decisions and projects one order using those edges and eligibility. **Request** owns decision revisions and answers. **Attention Inbox** projects waits and incidents.
4. **Triggers** tracks expected checks and coverage. **Incident Alerts** owns episodes and notice intent. Delivery supplies its own receipt. The tracker confirms writes.

**Precedence.** Check access before reads. Recheck authority, revision and required claim at each effect. Explicit stops, protected decisions, dependencies and spending limits survive changes in rank, permission or worker. Remove only the satisfied condition. Missing evidence holds just the dependent action. A stale event can prompt a read but cannot prove a result.

## Checks before adoption

Numbers refer to the [eleven recommendations][suggestions]. Replay the [audit examples][cases] with neutral fixtures through a second caller. Lose a reply and change access in every case. Compare with the owner rule, count writes, launches and notices, and report simulations, gaps and affected consumers.

### Capture each part

**1. Ledger, 4. Split, 5. File by default** [#10232][capture]. In a connected factory, key each part by project, source message, revision and part ID. Keep requester, time, protected original, message link and acceptance check. Persist four outcomes before acknowledging four asks. List each with its existing or new ticket, or mark it pending. A correction supersedes just its part. Replay preserves the other three identities. Show conflicting directions together and pause the disputed step.

Under standing authority, [compare first](INTAKE.md#shared-handoff), then automatically link or file each bug or feature before work, even for a tiny direct PR. Missing grant, incomplete search or uncertain write leaves work pending. Reconcile a lost reply by the original key. Never claim durable coverage without a store. Direct questions can end with an answer. Standalone previews, pasted text and alarms create no work.

**Operator check for [#10232][capture].** Before filing, an authorized lead selects a live ticket via the [read-only inspection command #10244](https://github.com/aiur-team/aiur/issues/10244). Try a possible duplicate and an extension with a stale owner label. Mark manual search, candidate mapping, claim checks and judgment separately. One ticket cannot prove search coverage. A label alone proves neither ownership nor release. Expect zero writes or takeovers.

Use [observed evidence #10243](https://github.com/aiur-team/aiur/issues/10243) in [ticket detail #10245](https://github.com/aiur-team/aiur/issues/10245). Count Intake only on an observed call with its trigger and route. Distinguish denied access, a confirmed skipped step and missing evidence. A lost result stays unknown. Separate fixtures from live calls.

Compare similar live cases against manual checks at the same scope. Include missing and unfinished cases in the denominator. Compare interventions, retries, quality and time to [verified delivery](#prove-the-promised-result) independently of inspection success.

### Resume exactly one hold

**2. Testable deferrals** [#10233][holds]. Save reason, owner, review time, priority and a versioned end on the exact scope. Accept a date, verified release, PR landing or authorized answer. Reject new indefinite deferrals. Flag old ones for review. Manual pauses require explicit authorized removal.

Hold until release 5. Ignore a different target. Lose the right event and end the session. Recheck within the configured interval, five minutes by default. Restore priority once, honoring later decisions. Replay against a renewal and a separate stop. Both survive. Restoring rank launches nothing.

### Prove the promised result

**3. Close on proof** [#10234][proof]. Show landing, serving build on the intended target, enabled audience and independent ordinary-user check separately. A merged feature disabled for everyone stays open. A check matching revision, target and cohort satisfies only its part. Disabling it two days later reopens that outcome once. Keep the proof and link a repair. [Rollback][rollback] can restore service while breaking the promise.

Aiur closes a shared ticket only after every active promise meets its agreed scope. An answer, file or PR-only request can end earlier. Unknown or conflicting evidence leaves delivery unverified. Reconcile stale open tickets under current authority. Preserve external closes and [earned Done](../launch/POST-MERGE.md). Reopen the result without restarting the writer. Separate cancellation and supersession from success.

### Keep one working order

**6. Generated order** [#10235][priority]. Put an urgent bug first. Tell the previous priority setter which items moved, who changed them and why. A fresh worker sees the same order. Flag omissions from a complete snapshot. A missing page means unknown coverage. Show blocked or held work with reason and review time. Flag eligible inactivity once after a configurable 48 hours. Polls, alarms and bot comments cannot reset that clock.

**9. Detect repeats** [#10236][repeat]. Ignore duplicate delivery. Answer reminders with status. A fix passed in one context and fails in another supported context. Have the agent or reviewer confirm the match in scope. Keep both reports and identify the test gap. Reopen once, reuse active work or link one repair. Apply one bounded increase within policy and explicit order. An uncertain match or a similar title in another project changes nothing.

### Clear only the right waits

**7. One list per person** [#10237][waits]. Show responder, affected step, reminder time, permitted default (including stay blocked) and verified route or delivery gap. After routine confirmations are waived, list all permitted pending cases. Recheck each affected revision. Resume a covered step once under its current grant or explain each constraint. A protected [visual review][visual] still needs an authorized Command. Silence grants nothing. Preserve unrelated projects and spending limits.

A dead channel leaves the wait visible. [Reconnect][reconnect] through an authorized route once. An answer accepted before the reminder prevents the send. A stale reply or duplicate cannot wake a worker.

### Recover the promise

**8. Promises, 10. Generated handoffs** [#10238][return]. Stop a worker 11 minutes into a freeze. With no deliverable, show the promise as unstarted or queued and notify its recipient once if allowed. Replay with a saved branch, then with an existing PR. Retain each partial result, attempt history, freeze and spend stop. A missed heartbeat or expired lease cannot justify replacement. See [ticket recovery][recovery].

End the session. A [second authorized login][consumer] reconstructs all four parts, two still open, including the stopped promise, a hold, a wait and its responder. Include two outcomes sharing one ticket. Show the missed check below. Repeat with restricted access and no private disclosure. Reconnection needs no handwritten list or new assignment.

### Check the checker

**11. Daily review** [#10239][daily]. End the Executor session. An authorized independent host compares source coverage, outcomes and work daily. Record each expected window, completion and coverage, even if unchanged. Send one digest of changes to Incident Alerts covering lost asks, expired holds, overdue waits, stopped promises, missing or idle work and closure without proof. Partial or stale data cannot yield a clean report. Never wake an agent for unchanged evidence. Keep urgent hold and decision checks separate.

Miss a window entirely. An independent observer reports absence or failure once at the deadline. A later run preserves the gap. Without that observer show manual or unmonitored coverage.

**Alarm control** [#10240][alarms] supports recommendation 11. Replay 53 failures for one verified project, resource and cause. Update one episode and at most one authorized ticket by episode key across retries and host loss. Preserve counts and evidence. Separate different causes and recurrences after recovery. Uncertainty cannot justify combining tickets. Keep a matching creator report visible independently. Alarms confer no priority.

## Why this sequence

Preserve [Runner priority and the baseline](../launch/PRIORITIES.md#outside-the-baseline). Outcome records enable recovery. Address the two costliest failures next, then frequent priority losses and repeats. Waits and stopped promises feed daily checks. Alarm grouping can proceed independently. See [integration dependencies](../launch/ORDER.md#creator-outcomes) or run `node docs/v1.mts order requests`.

First check Aiur **building software**. Later, a host such as Open Game Maker can [embed Aiur](EMBEDDED.md) with separate permissions for chat, tickets, previews and reviews. Its views reuse the same owner records.

[audit]: https://github.com/aiur-team/open-game-maker/blob/04b4d01c6ea85b89fb76fce980487cc075a41ff6/docs/research/2026-12-29-request-audit/README.md#L3-L17
[counts]: https://github.com/aiur-team/open-game-maker/blob/04b4d01c6ea85b89fb76fce980487cc075a41ff6/docs/research/2026-12-29-request-audit/README.md#L19-L45
[patterns]: https://github.com/aiur-team/open-game-maker/blob/04b4d01c6ea85b89fb76fce980487cc075a41ff6/docs/research/2026-12-29-request-audit/README.md#L47-L128
[p1]: https://github.com/aiur-team/open-game-maker/blob/04b4d01c6ea85b89fb76fce980487cc075a41ff6/docs/research/2026-12-29-request-audit/README.md#L51-L63
[p2]: https://github.com/aiur-team/open-game-maker/blob/04b4d01c6ea85b89fb76fce980487cc075a41ff6/docs/research/2026-12-29-request-audit/README.md#L65-L74
[p3]: https://github.com/aiur-team/open-game-maker/blob/04b4d01c6ea85b89fb76fce980487cc075a41ff6/docs/research/2026-12-29-request-audit/README.md#L76-L83
[p4]: https://github.com/aiur-team/open-game-maker/blob/04b4d01c6ea85b89fb76fce980487cc075a41ff6/docs/research/2026-12-29-request-audit/README.md#L85-L92
[p5]: https://github.com/aiur-team/open-game-maker/blob/04b4d01c6ea85b89fb76fce980487cc075a41ff6/docs/research/2026-12-29-request-audit/README.md#L94-L100
[p6]: https://github.com/aiur-team/open-game-maker/blob/04b4d01c6ea85b89fb76fce980487cc075a41ff6/docs/research/2026-12-29-request-audit/README.md#L102-L108
[p7]: https://github.com/aiur-team/open-game-maker/blob/04b4d01c6ea85b89fb76fce980487cc075a41ff6/docs/research/2026-12-29-request-audit/README.md#L110-L115
[p8]: https://github.com/aiur-team/open-game-maker/blob/04b4d01c6ea85b89fb76fce980487cc075a41ff6/docs/research/2026-12-29-request-audit/README.md#L117-L122
[p9]: https://github.com/aiur-team/open-game-maker/blob/04b4d01c6ea85b89fb76fce980487cc075a41ff6/docs/research/2026-12-29-request-audit/README.md#L124-L128
[suggestions]: https://github.com/aiur-team/open-game-maker/blob/04b4d01c6ea85b89fb76fce980487cc075a41ff6/docs/research/2026-12-29-request-audit/README.md#L137-L156
[cases]: https://github.com/aiur-team/open-game-maker/blob/04b4d01c6ea85b89fb76fce980487cc075a41ff6/docs/research/2026-12-29-request-audit/README.md#L158-L168
[mapping]: https://github.com/aiur-team/open-game-maker/issues/4705#issuecomment-8188365415
[base]: https://github.com/aiur-team/aiur/tree/d48afd24a4dee1bf0a58b0f3ac4f9601e9b33250/components
[prior-write]: https://github.com/aiur-team/aiur/blob/d48afd24a4dee1bf0a58b0f3ac4f9601e9b33250/components/group-intake/test/parallel-intake.test.mts#L112-L132
[prior-incident]: https://github.com/aiur-team/aiur/blob/d48afd24a4dee1bf0a58b0f3ac4f9601e9b33250/components/incident-alerts/test/watchdog.test.ts#L234-L248
[decide]: https://github.com/aiur-team/aiur/blob/d48afd24a4dee1bf0a58b0f3ac4f9601e9b33250/components/group-tickets/src/decide.ts#L59-L108
[close]: https://github.com/aiur-team/aiur/blob/d48afd24a4dee1bf0a58b0f3ac4f9601e9b33250/components/group-tickets/src/close.ts#L84-L133
[release]: https://github.com/aiur-team/aiur/blob/d48afd24a4dee1bf0a58b0f3ac4f9601e9b33250/components/release-manager/SKILL.md#L6-L13
[compare]: https://github.com/aiur-team/aiur/blob/d48afd24a4dee1bf0a58b0f3ac4f9601e9b33250/components/group-intake/SKILL.md#L6-L28
[submit]: https://github.com/aiur-team/aiur/blob/d48afd24a4dee1bf0a58b0f3ac4f9601e9b33250/components/group-intake/src/submit.ts#L70-L119
[answer]: https://github.com/aiur-team/aiur/blob/d48afd24a4dee1bf0a58b0f3ac4f9601e9b33250/components/request/request-service/respond.ts#L18-L54
[inbox]: https://github.com/aiur-team/aiur/blob/d48afd24a4dee1bf0a58b0f3ac4f9601e9b33250/components/attention-inbox/src/inbox.ts#L46-L102
[reconcile]: https://github.com/aiur-team/aiur/blob/d48afd24a4dee1bf0a58b0f3ac4f9601e9b33250/components/group-tickets/src/reconcile.ts#L181-L251
[order]: https://github.com/aiur-team/aiur/blob/d48afd24a4dee1bf0a58b0f3ac4f9601e9b33250/components/group-build-order/planner/analyzeOrder.ts#L18-L73
[queue]: https://github.com/aiur-team/aiur/blob/d48afd24a4dee1bf0a58b0f3ac4f9601e9b33250/components/group-queue/src/commit.ts#L52-L105
[match]: https://github.com/aiur-team/aiur/blob/d48afd24a4dee1bf0a58b0f3ac4f9601e9b33250/components/group-intake/src/intake-policy.ts#L47-L101
[window]: https://github.com/aiur-team/aiur/blob/d48afd24a4dee1bf0a58b0f3ac4f9601e9b33250/components/group-triggers/windows.ts#L29-L64
[signal]: https://github.com/aiur-team/aiur/blob/d48afd24a4dee1bf0a58b0f3ac4f9601e9b33250/components/incident-alerts/src/signal.ts#L44-L91
[notice]: https://github.com/aiur-team/aiur/blob/d48afd24a4dee1bf0a58b0f3ac4f9601e9b33250/components/incident-alerts/src/notices.ts#L81-L116
[plan]: https://github.com/aiur-team/aiur/issues/10231
[capture]: https://github.com/aiur-team/aiur/issues/10232
[holds]: https://github.com/aiur-team/aiur/issues/10233
[proof]: https://github.com/aiur-team/aiur/issues/10234
[priority]: https://github.com/aiur-team/aiur/issues/10235
[repeat]: https://github.com/aiur-team/aiur/issues/10236
[waits]: https://github.com/aiur-team/aiur/issues/10237
[return]: https://github.com/aiur-team/aiur/issues/10238
[daily]: https://github.com/aiur-team/aiur/issues/10239
[alarms]: https://github.com/aiur-team/aiur/issues/10240
[recovery]: https://github.com/aiur-team/aiur/issues/9095#issuecomment-8188265710
[visual]: https://github.com/aiur-team/aiur/issues/9133#issuecomment-8188268152
[reconnect]: https://github.com/aiur-team/aiur/issues/9254#issuecomment-8188277174
[rollback]: https://github.com/aiur-team/aiur/issues/9278#issuecomment-8188294121
[consumer]: https://github.com/aiur-team/aiur/issues/9346#issuecomment-8188310790
