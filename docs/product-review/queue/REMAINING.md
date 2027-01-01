# How much V1 work remains?

**January 1, 2027 at 20:42 UTC · Planning observation .135 · [V1 at 7ebaf78b][base]**

[Find work in the shared order](README.md#every-remaining-ticket) · [What a worker can do](PICKUP.md) · [Machine view](queue.json) · [Recorded inputs](sources.json) · [Voice brief](../VOICE.md)

**17 active items from the original plan. 104 open issues across the repository. Zero new file assignments available.** Those figures answer different questions. A change can be on V1 while its user still cannot complete the job. I recommend deciding which small returns are complete, then testing the remaining behavior once with the real consumer.

| Question | Answer at this observation | How to check |
|---|---|---|
| What is left of the original plan? | 285 original tickets, 261 landings recorded, **24 open**. Of those, **17** are active work, six are deferred Phone and Watch items and one is the final fleet exercise. | Intersect the original issue IDs from [`node docs/v1.mts order all`][vorder] with `order` in the captured page. “Active” here means in scope. It says nothing about current staffing. |
| How many issues does everyone see? | **104** = 24 original + **80** later or other issues. These include follow-up checks, integration, decisions, coordination, site work and older work. | Each ID occurs once in [the queue](README.md). A label means the work is visible. |
| What about reviews? | **21** open PRs, **17** targeting V1, four elsewhere. 22 issues have a PR hold by reference or file overlap. One PR can affect multiple issues. | [PR heads and paths](sources.json) · [Live V1 PRs][pulljan]. Keep review feedback on the PR. Never add 21 to the issue count. |
| What can another writer take? | **0**. Every row carries a hold. The planner selected zero through either worker route. One unresolved desk record remains on [#10559](https://github.com/aiur-team/aiur/issues/10559). | [What the page means](PICKUP.md#can-i-start) · [Reproduction](method.md). Check the latest base, PR and claims again. An elapsed deadline cannot free a file. |
| What can we promise for Monday? | A supervised demonstration remains the useful target. Native recovery, review delivery and a real game outcome still need witnesses. No credible completion percentage for autonomous delivery. | [Eleven stages][status] · [Who can move each result](../VOICE-NOTES.md#what-can-proceed-in-parallel). |

The [December 31 reconciliation][orig] explicitly records **17 original active checks**. The same 17 are still open. A deleted conversation cannot establish which count a particular reply used. Two other 17s are easy to confuse with it. There were 17 PRs into V1, and the [released command on .134][evidence] displayed only 17 of 104 titles. Use the full web table or JSON when following work.

## The original 17

**All 17 still name an operator as the next role.** Each is missing an exact file return scope on this page. Additional code writers cannot substitute for the requested observations. A worker can help an operator by checking an existing example and marking the first simulated response, where that review is already within scope.

| Result | Count | Remaining checks |
|---|---:|---|
| Recover one original worker | 1 | [#9064](https://github.com/aiur-team/aiur/issues/9064) · Qualify the standalone caller. Distinguish submission, actual start, saved answer, independent readback and exit. |
| Finish after a disconnect | 4 | [#9095](https://github.com/aiur-team/aiur/issues/9095) [#9133](https://github.com/aiur-team/aiur/issues/9133) [#9254](https://github.com/aiur-team/aiur/issues/9254) [#9346](https://github.com/aiur-team/aiur/issues/9346) · Complete the ticket, reopen one pending design choice, recover a handoff and finish without Executor. |
| Keep the same history across views | 6 | [#9179](https://github.com/aiur-team/aiur/issues/9179) [#9183](https://github.com/aiur-team/aiur/issues/9183) [#9187](https://github.com/aiur-team/aiur/issues/9187) [#9210](https://github.com/aiur-team/aiur/issues/9210) [#9258](https://github.com/aiur-team/aiur/issues/9258) [#9282](https://github.com/aiur-team/aiur/issues/9282) · Recover gaps and compare snapshots, digest, fleet, transcript and activity views. #9183 also depends on the later #10457. #9210 also needs the gateway. |
| Recover a project and a machine | 2 | [#9202](https://github.com/aiur-team/aiur/issues/9202) [#9206](https://github.com/aiur-team/aiur/issues/9206) · Restart under shared load. Replace a paused receiver without losing the original answer. |
| Confirm what the user sees | 4 | [#9278](https://github.com/aiur-team/aiur/issues/9278) [#9301](https://github.com/aiur-team/aiur/issues/9301) [#9314](https://github.com/aiur-team/aiur/issues/9314) [#9317](https://github.com/aiur-team/aiur/issues/9317) · Verify the served rollback, lost editor reply, scoped device reconnect and single sender result. |

Outside the 17, Phone [#9318](https://github.com/aiur-team/aiur/issues/9318) [#9319](https://github.com/aiur-team/aiur/issues/9319) [#9320](https://github.com/aiur-team/aiur/issues/9320) and Watch [#9321](https://github.com/aiur-team/aiur/issues/9321) [#9322](https://github.com/aiur-team/aiur/issues/9322) [#9323](https://github.com/aiur-team/aiur/issues/9323) are deferred. [#9343](https://github.com/aiur-team/aiur/issues/9343) is the final fleet and rollback check. Its inputs include the deferred device work. Show a smaller rehearsal under its own name.

## Why the number grew

**66 at midnight + 187 created − 149 closed = 104 open.** On January 1 through the observation, **143** issues opened and closed the same day. Only **six** closures removed earlier work. That left **60** earlier items plus **44** new ones. Eighteen of those 44 new open issues belong to the common worker path. Work really did arrive faster than it closed. A good deal of it separated specific checks from the larger outcome.

**Observed issue totals over the day, UTC**

[01:52 · 70](https://github.com/aiur-team/aiur/blob/2239b1ef29bf35567ae3d95b86ab8fd979d6de2b/docs/product-review/queue/queue.json) → [03:37 · 93](https://github.com/aiur-team/aiur/blob/c7ec9a25855deedd13bcfacc70097cdb6ff2f859/docs/product-review/queue/queue.json) → [07:59 · 93](https://github.com/aiur-team/aiur/blob/9ce48b8f50ec4ad99abb2b6181e11cd9ced43f9d/docs/product-review/queue/queue.json) → [11:54 · 87](https://github.com/aiur-team/aiur/blob/a99e18448b79e03cdeaf7d792c6ef5e3e95355a9/docs/product-review/queue/queue.json) → [15:43 · 105](https://github.com/aiur-team/aiur/blob/c4cc5d9f109397c49eb81e0ef34ef25b07f32809/docs/product-review/queue/queue.json) → [19:34 · 104](https://github.com/aiur-team/aiur/blob/9aed5d54661776b9b2513418f34b70f7d3e13de1/docs/product-review/queue/queue.json) → [20:00 · 104](https://github.com/aiur-team/aiur/blob/244c027d21bebcf7fa989dabe1f7c0d6eab209bc/docs/product-review/queue/queue.json) → [20:42 · 104](sources.json).

These are all open issues, exclusive of PRs. I reconstructed the flow using [creation][issuejan] and [closure][closedjan] times and checked all seven earlier issue sets, including their IDs. The six older closures were #10392, #10404, #10409, #10415, #10417 and #10434. Creation and final closure times can miss intermediate reopens. The live searches will keep changing. The [V1 history][firstday] separately shows 158 first-parent commits with distinct PR numbers through 20:00. A landing may deliver an example while the real handoff stays open.

### A single count for each question

Apply the following rules in order to the 104 IDs to separate the next kind of decision. An issue counts in its first matching row only. This explains the workload. Only [Build Queue](README.md) determines selection.

| Kind of decision | Count | Who can move it |
|---|---:|---|
| In the original plan | 24 | Assigned operators and component owners distinguish the 17 active results, six deferred items and final acceptance. |
| Recent explicit landing report with exact scope reproduced below | 19 | Lead and responsible reader compare the existing return to its acceptance criteria. Keep wider host work visible. |
| Remaining issue with an open PR hold | 22 | Existing author, reader and authorized decision maker reconcile the current head and overlapping paths first. |
| Remaining issue with open prerequisites | 22 | Integration owner identifies the missing evidence in the named inputs. |
| Remaining project, field, operator or older work | 17 | Read the role and hold on the queue row. These include a stopped checkout, coordination, field observations, site decisions and work outside V1. |
| **Total** | **104** | **No second backlog.** |

## Where the work ends

This is a map of user outcomes for the same 104 issue IDs. A ticket appears once under its primary purpose. Some affect several outcomes. “New” means opened on January 1 and still open at the observation. Follow each row to its ID list, then use the actual queue for priority, files and evidence.

| Outcome | Open | New | Completion test or boundary |
|---|---:|---:|---|
| Same worker experience | 19 | 18 | A contributor and a project worker see the same eligible work and reason. Each can recover the original claim, get feedback, repair their own draft and find another job. |
| Worker execution | 10 | 0 | One identified worker receives the right task, survives interruption and produces a saved result. A second reader can recover it without a second start. |
| Review and delivery | 12 | 7 | A missed wake is recovered. The correct author gets each current finding, can fix it and receives a decision on that exact revision. |
| Creator and game | 17 | 6 | A real request survives correction, review and delivery. An independent observer sees the approved behavior in the intended game build. |
| Queue and progress | 14 | 7 | The same attempt, outstanding waits and gaps survive a restart. An observer can distinguish unknown, running and finished work. |
| Verification and measurement | 12 | 3 | The installed consumer agrees with an independent check. Conflicting evidence, cost corrections and real operator results remain visible. |
| Coordination and distribution | 6 | 3 | Agents can find the decision. A clean consumer can exercise the intended components. Site, release and distribution choices stay with their owners. |
| Deferred and other work | 14 | 0 | Resolve real demand before starting optional integrations. Keep Phone and Watch, main-branch work, provider choices and older regressions outside the Monday claim. |
| **All issues** | **104** | **44** | Each issue counted once. |

<details>
<summary>See the 104 tickets by outcome</summary>

- **Same worker experience** · [#10456](https://github.com/aiur-team/aiur/issues/10456) [#10600](https://github.com/aiur-team/aiur/issues/10600) [#10659](https://github.com/aiur-team/aiur/issues/10659) [#10673](https://github.com/aiur-team/aiur/issues/10673) [#10735](https://github.com/aiur-team/aiur/issues/10735) [#10740](https://github.com/aiur-team/aiur/issues/10740) [#10741](https://github.com/aiur-team/aiur/issues/10741) [#10757](https://github.com/aiur-team/aiur/issues/10757) [#10764](https://github.com/aiur-team/aiur/issues/10764) [#10773](https://github.com/aiur-team/aiur/issues/10773) [#10488](https://github.com/aiur-team/aiur/issues/10488) [#10487](https://github.com/aiur-team/aiur/issues/10487) [#10602](https://github.com/aiur-team/aiur/issues/10602) [#10717](https://github.com/aiur-team/aiur/issues/10717) [#10770](https://github.com/aiur-team/aiur/issues/10770) [#10797](https://github.com/aiur-team/aiur/issues/10797) [#10494](https://github.com/aiur-team/aiur/issues/10494) [#10538](https://github.com/aiur-team/aiur/issues/10538) [#10262](https://github.com/aiur-team/aiur/issues/10262)
- **Worker execution** · [#10406](https://github.com/aiur-team/aiur/issues/10406) [#10433](https://github.com/aiur-team/aiur/issues/10433) [#9064](https://github.com/aiur-team/aiur/issues/9064) [#10374](https://github.com/aiur-team/aiur/issues/10374) [#10238](https://github.com/aiur-team/aiur/issues/10238) [#9095](https://github.com/aiur-team/aiur/issues/9095) [#9133](https://github.com/aiur-team/aiur/issues/9133) [#9346](https://github.com/aiur-team/aiur/issues/9346) [#9202](https://github.com/aiur-team/aiur/issues/9202) [#9206](https://github.com/aiur-team/aiur/issues/9206)
- **Review and delivery** · [#10413](https://github.com/aiur-team/aiur/issues/10413) [#10708](https://github.com/aiur-team/aiur/issues/10708) [#10751](https://github.com/aiur-team/aiur/issues/10751) [#10775](https://github.com/aiur-team/aiur/issues/10775) [#10461](https://github.com/aiur-team/aiur/issues/10461) [#10437](https://github.com/aiur-team/aiur/issues/10437) [#9254](https://github.com/aiur-team/aiur/issues/9254) [#10380](https://github.com/aiur-team/aiur/issues/10380) [#10689](https://github.com/aiur-team/aiur/issues/10689) [#10790](https://github.com/aiur-team/aiur/issues/10790) [#10412](https://github.com/aiur-team/aiur/issues/10412) [#10768](https://github.com/aiur-team/aiur/issues/10768)
- **Creator and game** · [#10291](https://github.com/aiur-team/aiur/issues/10291) [#10613](https://github.com/aiur-team/aiur/issues/10613) [#10674](https://github.com/aiur-team/aiur/issues/10674) [#10782](https://github.com/aiur-team/aiur/issues/10782) [#10408](https://github.com/aiur-team/aiur/issues/10408) [#10643](https://github.com/aiur-team/aiur/issues/10643) [#10431](https://github.com/aiur-team/aiur/issues/10431) [#10295](https://github.com/aiur-team/aiur/issues/10295) [#10296](https://github.com/aiur-team/aiur/issues/10296) [#10794](https://github.com/aiur-team/aiur/issues/10794) [#10800](https://github.com/aiur-team/aiur/issues/10800) [#10237](https://github.com/aiur-team/aiur/issues/10237) [#10234](https://github.com/aiur-team/aiur/issues/10234) [#10236](https://github.com/aiur-team/aiur/issues/10236) [#10239](https://github.com/aiur-team/aiur/issues/10239) [#9301](https://github.com/aiur-team/aiur/issues/9301) [#9278](https://github.com/aiur-team/aiur/issues/9278)
- **Queue and progress** · [#10753](https://github.com/aiur-team/aiur/issues/10753) [#10795](https://github.com/aiur-team/aiur/issues/10795) [#10414](https://github.com/aiur-team/aiur/issues/10414) [#10457](https://github.com/aiur-team/aiur/issues/10457) [#9906](https://github.com/aiur-team/aiur/issues/9906) [#10371](https://github.com/aiur-team/aiur/issues/10371) [#10372](https://github.com/aiur-team/aiur/issues/10372) [#10233](https://github.com/aiur-team/aiur/issues/10233) [#10559](https://github.com/aiur-team/aiur/issues/10559) [#10756](https://github.com/aiur-team/aiur/issues/10756) [#10796](https://github.com/aiur-team/aiur/issues/10796) [#10376](https://github.com/aiur-team/aiur/issues/10376) [#10235](https://github.com/aiur-team/aiur/issues/10235) [#10720](https://github.com/aiur-team/aiur/issues/10720)
- **Verification and measurement** · [#10634](https://github.com/aiur-team/aiur/issues/10634) [#10696](https://github.com/aiur-team/aiur/issues/10696) [#10779](https://github.com/aiur-team/aiur/issues/10779) [#10405](https://github.com/aiur-team/aiur/issues/10405) [#10153](https://github.com/aiur-team/aiur/issues/10153) [#9179](https://github.com/aiur-team/aiur/issues/9179) [#9183](https://github.com/aiur-team/aiur/issues/9183) [#9187](https://github.com/aiur-team/aiur/issues/9187) [#9210](https://github.com/aiur-team/aiur/issues/9210) [#9258](https://github.com/aiur-team/aiur/issues/9258) [#9282](https://github.com/aiur-team/aiur/issues/9282) [#9343](https://github.com/aiur-team/aiur/issues/9343)
- **Coordination and distribution** · [#10447](https://github.com/aiur-team/aiur/issues/10447) [#10544](https://github.com/aiur-team/aiur/issues/10544) [#10332](https://github.com/aiur-team/aiur/issues/10332) [#10452](https://github.com/aiur-team/aiur/issues/10452) [#9419](https://github.com/aiur-team/aiur/issues/9419) [#9422](https://github.com/aiur-team/aiur/issues/9422)
- **Deferred and other work** · [#9351](https://github.com/aiur-team/aiur/issues/9351) [#9349](https://github.com/aiur-team/aiur/issues/9349) [#9354](https://github.com/aiur-team/aiur/issues/9354) [#9820](https://github.com/aiur-team/aiur/issues/9820) [#10107](https://github.com/aiur-team/aiur/issues/10107) [#10133](https://github.com/aiur-team/aiur/issues/10133) [#9318](https://github.com/aiur-team/aiur/issues/9318) [#9321](https://github.com/aiur-team/aiur/issues/9321) [#9319](https://github.com/aiur-team/aiur/issues/9319) [#9322](https://github.com/aiur-team/aiur/issues/9322) [#9320](https://github.com/aiur-team/aiur/issues/9320) [#9323](https://github.com/aiur-team/aiur/issues/9323) [#9314](https://github.com/aiur-team/aiur/issues/9314) [#9317](https://github.com/aiur-team/aiur/issues/9317)

</details>

## Where to stop repeating work

I found **19** open tickets with explicit recent landing reports from the project Claude lead. For each I matched the reported landing against V1 history, checked the changed paths against its published scope and looked for later changes on V1. All **39** paths matched. None changed again through [the captured revision][base]. This is a deliberately narrow sample of reported landings since 15:00 UTC. Other issues also contain landed work. Exact paths establish which work is present. They cannot establish the behavior of a live host.

**Fifteen narrow returns need a disposition.** Fourteen describe independent work for another issue. The remaining one, #10757, extends the same selection case and feeds #10488. The project reader should compare each return with the ticket's original boundary, including its required evidence and handback. If those are complete, record acceptance on the child and keep the distinct consumer check with its existing owner. If something is missing, say precisely what on the existing ticket. A link below indicates the next consumer. It changes no dependency.

| Issue and local work | Return | Where the next evidence belongs |
|---|---|---|
| [#10600](https://github.com/aiur-team/aiur/issues/10600) Confirmed claim read | [PR 10702](https://github.com/aiur-team/aiur/pull/10702) · [report](https://github.com/aiur-team/aiur/issues/10600#issuecomment-8286835326) | [#10538](https://github.com/aiur-team/aiur/issues/10538) · Use the confirmed Scheduler answer after a landing in #10602 and #10717. |
| [#10659](https://github.com/aiur-team/aiur/issues/10659) Shared linked PR scopes | [PR 10669](https://github.com/aiur-team/aiur/pull/10669) · [report](https://github.com/aiur-team/aiur/issues/10659#issuecomment-8286825541) | [#10488](https://github.com/aiur-team/aiur/issues/10488) · Compare the first eligible scope on both routes when a linked PR touches one file of a larger ticket. |
| [#10673](https://github.com/aiur-team/aiur/issues/10673) Checkout handback | [PR 10678](https://github.com/aiur-team/aiur/pull/10678) · [report](https://github.com/aiur-team/aiur/issues/10673#issuecomment-8286837696) | [#10494](https://github.com/aiur-team/aiur/issues/10494) · Observe the interrupted handback and next session on one checkout. |
| [#10708](https://github.com/aiur-team/aiur/issues/10708) Third repair finding | [PR 10723](https://github.com/aiur-team/aiur/pull/10723) · [report](https://github.com/aiur-team/aiur/issues/10708#issuecomment-8286849946) | [#10437](https://github.com/aiur-team/aiur/issues/10437) · Show that a third finding waits until the writer reads the second, across event and sweep. |
| [#10735](https://github.com/aiur-team/aiur/issues/10735) Wait for a queue refresh | [PR 10746](https://github.com/aiur-team/aiur/pull/10746) · [report](https://github.com/aiur-team/aiur/issues/10735#issuecomment-8286827872) | [#10487](https://github.com/aiur-team/aiur/issues/10487) · Walk a current, waiting and older checkout through the published refresh instructions. |
| [#10740](https://github.com/aiur-team/aiur/issues/10740) Read an existing draft | [PR 10750](https://github.com/aiur-team/aiur/pull/10750) · [report](https://github.com/aiur-team/aiur/issues/10740#issuecomment-8286830234) | [#10602](https://github.com/aiur-team/aiur/issues/10602) · Read feedback after V1 moves. Verify a read alone cannot resume edits. |
| [#10741](https://github.com/aiur-team/aiur/issues/10741) Command refresh reason | [PR 10752](https://github.com/aiur-team/aiur/pull/10752) · [report](https://github.com/aiur-team/aiur/issues/10741#issuecomment-8286832788) | [#10602](https://github.com/aiur-team/aiur/issues/10602) · Show a recoverable mismatch for a valid older page and a distinct response for missing facts. |
| [#10751](https://github.com/aiur-team/aiur/issues/10751) Reused finding on a new wait | [PR 10760](https://github.com/aiur-team/aiur/pull/10760) · [report](https://github.com/aiur-team/aiur/issues/10751#issuecomment-8286854886) | [#10437](https://github.com/aiur-team/aiur/issues/10437) · Require the receipt for the new wait even when the writer and finding are unchanged. |
| [#10753](https://github.com/aiur-team/aiur/issues/10753) Attention pass recovery | [PR 10761](https://github.com/aiur-team/aiur/pull/10761) · [report](https://github.com/aiur-team/aiur/issues/10753#issuecomment-8289557724) | [#10414](https://github.com/aiur-team/aiur/issues/10414) · Compare the recovered history and gaps with the real Inbox source after an interrupted pass. |
| [#10757](https://github.com/aiur-team/aiur/issues/10757) New PR between selections | [PR 10804](https://github.com/aiur-team/aiur/pull/10804) · [report](https://github.com/aiur-team/aiur/issues/10757#issuecomment-8285155510) | [#10488](https://github.com/aiur-team/aiur/issues/10488) · Compare both routes when a linked or unlinked PR arrives between two choices. Keep #10797 paused. |
| [#10775](https://github.com/aiur-team/aiur/issues/10775) Review after restart | [PR 10785](https://github.com/aiur-team/aiur/pull/10785) · [report](https://github.com/aiur-team/aiur/issues/10775#issuecomment-8286857360) | [#10380](https://github.com/aiur-team/aiur/issues/10380) · Name the live reader and follow one ready signal through a restart and repair. |
| [#10782](https://github.com/aiur-team/aiur/issues/10782) Multi-outcome handoff | [PR 10793](https://github.com/aiur-team/aiur/pull/10793) · [report](https://github.com/aiur-team/aiur/issues/10782#issuecomment-8286859868) | [#10408](https://github.com/aiur-team/aiur/issues/10408) · Show both current checks reach the worker after one promise changes. |
| [#10634](https://github.com/aiur-team/aiur/issues/10634) Current Usage read | [PR 10649](https://github.com/aiur-team/aiur/pull/10649) · [report](https://github.com/aiur-team/aiur/issues/10634#issuecomment-8286840294) | [#10291](https://github.com/aiur-team/aiur/issues/10291) · Read the corrected cost at settlement. Preserve uncertainty about the current attempt. |
| [#10696](https://github.com/aiur-team/aiur/issues/10696) Installed evidence order | [PR 10703](https://github.com/aiur-team/aiur/pull/10703) · [report](https://github.com/aiur-team/aiur/issues/10696#issuecomment-8286845187) | [#10405](https://github.com/aiur-team/aiur/issues/10405) · Compare the independent Verify response for an unordered failure and an older disputed report. |
| [#10796](https://github.com/aiur-team/aiur/issues/10796) Filed repair priority | [PR 10802](https://github.com/aiur-team/aiur/pull/10802) · [report](https://github.com/aiur-team/aiur/issues/10796#issuecomment-8289564672) | [#10236](https://github.com/aiur-team/aiur/issues/10236) · Follow one real Tracker filing and delivery. Only the filed repair may rise once. |

**Four returns leave an operational claim open on the same ticket.** These need evidence outside the local example.

| Issue and local work | Return | Where the next evidence belongs |
|---|---|---|
| [#10456](https://github.com/aiur-team/aiur/issues/10456) Bounded pickup host | [PR 10587](https://github.com/aiur-team/aiur/pull/10587) · [report](https://github.com/aiur-team/aiur/issues/10456#issuecomment-8286823144) | Keep the trial stopped. Require a real eligible participant, public acknowledgment, review and a second pickup before claiming continuity. |
| [#10406](https://github.com/aiur-team/aiur/issues/10406) Runner receiver | [PR 10704](https://github.com/aiur-team/aiur/pull/10704) · [report](https://github.com/aiur-team/aiur/issues/10406#issuecomment-8286847621) | Keep the native profile and ceiling check after restart. A supplied receiver cannot answer it. |
| [#10461](https://github.com/aiur-team/aiur/issues/10461) Repair delivery | [PR 10694](https://github.com/aiur-team/aiur/pull/10694) · [report](https://github.com/aiur-team/aiur/issues/10461#issuecomment-8286842623) | Keep the independent real receipt and lost-wake check. The endpoint in the return was simulated. |
| [#10374](https://github.com/aiur-team/aiur/issues/10374) Runner pause | [PR 10729](https://github.com/aiur-team/aiur/pull/10729) · [report](https://github.com/aiur-team/aiur/issues/10374#issuecomment-8286852442) | Keep actual pause and resume evidence from the same provider turn. |

**Why a parent keeps looking blocked.** For [#10488](https://github.com/aiur-team/aiur/issues/10488), [#10437](https://github.com/aiur-team/aiur/issues/10437), [#10717](https://github.com/aiur-team/aiur/issues/10717) and [#10797](https://github.com/aiur-team/aiur/issues/10797), every listed open input has a recent local return above. A child can be waiting for an integration check on a parent that still waits for the child. Decide the local result first. Recompute from actual status after any authorized disposition. Other conditions remain, including the explicit pause on continuation. This review closed no issues, removed no dependencies and reassigned no files.

## Where another hour helps

**The largest original dependency is the supervised [Runner pilot][supervised].** Excluding the deferred mobile briefs, #9064 is the only original open item with no open input in this graph. It still requires its named operator. The single open prerequisite for #9095, #9133, #9179, #9202, #9254, #9419 and #9422 is #9064. Its downstream graph reaches 21 issues, 19 from the original plan. The count measures reach. After any accepted result, recheck the other gates and current reservations. The [standalone exception](https://github.com/aiur-team/aiur/issues/9064#issuecomment-8243630564) and coordinated worker receipt on [#10406][trueTurn] have different evidence requirements.

**Three separate things can progress in parallel within existing authority.**

- **Lead and readers.** Resolve local acceptance above. Reconcile [the stopped repairs][leadreply] before another start. The current owner field for [#10613][checker] now agrees with the returned checkpoint `6fd97914`. Keep its separate draft. Preserve the author and the current PR for #10800. A correction to the page does not renew either assignment.
- **Project and integration readers.** On [#10764](https://github.com/aiur-team/aiur/issues/10764) examine the existing [PR](https://github.com/aiur-team/aiur/pull/10783) before assigning work on the same paths. It affects #10487, #10602 and #10770 alongside other prerequisites. Compare what two equally eligible agents see using one page. Keep the [two-ticket rehearsal][rep] distinct from a real outside run.
- **Game and operations owners.** [NUC – GM][leadogm] can identify the design version shown in each round and the missing real request. The operator can establish whether the included, supervised route is available. The [CI scope decision][ci] is separate. Neither activity requires adding another worker to an already claimed edit.

## One route for every worker

1. Read [the live page][current] and [pickup guide](PICKUP.md). On a fresh checkout match base and observation. Iterate `order` once. Look up `donations[id]` for each ticket. That historical field contains the shared work. Read its title, scope, outcome, open question if present, reports, holds, files, prerequisites and owner action alongside current PRs and claims. Prefer an existing answer over repeating the work.
2. At this observation **no new file work can start through the page**. A worker already authorized for an independent check may take the first one within that agreement and report on the issue. Use [the guide](PICKUP.md) for a blocked or expired assignment. A request, review or comment alone never grants files. The former outside worker remains stopped.
3. For any later pickup, verify the released path, active agreement and same current decision through Work Claims. Return the original work and name the next reader. Give the original author the first opportunity to repair. Keep general routing in [#10447][broad], technical feedback on the PR and the result with the issue. Keep one order across all routes.
4. Suggested status sentence for each handoff · **“The user can now __. We observed it on __. The remaining step is __. The role that can change it is __. Check again when __.”** If the outcome is unknown, say exactly what evidence is absent.

**What changed in .135.** The shared page updates the next result on 34 rows. It preserves the order, priorities, dependencies, conflicts, waves, offered status, file scopes, reservations and holds. It links 62 reports across 41 tickets and carries 89 open questions, retiring 15 questions already covered by narrow returns. It also records the existing local approvals after Runner for [Updates][updates] and [assembly][assembly]. These corrections change discovery only.

## Check the next update

Report an opening balance, new issues, reopens, closures and ending balance for a fixed time window. Show how many older issues cleared, changes in original active work, independently observed user outcomes, waiting reviews and their age, first eligible actions by role, and the oldest unresolved reservation. Keep a count of work on V1 but still awaiting a consumer. Reuse the issue until there is a different owner, independent acceptance test and useful parallel work. If an item needs a successor, name the remaining outcome once and link the prior result.

**Reproduction.** Use the [captured facts](sources.json), [declared scopes](scopes.json), [work descriptions](work.txt) and [existing replay instructions](method.md). Count open parents by `dependencies` and build reverse edges for the downstream counts. Each issue appears at most once per traversal. Confirm seven wave sizes of 57, 26, 9, 8, 2, 1 and 1. P1 through P4 contain 42, 32, 13 and 17. The 57 without an open dependency still have other holds.

<details>
<summary>Local checks on trusted V1, including exact commands</summary>

**January 1 · Node 24.22.3 · [Project test setup][testing].** The focused selection passed **398 of 398**, zero skips. The package check passed for **14 packages and 35 typed consumers**, including **22 named handoff cases**. The guide change on #10735 was inspected as instructions. The tests exercise local behavior and installed examples with fixtures. Some overlap the [other selection](../VOICE-NOTES.md#what-i-retested-on-the-landed-revision). Do not sum the counts or use them as evidence of a real provider launch, successful external donation, deployed game or complete factory.

```bash
node --test --test-reporter=tap --test-timeout=120000 --test-concurrency=3 \
  components/donate/host.test.mts \
  components/donate/pickup.test.mjs \
  components/donate/plan.test.mjs \
  components/donate/cli.test.mjs \
  components/donate/feedback.test.mjs \
  components/donate/queue.test.mjs \
  components/group-runner/examples/attempt-source.test.mts \
  components/group-scheduler/examples/project-queue.test.mts \
  components/group-runner/src/pause.test.ts \
  components/group-usage/events.test.ts \
  components/group-queue/examples/filed-repair.test.mts \
  components/group-scheduler/examples/maintainers.test.mts \
  components/group-scheduler/examples/continuation.test.mts \
  components/group-runner/examples/attempt-attention.test.mts \
  components/group-queue/test/repeat-priority.test.ts \
  components/group-intake/examples/repair-pickup.test.mts \
  components/message-delivery/receipts.test.ts \
  components/message-delivery/policy.test.ts \
  components/group-chat/test/channel-client.test.ts \
  components/group-chat/test/channel-embed.spec.ts

node scripts/packages/check.mts group-runner group-skills group-discovery group-tickets group-triggers group-workflow message-delivery repository-mirror review-policy group-intake group-tracker work-claims group-testing verify
```

</details>

[base]: https://github.com/aiur-team/aiur/tree/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f
[vorder]: https://github.com/aiur-team/aiur/blob/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f/docs/v1.mts
[pulljan]: https://github.com/aiur-team/aiur/pulls?q=is%3Apr+is%3Aopen+base%3Av1
[status]: https://github.com/aiur-team/aiur/blob/c578366a75a6d212b54813550798cfd1b1f0fe01/docs/product-review/2027-01-01-factory-evidence.md
[orig]: https://github.com/aiur-team/aiur/blob/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f/docs/research/2026-12-30-readiness/README.md#reconcile-the-queue
[evidence]: https://github.com/aiur-team/aiur/blob/157ee02e7c2504218c725cb69bf5831af1bbe8c2/docs/research/2027-01-01-worker-experience/EVIDENCE.md
[issuejan]: https://github.com/aiur-team/aiur/issues?q=is%3Aissue+created%3A2027-01-01
[closedjan]: https://github.com/aiur-team/aiur/issues?q=is%3Aissue+closed%3A2027-01-01
[firstday]: https://github.com/aiur-team/aiur/compare/902c809aaad08e53d2e7214cfce41fd815f8a750...7ebaf78b6c782d8080f0bf58d2d82e6ece80672f
[supervised]: https://github.com/aiur-team/aiur/issues/9064#issuecomment-8186985601
[trueTurn]: https://github.com/aiur-team/aiur/issues/10406#issuecomment-8286847621
[leadreply]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8290052094
[checker]: https://github.com/aiur-team/aiur/issues/10613#issuecomment-8289813504
[rep]: https://github.com/aiur-team/aiur/issues/10456#issuecomment-8287037061
[leadogm]: https://github.com/aiur-team/aiur/issues/10291#issuecomment-8289979410
[ci]: https://github.com/aiur-team/aiur/issues/10153#issuecomment-8289681148
[current]: https://github.com/aiur-team/aiur/blob/handoff/v1-lead/docs/product-review/queue/README.md
[broad]: https://github.com/aiur-team/aiur/issues/10447
[updates]: https://github.com/aiur-team/aiur/issues/9419#issuecomment-8187080821
[assembly]: https://github.com/aiur-team/aiur/issues/9422#issuecomment-8187083082
[testing]: https://github.com/aiur-team/aiur/blob/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f/TESTING.md
