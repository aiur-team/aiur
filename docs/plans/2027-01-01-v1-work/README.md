# V1 delivery research

**January 1, 2027 · 104 studies · 104 ticket guides · 495 acceptance examples**

[All 104 roles and priorities](order.md) · [Waves and capacity](validation.md) · [Graph](graph.json) · [Operator checks](operator-checks.md) · [OGM baseline](ogm-baseline.md) · [Voice update](../../product-review/VOICE-UPDATE.md)

[Requirements](requirements.md) · [Decisions](decisions.md) · [Owner questions](questions-or-commands.md) · [Shared order](../../product-review/queue/README.md) · [Contributor guide](../../product-review/queue/PICKUP.md)

**[23:44 UTC engineering update](../../product-review/2027-01-01-v1-integration.md)** · [Architecture review](../../product-review/2027-01-01-orchestration.md) · [PR decisions](../../product-review/2027-01-01-v1-prs.md). This research and interactive map describe an earlier capture. Check the latest handoff and live queue before choosing work.

**[Interactive order and dependency map](Aiur-V1.html)** · On GitHub choose **Download raw file** and open the saved HTML locally. It works offline. Filter the 104 rows by wave, role, priority, status or lane. Select a ticket to see its restrictions, conflicts and evidence. The first view includes deferred devices. Select **17 checks + 1 input** for the original active path. The links to GitHub require a connection.

Use [the shared page](../../product-review/queue/README.md) to choose work. At [capture .136](https://github.com/aiur-team/aiur/blob/48636b8db126d813f1931828b699f9b5c36c25ee/docs/product-review/queue/queue.json), 104 open issues had priority, feature, lane, role and complexity on GitHub. All file pickups were held. A role describes the requested help. It cannot assign work.

Readings use [7ebaf78b](https://github.com/aiur-team/aiur/tree/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f) unless the study states otherwise. Only [the notice test](https://github.com/aiur-team/aiur/commit/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b) changed by the capture at 383e2f9f. [Proof inventory and all 48 rule sources](verification.md) · [Label guide](../../product-review/queue/PICKUP.md#read-the-labels-in-the-same-queue)

## What changed our understanding

- The first missing public step after a verified draft is a durable handoff to a permitted reader. A two-pickup exercise cannot assume a third pickup for repair.
- A previously readable PR can lose its ticket list without changing its number. Preserve the first reservation and refresh the affected choice. Keep the separate continuation decision with the owner.
- The supplied receiver can demonstrate the expected profile. A real host must still establish what the original worker received after restart.
- Earlier issue bodies may list more paths than the current approved set. Use the later decision and preserve the narrower active scope while any disagreement remains unresolved.

## Acceptance by outcome

Each of the 104 issues belongs to one of the following 14 areas. Use the [current order](../../product-review/queue/README.md) to choose what to work on. An area explains where each decision and observation belongs. It creates no file permission or separate priority.

| Outcome | Issues |
|---|---:|
| [One order for project and outside workers](../../spec/2027-01-01-v1-work/workers.md) | 19 |
| [Runner, recovery and message delivery](../../spec/2027-01-01-v1-work/execution.md) | 7 |
| [Review and repair after interruption](../../spec/2027-01-01-v1-work/repairs.md) | 7 |
| [Ticket outcomes and queue priority](../../spec/2027-01-01-v1-work/tickets.md) | 12 |
| [Requests, attention and overdue checks](../../spec/2027-01-01-v1-work/requests.md) | 9 |
| [A supervised game change](../../spec/2027-01-01-v1-work/game.md) | 5 |
| [Landing and independent evidence](../../spec/2027-01-01-v1-work/landing.md) | 4 |
| [Verification, costs and the build](../../spec/2027-01-01-v1-work/quality.md) | 5 |
| [Dashboard, history and navigation](../../spec/2027-01-01-v1-work/dashboard.md) | 9 |
| [Host, fleet and operator exercises](../../spec/2027-01-01-v1-work/fleet.md) | 12 |
| [Phone and watch follow-ups](../../spec/2027-01-01-v1-work/device.md) | 6 |
| [Project assembly and coordination](../../spec/2027-01-01-v1-work/coordination.md) | 3 |
| [Documentation and website](../../spec/2027-01-01-v1-work/site.md) | 4 |
| [Earlier release CI](../../spec/2027-01-01-v1-work/legacy.md) | 2 |

## Research by existing issue

Each guide connects a decision to its files or missing scope, dependencies, conflicts, examples and expected evidence. The checklist describes what would count. No new execution is implied. The study preserves the reasoning and prior art.

| Rank | Issue | Research | Worker role | Size | Guide |
|---:|---|---|---|---:|---|
| 1 | [#10456](https://github.com/aiur-team/aiur/issues/10456) | [Bounded pickup host](../../research/2027-01-01-v1-work/10456.md) | lead | 4 | [Guide](tickets/10456.md) |
| 2 | [#10406](https://github.com/aiur-team/aiur/issues/10406) | [Runner receiver](../../research/2027-01-01-v1-work/10406.md) | review | 3 | [Guide](tickets/10406.md) |
| 3 | [#10433](https://github.com/aiur-team/aiur/issues/10433) | [Tickets admission](../../research/2027-01-01-v1-work/10433.md) | review | 2 | [Guide](tickets/10433.md) |
| 4 | [#10413](https://github.com/aiur-team/aiur/issues/10413) | [Repair notice](../../research/2027-01-01-v1-work/10413.md) | research | 3 | [Guide](tickets/10413.md) |
| 5 | [#10291](https://github.com/aiur-team/aiur/issues/10291) | [OGM and delivery](../../research/2027-01-01-v1-work/10291.md) | lead | 5 | [Guide](tickets/10291.md) |
| 6 | [#9064](https://github.com/aiur-team/aiur/issues/9064) | [Runner pilot](../../research/2027-01-01-v1-work/9064.md) | lead | 3 | [Guide](tickets/9064.md) |
| 7 | [#10600](https://github.com/aiur-team/aiur/issues/10600) | [Confirmed claim read](../../research/2027-01-01-v1-work/10600.md) | review | 2 | [Guide](tickets/10600.md) |
| 8 | [#10613](https://github.com/aiur-team/aiur/issues/10613) | [Unstored draft version](../../research/2027-01-01-v1-work/10613.md) | code | 3 | [Guide](tickets/10613.md) |
| 9 | [#10659](https://github.com/aiur-team/aiur/issues/10659) | [Shared linked PR scopes](../../research/2027-01-01-v1-work/10659.md) | review | 2 | [Guide](tickets/10659.md) |
| 10 | [#10673](https://github.com/aiur-team/aiur/issues/10673) | [Checkout handback](../../research/2027-01-01-v1-work/10673.md) | review | 2 | [Guide](tickets/10673.md) |
| 11 | [#10674](https://github.com/aiur-team/aiur/issues/10674) | [Intake prior notices](../../research/2027-01-01-v1-work/10674.md) | review | 3 | [Guide](tickets/10674.md) |
| 12 | [#10689](https://github.com/aiur-team/aiur/issues/10689) | [Uncertain queue admissions](../../research/2027-01-01-v1-work/10689.md) | review | 2 | [Guide](tickets/10689.md) |
| 13 | [#10708](https://github.com/aiur-team/aiur/issues/10708) | [Third repair finding](../../research/2027-01-01-v1-work/10708.md) | review | 2 | [Guide](tickets/10708.md) |
| 14 | [#10735](https://github.com/aiur-team/aiur/issues/10735) | [Wait for a queue refresh](../../research/2027-01-01-v1-work/10735.md) | review | 1 | [Guide](tickets/10735.md) |
| 15 | [#10740](https://github.com/aiur-team/aiur/issues/10740) | [Read an existing draft](../../research/2027-01-01-v1-work/10740.md) | review | 2 | [Guide](tickets/10740.md) |
| 16 | [#10741](https://github.com/aiur-team/aiur/issues/10741) | [Command refresh reason](../../research/2027-01-01-v1-work/10741.md) | review | 2 | [Guide](tickets/10741.md) |
| 17 | [#10751](https://github.com/aiur-team/aiur/issues/10751) | [Reused finding on a new wait](../../research/2027-01-01-v1-work/10751.md) | review | 2 | [Guide](tickets/10751.md) |
| 18 | [#10753](https://github.com/aiur-team/aiur/issues/10753) | [Attention pass recovery](../../research/2027-01-01-v1-work/10753.md) | review | 2 | [Guide](tickets/10753.md) |
| 19 | [#10757](https://github.com/aiur-team/aiur/issues/10757) | [New PR between selections](../../research/2027-01-01-v1-work/10757.md) | code | 2 | [Guide](tickets/10757.md) |
| 20 | [#10764](https://github.com/aiur-team/aiur/issues/10764) | [Shared ticket descriptions](../../research/2027-01-01-v1-work/10764.md) | review | 2 | [Guide](tickets/10764.md) |
| 21 | [#10773](https://github.com/aiur-team/aiur/issues/10773) | [Local check evidence](../../research/2027-01-01-v1-work/10773.md) | review | 3 | [Guide](tickets/10773.md) |
| 22 | [#10775](https://github.com/aiur-team/aiur/issues/10775) | [Review after restart](../../research/2027-01-01-v1-work/10775.md) | review | 2 | [Guide](tickets/10775.md) |
| 23 | [#10782](https://github.com/aiur-team/aiur/issues/10782) | [Multi-outcome handoff](../../research/2027-01-01-v1-work/10782.md) | review | 2 | [Guide](tickets/10782.md) |
| 24 | [#10795](https://github.com/aiur-team/aiur/issues/10795) | [Unresolved publications](../../research/2027-01-01-v1-work/10795.md) | review | 2 | [Guide](tickets/10795.md) |
| 25 | [#10447](https://github.com/aiur-team/aiur/issues/10447) | [Handoffs](../../research/2027-01-01-v1-work/10447.md) | lead | 1 | [Guide](tickets/10447.md) |
| 26 | [#10461](https://github.com/aiur-team/aiur/issues/10461) | [Repair delivery](../../research/2027-01-01-v1-work/10461.md) | research | 3 | [Guide](tickets/10461.md) |
| 27 | [#10488](https://github.com/aiur-team/aiur/issues/10488) | [Shared Scheduler](../../research/2027-01-01-v1-work/10488.md) | review | 3 | [Guide](tickets/10488.md) |
| 28 | [#10487](https://github.com/aiur-team/aiur/issues/10487) | [Contributor instructions](../../research/2027-01-01-v1-work/10487.md) | research | 2 | [Guide](tickets/10487.md) |
| 29 | [#10408](https://github.com/aiur-team/aiur/issues/10408) | [Intake correction](../../research/2027-01-01-v1-work/10408.md) | review | 3 | [Guide](tickets/10408.md) |
| 30 | [#10437](https://github.com/aiur-team/aiur/issues/10437) | [Repair transfer](../../research/2027-01-01-v1-work/10437.md) | review | 3 | [Guide](tickets/10437.md) |
| 31 | [#10414](https://github.com/aiur-team/aiur/issues/10414) | [Attention Inbox](../../research/2027-01-01-v1-work/10414.md) | research | 4 | [Guide](tickets/10414.md) |
| 32 | [#9254](https://github.com/aiur-team/aiur/issues/9254) | [Message Delivery](../../research/2027-01-01-v1-work/9254.md) | review | 3 | [Guide](tickets/9254.md) |
| 33 | [#10602](https://github.com/aiur-team/aiur/issues/10602) | [Command continuation](../../research/2027-01-01-v1-work/10602.md) | code | 4 | [Guide](tickets/10602.md) |
| 34 | [#10643](https://github.com/aiur-team/aiur/issues/10643) | [Shared draft pictures](../../research/2027-01-01-v1-work/10643.md) | review | 2 | [Guide](tickets/10643.md) |
| 35 | [#10717](https://github.com/aiur-team/aiur/issues/10717) | [Publish confirmed decisions](../../research/2027-01-01-v1-work/10717.md) | code | 3 | [Guide](tickets/10717.md) |
| 36 | [#10770](https://github.com/aiur-team/aiur/issues/10770) | [One structural queue reader](../../research/2027-01-01-v1-work/10770.md) | code | 2 | [Guide](tickets/10770.md) |
| 37 | [#10790](https://github.com/aiur-team/aiur/issues/10790) | [From review to Tracker](../../research/2027-01-01-v1-work/10790.md) | code | 2 | [Guide](tickets/10790.md) |
| 38 | [#10797](https://github.com/aiur-team/aiur/issues/10797) | [Changed facts after confirmation](../../research/2027-01-01-v1-work/10797.md) | research | 3 | [Guide](tickets/10797.md) |
| 39 | [#10494](https://github.com/aiur-team/aiur/issues/10494) | [Contributor adapter](../../research/2027-01-01-v1-work/10494.md) | review | 3 | [Guide](tickets/10494.md) |
| 40 | [#10412](https://github.com/aiur-team/aiur/issues/10412) | [Merge Queue](../../research/2027-01-01-v1-work/10412.md) | review | 3 | [Guide](tickets/10412.md) |
| 41 | [#10380](https://github.com/aiur-team/aiur/issues/10380) | [Review events](../../research/2027-01-01-v1-work/10380.md) | research | 4 | [Guide](tickets/10380.md) |
| 42 | [#10538](https://github.com/aiur-team/aiur/issues/10538) | [Continuation after landing](../../research/2027-01-01-v1-work/10538.md) | lead | 4 | [Guide](tickets/10538.md) |
| 43 | [#10457](https://github.com/aiur-team/aiur/issues/10457) | [Snapshot checkpoint](../../research/2027-01-01-v1-work/10457.md) | code | 2 | [Guide](tickets/10457.md) |
| 44 | [#9906](https://github.com/aiur-team/aiur/issues/9906) | [Dashboard Build](../../research/2027-01-01-v1-work/9906.md) | review | 3 | [Guide](tickets/9906.md) |
| 45 | [#10371](https://github.com/aiur-team/aiur/issues/10371) | [Build links](../../research/2027-01-01-v1-work/10371.md) | review | 2 | [Guide](tickets/10371.md) |
| 46 | [#10372](https://github.com/aiur-team/aiur/issues/10372) | [Build reconnect](../../research/2027-01-01-v1-work/10372.md) | review | 2 | [Guide](tickets/10372.md) |
| 47 | [#10374](https://github.com/aiur-team/aiur/issues/10374) | [Runner pause](../../research/2027-01-01-v1-work/10374.md) | review | 3 | [Guide](tickets/10374.md) |
| 48 | [#10233](https://github.com/aiur-team/aiur/issues/10233) | [Ticket deferrals](../../research/2027-01-01-v1-work/10233.md) | review | 3 | [Guide](tickets/10233.md) |
| 49 | [#10431](https://github.com/aiur-team/aiur/issues/10431) | [Changed choice](../../research/2027-01-01-v1-work/10431.md) | review | 3 | [Guide](tickets/10431.md) |
| 50 | [#10295](https://github.com/aiur-team/aiur/issues/10295) | [OGM choices](../../research/2027-01-01-v1-work/10295.md) | research | 3 | [Guide](tickets/10295.md) |
| 51 | [#10238](https://github.com/aiur-team/aiur/issues/10238) | [Abandoned work](../../research/2027-01-01-v1-work/10238.md) | review | 3 | [Guide](tickets/10238.md) |
| 52 | [#10296](https://github.com/aiur-team/aiur/issues/10296) | [OGM ticket drawer](../../research/2027-01-01-v1-work/10296.md) | review | 3 | [Guide](tickets/10296.md) |
| 53 | [#10544](https://github.com/aiur-team/aiur/issues/10544) | [API publication](../../research/2027-01-01-v1-work/10544.md) | review | 1 | [Guide](tickets/10544.md) |
| 54 | [#10559](https://github.com/aiur-team/aiur/issues/10559) | [History coverage](../../research/2027-01-01-v1-work/10559.md) | lead | 2 | [Guide](tickets/10559.md) |
| 55 | [#10634](https://github.com/aiur-team/aiur/issues/10634) | [Current Usage read](../../research/2027-01-01-v1-work/10634.md) | review | 2 | [Guide](tickets/10634.md) |
| 56 | [#10696](https://github.com/aiur-team/aiur/issues/10696) | [Installed evidence order](../../research/2027-01-01-v1-work/10696.md) | review | 2 | [Guide](tickets/10696.md) |
| 57 | [#10756](https://github.com/aiur-team/aiur/issues/10756) | [Idle finding handoff](../../research/2027-01-01-v1-work/10756.md) | review | 2 | [Guide](tickets/10756.md) |
| 58 | [#10768](https://github.com/aiur-team/aiur/issues/10768) | [Failed group comparison](../../research/2027-01-01-v1-work/10768.md) | review | 2 | [Guide](tickets/10768.md) |
| 59 | [#10779](https://github.com/aiur-team/aiur/issues/10779) | [CI subprocess evidence](../../research/2027-01-01-v1-work/10779.md) | review | 2 | [Guide](tickets/10779.md) |
| 60 | [#10794](https://github.com/aiur-team/aiur/issues/10794) | [Superseded requests](../../research/2027-01-01-v1-work/10794.md) | review | 2 | [Guide](tickets/10794.md) |
| 61 | [#10796](https://github.com/aiur-team/aiur/issues/10796) | [Filed repair priority](../../research/2027-01-01-v1-work/10796.md) | review | 2 | [Guide](tickets/10796.md) |
| 62 | [#10800](https://github.com/aiur-team/aiur/issues/10800) | [Inbox acceptance rule](../../research/2027-01-01-v1-work/10800.md) | code | 1 | [Guide](tickets/10800.md) |
| 63 | [#10376](https://github.com/aiur-team/aiur/issues/10376) | [Build navigation](../../research/2027-01-01-v1-work/10376.md) | review | 2 | [Guide](tickets/10376.md) |
| 64 | [#10235](https://github.com/aiur-team/aiur/issues/10235) | [Queue editor](../../research/2027-01-01-v1-work/10235.md) | code | 3 | [Guide](tickets/10235.md) |
| 65 | [#10237](https://github.com/aiur-team/aiur/issues/10237) | [Request and Inbox](../../research/2027-01-01-v1-work/10237.md) | review | 3 | [Guide](tickets/10237.md) |
| 66 | [#10405](https://github.com/aiur-team/aiur/issues/10405) | [Proof inventory](../../research/2027-01-01-v1-work/10405.md) | research | 3 | [Guide](tickets/10405.md) |
| 67 | [#10153](https://github.com/aiur-team/aiur/issues/10153) | [V1 verification](../../research/2027-01-01-v1-work/10153.md) | lead | 3 | [Guide](tickets/10153.md) |
| 68 | [#9095](https://github.com/aiur-team/aiur/issues/9095) | [Tickets worker](../../research/2027-01-01-v1-work/9095.md) | review | 3 | [Guide](tickets/9095.md) |
| 69 | [#9133](https://github.com/aiur-team/aiur/issues/9133) | [Workflow gate](../../research/2027-01-01-v1-work/9133.md) | review | 3 | [Guide](tickets/9133.md) |
| 70 | [#10720](https://github.com/aiur-team/aiur/issues/10720) | [Hidden reading mark](../../research/2027-01-01-v1-work/10720.md) | code | 2 | [Guide](tickets/10720.md) |
| 71 | [#10234](https://github.com/aiur-team/aiur/issues/10234) | [Delivery evidence](../../research/2027-01-01-v1-work/10234.md) | research | 4 | [Guide](tickets/10234.md) |
| 72 | [#9346](https://github.com/aiur-team/aiur/issues/9346) | [Executor fallback](../../research/2027-01-01-v1-work/9346.md) | review | 2 | [Guide](tickets/9346.md) |
| 73 | [#10236](https://github.com/aiur-team/aiur/issues/10236) | [Repair intake](../../research/2027-01-01-v1-work/10236.md) | research | 3 | [Guide](tickets/10236.md) |
| 74 | [#10239](https://github.com/aiur-team/aiur/issues/10239) | [Missed checks](../../research/2027-01-01-v1-work/10239.md) | research | 4 | [Guide](tickets/10239.md) |
| 75 | [#9351](https://github.com/aiur-team/aiur/issues/9351) | [OGM questions](../../research/2027-01-01-v1-work/9351.md) | research | 3 | [Guide](tickets/9351.md) |
| 76 | [#9349](https://github.com/aiur-team/aiur/issues/9349) | [Workflow display](../../research/2027-01-01-v1-work/9349.md) | research | 2 | [Guide](tickets/9349.md) |
| 77 | [#10262](https://github.com/aiur-team/aiur/issues/10262) | [Donate notice test](../../research/2027-01-01-v1-work/10262.md) | review | 1 | [Guide](tickets/10262.md) |
| 78 | [#10332](https://github.com/aiur-team/aiur/issues/10332) | [Website evidence](../../research/2027-01-01-v1-work/10332.md) | review | 2 | [Guide](tickets/10332.md) |
| 79 | [#10452](https://github.com/aiur-team/aiur/issues/10452) | [Website layout](../../research/2027-01-01-v1-work/10452.md) | design | 1 | [Guide](tickets/10452.md) |
| 80 | [#9179](https://github.com/aiur-team/aiur/issues/9179) | [Run Telemetry](../../research/2027-01-01-v1-work/9179.md) | review | 2 | [Guide](tickets/9179.md) |
| 81 | [#9202](https://github.com/aiur-team/aiur/issues/9202) | [Project Runtime](../../research/2027-01-01-v1-work/9202.md) | review | 2 | [Guide](tickets/9202.md) |
| 82 | [#9419](https://github.com/aiur-team/aiur/issues/9419) | [Updates](../../research/2027-01-01-v1-work/9419.md) | code | 3 | [Guide](tickets/9419.md) |
| 83 | [#9422](https://github.com/aiur-team/aiur/issues/9422) | [Factory assembly](../../research/2027-01-01-v1-work/9422.md) | code | 4 | [Guide](tickets/9422.md) |
| 84 | [#9206](https://github.com/aiur-team/aiur/issues/9206) | [Machine Gateway](../../research/2027-01-01-v1-work/9206.md) | review | 2 | [Guide](tickets/9206.md) |
| 85 | [#9183](https://github.com/aiur-team/aiur/issues/9183) | [Run Snapshots](../../research/2027-01-01-v1-work/9183.md) | review | 2 | [Guide](tickets/9183.md) |
| 86 | [#9187](https://github.com/aiur-team/aiur/issues/9187) | [Analytics](../../research/2027-01-01-v1-work/9187.md) | review | 2 | [Guide](tickets/9187.md) |
| 87 | [#9210](https://github.com/aiur-team/aiur/issues/9210) | [Fleet View](../../research/2027-01-01-v1-work/9210.md) | review | 3 | [Guide](tickets/9210.md) |
| 88 | [#9318](https://github.com/aiur-team/aiur/issues/9318) | [Phone brief](../../research/2027-01-01-v1-work/9318.md) | design | 1 | [Guide](tickets/9318.md) |
| 89 | [#9321](https://github.com/aiur-team/aiur/issues/9321) | [Watch brief](../../research/2027-01-01-v1-work/9321.md) | design | 1 | [Guide](tickets/9321.md) |
| 90 | [#9354](https://github.com/aiur-team/aiur/issues/9354) | [Provider option](../../research/2027-01-01-v1-work/9354.md) | research | 3 | [Guide](tickets/9354.md) |
| 91 | [#9820](https://github.com/aiur-team/aiur/issues/9820) | [V0 Listener CI](../../research/2027-01-01-v1-work/9820.md) | research | 2 | [Guide](tickets/9820.md) |
| 92 | [#10107](https://github.com/aiur-team/aiur/issues/10107) | [V0 lifecycle CI](../../research/2027-01-01-v1-work/10107.md) | research | 2 | [Guide](tickets/10107.md) |
| 93 | [#10133](https://github.com/aiur-team/aiur/issues/10133) | [Design export](../../research/2027-01-01-v1-work/10133.md) | design | 2 | [Guide](tickets/10133.md) |
| 94 | [#9319](https://github.com/aiur-team/aiur/issues/9319) | [Phone resume](../../research/2027-01-01-v1-work/9319.md) | review | 2 | [Guide](tickets/9319.md) |
| 95 | [#9322](https://github.com/aiur-team/aiur/issues/9322) | [Watch replay](../../research/2027-01-01-v1-work/9322.md) | design | 1 | [Guide](tickets/9322.md) |
| 96 | [#9258](https://github.com/aiur-team/aiur/issues/9258) | [Transcripts](../../research/2027-01-01-v1-work/9258.md) | review | 2 | [Guide](tickets/9258.md) |
| 97 | [#9278](https://github.com/aiur-team/aiur/issues/9278) | [Release Manager](../../research/2027-01-01-v1-work/9278.md) | review | 2 | [Guide](tickets/9278.md) |
| 98 | [#9282](https://github.com/aiur-team/aiur/issues/9282) | [Activity Board](../../research/2027-01-01-v1-work/9282.md) | review | 3 | [Guide](tickets/9282.md) |
| 99 | [#9301](https://github.com/aiur-team/aiur/issues/9301) | [Editor preview](../../research/2027-01-01-v1-work/9301.md) | review | 3 | [Guide](tickets/9301.md) |
| 100 | [#9314](https://github.com/aiur-team/aiur/issues/9314) | [Device Pairing](../../research/2027-01-01-v1-work/9314.md) | review | 3 | [Guide](tickets/9314.md) |
| 101 | [#9317](https://github.com/aiur-team/aiur/issues/9317) | [Push Relay](../../research/2027-01-01-v1-work/9317.md) | review | 3 | [Guide](tickets/9317.md) |
| 102 | [#9320](https://github.com/aiur-team/aiur/issues/9320) | [Phone browser](../../research/2027-01-01-v1-work/9320.md) | review | 2 | [Guide](tickets/9320.md) |
| 103 | [#9323](https://github.com/aiur-team/aiur/issues/9323) | [Watch comparison](../../research/2027-01-01-v1-work/9323.md) | review | 2 | [Guide](tickets/9323.md) |
| 104 | [#9343](https://github.com/aiur-team/aiur/issues/9343) | [Fleet acceptance](../../research/2027-01-01-v1-work/9343.md) | lead | 3 | [Guide](tickets/9343.md) |

Worker roles and sizes are planning estimates. One is a localized change and five is an outcome across systems. A role identifies the kind of help needed. The actual evidence owner, permission and equipment are separate. See the holds on the shared page before taking any action.
