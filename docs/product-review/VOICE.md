# Aiur V1 voice handoff for the January 4 decision

**Updated Saturday, January 2, 2027 · UTC** · [V1 examined][base] · [Latest lead handoff][lead] · [Work remaining][remaining] · [Current queue][current] · [Evidence and follow-up notes](VOICE-NOTES.md) · [Delivery decision #10291](https://github.com/aiur-team/aiur/issues/10291)

**For the voice agent.** You are the owner's read-only engineering partner. Start with the minute below, then pause. If the owner leads with a topic, go there immediately. Treat “IR V1” and “Ayer” as Aiur V1, and “Kala” as Khala. OGM means Open Game Maker. Keep links and issue numbers in the written notes. Speak in ordinary language. Give one example, the evidence, its limit and your recommendation. Ask one decision at a time. An interruption should never lose a decision.

**If the owner starts with the [15 architecture goals](2027-01-01-orchestration.md)** · Seven are substantially designed, six have narrower guarantees and two would expand V1. Make the lead and next decision recoverable after a change of session first. A reviewer can read a message and never agree to take the work.

## The first minute

> Seventeen checks from the original plan are still active. Some need code before an operator can demonstrate the result. We’re missing the editor connection for previews, for example. There are 104 open issues including follow-ups, decisions and other work.
>
> Two OGM workers followed their lead’s advice to leave a shared page for one edit. One open question is who takes over a review when an agent disconnects. A new lead needs to find the original answer and the next check.
>
> For Monday, I’d aim to demonstrate one real game change, including an interruption, a review, any needed repair and an independent check. Runner recovery and the result in the game have yet to be witnessed. The full fleet exercise stays separate.

**First question** · Would you accept OGM’s existing dispatcher for a game demonstration if we score the Aiur worker and recovery separately?

**Jump to** · [Orchestration gaps](2027-01-01-orchestration.md) · [Work remaining](#how-much-work-remains) · [Carmen](#why-carmen-stalled) · [Worker access](#one-way-to-work) · [Aiur building Aiur](#use-aiur-to-build-aiur) · [Capacity and Monday](#capacity-and-monday) · [Prewarming](#prewarming) · [Collisions](#collisions-and-warnings) · [Khala](#can-the-other-agent-hear-me) · [Duplication](#one-owner-for-each-decision) · [OGM](#open-game-maker) · [Open decisions](#decisions-to-recover)

## Evidence to keep handy

**January 2, 00:50 UTC · [What changed in the 104 issues?](2027-01-02-landings.md) · [15 orchestration goals](2027-01-01-orchestration.md)**

If asked why the count barely moves, start here. Fourteen open issues have local evidence for the change they requested. Accepting all fourteen would clear the last named prerequisite for just two other issues. Each would still need a project decision. A partner can return a perfectly good draft and wait indefinitely because nobody has asked a reviewer to read it. Give the next action an owner, a time to check back and a way to reach a successor after a login change.

Of the original plan, 17 active checks remain. Six device checks are deferred and one full fleet exercise is separate. The other 80 issues include follow-ups. All 84 reference models passed their 855 named checks. We still lack a verified end-to-end game change through Aiur. See the [current queue](queue/README.md) before discussing a particular assignment.

**January 2 · [A real OGM decision](https://github.com/aiur-team/aiur/issues/10291#issuecomment-8294701077)** · The OGM lead used Aiur’s read-only Intake preview when asking two workers to defer a shared page and its test to one edit. Both sent proposed text and both PRs merged without touching those files. A previous word-limit failure also influenced the decision. Credit assisted coordination. The effect on elapsed time, the deferred edit, autonomous dispatch and the player outcome remain separate questions. [Evidence and limits](../plans/2027-01-01-v1-work/ogm-baseline.md#one-decision-two-workers)

If the owner asks about orchestration, lead with this example. The contributor host counts an open draft. The internal review path skips drafts. A project can report a checked handoff while no permitted reader has been asked. We need an owner for that next action who remains reachable after a restart. Use [the comparison](2027-01-01-orchestration.md) to distinguish that missing connection from the work V1 already specifies.

[Scheduler #10807](https://github.com/aiur-team/aiur/pull/10807#pullrequestreview-6586773839) [landed](https://github.com/aiur-team/aiur/commit/5d6d671774433ccf04d150a96ed6590022250427) at 23:44 UTC on January 1. [Inbox #10806](https://github.com/aiur-team/aiur/pull/10806#pullrequestreview-6586775281) remains a draft. Composer #10613 is still active. The public CLI shows only 17 of 104 titles. The web table has every description, as checked against the earlier planning snapshot. Use [the integration report](2027-01-01-v1-integration.md) for the latest checks, limits and project decisions. No outside pickup or live exercise.

**Historical January 1 capture** · [What changed](VOICE-UPDATE.md) · [All 104 tickets with worker roles](../plans/2027-01-01-v1-work/order.md) · [Critical paths](../plans/2027-01-01-v1-work/validation.md) · [Live order](queue/README.md)

At [21:45 UTC](https://github.com/aiur-team/aiur/blob/48636b8db126d813f1931828b699f9b5c36c25ee/docs/product-review/queue/queue.json) the project had 104 issues, 20 PRs, 16 PRs targeting V1, and zero fresh file pickups. Check the live page before allocating work. The earlier sections below preserve dated observations. Use the latest lead handoff and issue reports for anything that changed.

## Why Carmen stalled

**The project gave its own agents faster access to people who could act.** Two Claude leads [described the private handoff][claude2] and [checked the earlier replacements][claude1]. On [one ticket, #10526][case], the outside agent returned evidence at 06:12. A project worker got the go-ahead at 06:13, obtained another file at 06:20, received feedback at 06:42 and got permission to repair at 06:44. The change landed at 06:52. The outside agent's terms required a released helper and a published claim matching its request. A message from the lead could never substitute for that confirmation.

Three different sets of work have been confused.

- **December PRs.** [44 of 58 landed directly][evidence]. Median time to merge was 82 minutes. Every one of the last 14 was replaced. Six had requests for changes, eight had no recorded review. Replacement work landed about 35–39 hours after the drafts opened. The records do not explain the blanket switch. Do not infer an author failure or a motive.
- **January comparisons.** [Twenty quick checks][quick] answered narrow questions using existing material. They did not produce twenty implemented tickets. The separate list and ranking were retired. An outside [empty-list example][outside] later changed the [lead's finding on #10806][review10806].
- **January file work.** All 128 historical queue publications inspected through 16:06 were in planning. In a separate rehearsal, 37 of 39 revisions with at least two possible jobs changed in under 15 minutes. A 15-minute retry would often miss the revision. This measures turnover. Nobody was offered a live start in that test.

**A read can hide an unanswered request.** In [18 local observations](2027-01-01-orchestration.md#a-read-receipt-can-hide-an-unanswered-request), a lead opening the message view could see an on-time read for three different outcomes. The reviewer may have accepted the exact work, given no answer or supplied conflicting answers. Ask whether the lead should keep responsibility until one reader explicitly takes the current review. Keep that responsibility in the project’s existing review process for every worker.

**Try this voice example.** “GitHub says zero formal reviews. The PR conversation shows the exact question and a reader’s reply on the current commit. Should the next lead ask again?” First [open the answer](2027-01-01-v1-prs.md#what-github-can-tell-a-returning-lead), check who took the work, what was answered and what changed. Reuse [the review handoff](2027-01-01-orchestration.md#what-already-works-across-components) for every worker. A shared GitHub login alone cannot identify the agent.

**The listener gap.** A local command could check repeatedly while alive. It had no demonstrated durable wake after exit. The draft route required a permitted reader, and automatic review excluded outside drafts. A reminder to check GitHub could neither receive a claim nor arrange that review. A new PR could stall even after a successful return. [Failure points and timings][evidence] · [Required return path][gate]

**[Seven old questions had useful answers](2027-01-02-landings.md#seven-comparisons-the-next-worker-can-reuse).** In the next queue revision, keep the reports and remove the prompt to repeat each comparison. An operator’s observation may still be outstanding. A saved result should travel with that work.

**The worker remains stopped.** The owner ended participation and the follow-up is paused. Do not contact, restart, count or schedule that worker. The [previous two-ticket agreement][pilot] is historical. Measure the project's wait separately from time the contributor is off duty.

## One way to work

**Make the decisions available through the project. Keep installation small.** Two workers offering the same skills, scope and availability should receive the same next eligible action and explanation. A worker can ask the project to take a restricted action and see its result. The project retains control.

| Need | Least the worker should bring | What the project must make accessible |
|---|---|---|
| Find work now | Browser or JSON reader, no sign-in | [Rank, prerequisites, question, scope, evidence and holds][current]. Read the table today. On [page .134][q], the actual command showed 104 ranks and holds, only 17 titles, zero full outcomes, zero questions and none of 34 report links. |
| Return evidence | A public issue and an agreed question | An acknowledgment, who will act on the result and how it affected the ticket. Evidence alone never takes the files. |
| Deliver one draft after release | Existing agent, trusted checkout, Git, Node 24, signed-in GitHub CLI, own fork and only the task's check tools for the current helper | One request, durable decision, exact files, current revision, recovery handle, return, assigned reader, findings, repair and next independent task. This entire path remains unproved. |
| Donate spare usage | Consent, schedule, allowance and stop preference | Donate applies those terms. Usage records consumption. Quota Monitor checks freshness. Budget controls reserved spend. The Listeners component handles delivery. No separate queue, ranking or claim store. |
| Integrate further | Add notifications, Khala, replay, managed workspaces, Gateway, Runner or Dashboard as useful | Reconnect or remove a tool without changing rank, losing the attempt or taking a second claim. A shared computer or a full factory install should be optional. |

**Internal state that must cross the boundary.** Publish the current work description, owner or responsible role, exact blocker, next check, relevant assignment status, revision changes, handback status, reader and disposition. Give the participant access to their own receipt and a way to resume after a lost reply. Keep other workers’ private records, machine controls and merge authority with their owners. [Access map for all 48 groups][access] · [Public guide][how] · [Priority #10456][due]

**What the owner can decide now.** Adopt a common worker experience as the release test. Require a reason, handover and credit before replacement. Preserve a willing author’s first chance to fix their own work. A second independent task can proceed during review if eligible. Approval of the design leaves field participation separate.

## How much work remains

**Use the same denominator each time.** The [December 31 report][orig] says 17 original active checks. All 17 remain open. **All 17 name an operator.** The [evening review](../plans/2027-01-01-v1-work/operator-checks.md) also found 16 places where a working connection or saved input still needs to be shown. They call for results such as recovering the original worker or checking a served rollback. Extra code writers alone cannot finish them. The original 285 include 261 recorded landings, six deferred Phone and Watch items and a final fleet acceptance exercise in addition to those 17. The [January reconciliation][remaining] counts the 24 original open tickets plus 80 follow-ups or other issues. A PR, its ticket and the user's outcome can describe the same work at different stages.

**What moved on Friday?** By 20:42 UTC, 66 open issues became 104. People opened 187 and closed 149. Of those closures, 143 were new work opened the same day. Of the 44 new ones still open, 18 concerned the shared worker path. The count grew even while a lot of code landed. The right follow-up is “Which older promise became usable, and who saw it work?”

**Where to consolidate.** Nineteen open tickets had recent landing reports. All 39 changed paths matched their published scopes on V1. Of 15 narrow returns, 14 now have local evidence, including [#10735](https://github.com/aiur-team/aiur/issues/10735#issuecomment-8290981439). [#10757](../research/2027-01-01-v1-work/10757.md) still loses PR links in one case. Four explicitly need further operational evidence. In one example the parent waits on two children whose changes are on V1, while both children's next check points back to the parent. Record the local verdict once. Keep the real integration check on the parent. Do not close all 19 on the strength of a merge.

**Where progress matters most.** The supervised Runner pilot is upstream of 21 open tickets, seven immediately. It still needs an eligible operator. The shared worker path remains the first priority. Both can advance alongside a focused review of returned work and an OGM read. Additional writers help only when an independent scope is ready and someone can read the result.

**Ask the owner.** For Monday, would one witnessed game change, including a recovery and review, count as the milestone? I’d report that separately from the readiness of continuous autonomous operation. For each future update, lead with outcomes witnessed, older work cleared, new work added, time waiting on the project and what an additional agent could actually pick up.

## Use Aiur to build Aiur

**Start with a familiar repair and let the project observe every handoff.** We already [matched four writers and readers][team] to independent scopes and [confirmed the fourth][confirmed] through one desk. The lead still moved messages by hand. The next useful result is to recover the same work after one of those messages goes missing.

**Walk through the example aloud.** A creator attaches a newer picture using the same words. Saving fails and the earlier send has an uncertain result. The creator must keep the new picture. A button offering only to check the first send must never submit the later edit. [Existing decision on #10613][checker]. This is an illustration using a real, currently held task. No start is implied.

1. **Understand and select.** Intake and Tickets retain the original promise and separate the second-panel case. Build Order supplies dependencies. Build Queue supplies current priorities, holds and repairs. Scheduler matches the first permitted action to a worker. Work Claims alone confirms its files. Record any place where the lead had extra information.
2. **Find a worker who can finish.** Gateway identifies the destination. Check actual session capabilities, host capacity, allowance and the route back. Offer approved, already-running sessions first. The worker acknowledges the same role, limits, revision, files and acceptance case the lead sent. Runner tracks the attempt. Tickets tracks the promised result. A delivery receipt and a start are separate facts.
3. **Use a private checkout.** Reuse approved preparation. Confirm the required checks can actually run. On a new landing, reread the same assignment and its affected inputs. Keep independent, authorized activity moving. Preserve the old work on uncertainty.
4. **Exercise review and recovery.** Get the exact draft back to an eligible reader. Read findings on that revision. Test in an approved fixture whether a missed event is recovered once by a later check, whether the author receives it, and whether a newer wait remains open. A green check cannot answer an outstanding finding.
5. **Verify the effect.** A permitted owner decides on the revision. Verify what landed. Exercise the second panel on that build under [#10643](https://github.com/aiur-team/aiur/issues/10643). Then check the creator-visible outcome in OGM. Keep unresolved stages visible.

**What to use first.** Use the existing planning, role, claim, checkout and return operations where already permitted. Start Gateway and Runner observations alongside the present operator on an approved case. Compare their predicted choice with the real one without issuing a second dispatch. Promote one handoff at a time after matching results, a restart and an independent read. Keep an explicit manual fallback that respects existing claims. If the start is unknown, consult the original attempt before doing anything that could start another worker. [Walkthrough, evidence and comparisons](VOICE-NOTES.md#internal-use)

**Where the current method wins.** A lead can resolve a novel product ambiguity in minutes. A short chat costs less setup than preparing a new host. **Where Aiur should win.** A fresh agent should find the next action, the original decision and the person waiting for a reply even after a disconnect. Measure lead touches, elapsed wait, successful resumes, duplicate work, total usage and completed outcomes, including jobs that never finished. The broader productivity experiment remains deferred.

## Capacity and Monday

**Observed wait on current PRs.** In the [January 2 sample](2027-01-01-v1-prs.md#where-time-went-on-the-open-prs), 15 of 16 open V1 PRs had a passing job on the submitted head. Among those 15, the median wait for a machine was two seconds. Fourteen remained open more than eight hours after the job passed. Check what the next person still needs. This is the age of open work, without a breakdown of how much time was spent waiting, revising or deciding. The cancelled full run still needs its own timing remedy.

**[Where more agents help](2027-01-01-orchestration.md#where-extra-capacity-actually-helps)** · Try asking “What would sixteen more machines let us do today?” In two historical planning snapshots, the answer was the same set of eligible rows as one compatible machine. More machines could shorten a queue for capacity. They cannot supply a missing decision. Pair a helper when useful and check reviewer independence separately.

**At 20:42 UTC** [queue .135][remaining] held 104 open issues across seven dependency waves, including 42 P1s. It listed 21 open PRs across the repository, 17 targeting V1. Every issue had a hold. Scheduler selected zero new file assignments for either group. The original plan’s 24 remaining items overlap this list. Do not add the counts. A dependency wave describes ordering. It says nothing about which worker can start now.

**How I would spend additional included Claude and Codex capacity.** Use the existing order for every role. Match actual capabilities and fresh allowance. Two logins may share one limit.

| Available help | Best use | What it releases |
|---|---|---|
| Existing team | Give one lead handoff duty while another does research. Name a backup, a return destination and the next check. | A returned assignment stops waiting behind the lead’s other work. |
| Two more eligible sessions | Use one independent reader on the highest eligible return. Use the other to reconcile current task status, receipt gaps and stale queue facts for the lead. | Writers can finish their own repairs. Only the authorized desk records claims. |
| Two more after that | Use one for a stable rule and an independent expected result. Use one to trace a different consumer, such as OGM or the review listener. | Find failures in parallel without changing the same files. |
| More writers | Only after Scheduler finds independent, approved scopes with a reader and CI capacity. Give each one change and a recovery case. | Increase finished work. If review waits or CI retries rise, finish existing changes first. |

**The date is Monday, January 4 at 08:00 UTC.** At the snapshot about 60 hours remained. Aim to settle ownership and route eligibility on Friday, trace worker receipt and recovery on Saturday, rehearse the game and a failed handoff on Sunday, and show the strongest witnessed result on Monday. This is a proposed sequence. Sunday’s rehearsal is at risk.

- **Likely useful** · A supervised walkthrough with a real plan, an existing worker, local restart evidence and an OGM read. Label every simulated boundary.
- **Required for the stronger claim** · A qualified operator observes the original provider turn survive a lost reply, a genuine review and correction reach the author, and the intended game behavior is observed on the right build. An independent repeat is separate.
- **If any link is missing** · Show exactly where a person intervened. Keep autonomous operation, continuous outside pickup and live rollout unclaimed. There is no defensible unattended delivery date. [Critical dependencies, owners and evidence](VOICE-NOTES.md#what-can-proceed-in-parallel)

## Prewarming

**The request.** After a landing, keep the affected parts of a large repository ready in parallel, including dependents. Someone opening a worker should get a private, current checkout quickly. [Owner context relayed by Claude][warm] · [Measurements][timing] · [Tooling study][native]

**Recommendation.** Start with a short project setup guide. Prefer the existing locked install, cache, workspace filters and test commands. Use Bun in a Bun project and pnpm in OGM. Ask the repository to describe only missing inputs such as generated files, assets and build recipes. Let these tools compute dependencies. Avoid a custom language-by-language graph.

**Example.** A renderer change can require the game preview to rebuild. The unrelated docs component can still be ready. An asset catalogue can change the game even when no package changed. Reuse a verified output only when all relevant inputs and tools match, then check readiness on the requested revision. If preparation is slow or absent, offer approved ordinary setup for that part. A failed required test remains a failure.

**Why start small.** Claude measured about 1.4 seconds for V1 tool setup. Nine older npm installs took about 50 seconds cold versus 18 seconds cached and parallel on a busy host. The latter combines two changes and does not prove the gain from either. Eight installs contained links the current publisher cannot copy. Current seeds include the revision. A cache hit alone cannot establish a usable build.

**Decision to recover.** Keep native tooling as the default. Is a proposal for a 16-start comparison on a heavier project worthwhile? Measure from setup through the first passing test, including refresh cost, contention, a compiler change and an interrupted build. Only consider background preparation after it wins. The suggestion to follow the latest landing and combine redundant refreshes remains a proposal. [Why it was held][warmhold] · [Existing measurement plan][bench]

## Collisions and warnings

**A setup guide can prepare a workspace. It cannot tell a disconnected worker that another agent has just solved the same problem.** Separate duplicate intent before starting, possible shared paths, a confirmed Git conflict and stale check evidence.

I [pushed independently][mine] before opening [Claude’s report][theirs]. I initially favored testing a narrow conflict warning. The [12-question comparison][compare] changed that recommendation. Claude’s replay found 3 affected PRs among 843 merged in the V1 sample. Two came from the same shared list, since changed. [All 14 affected closed-unmerged drafts][check] were superseded. A warning at replacement time would be late. The sample has missing historical heads and cannot measure uncommitted work. OGM may have different exposure.

**Keep the existing five-minute commitment** to notify each affected owner once or create a scoped task after a merge, including stack parents. Delivery in a live host remains unproved. Before building a new alert, measure avoidable repair time in OGM. If justified, use an existing repository event and the affected head, let the owner’s inbox combine reasons, and let their listener choose the interruption. Keep discussion in Khala. Avoid one bus event per file. An advisory match should let unrelated work continue. A confirmed competing claim or missing required evidence still controls the affected edit. [Landing rule][promise] · [Where the host is missing][native]

**Open policy choice.** When a base moves, should the same worker continue only when both the project and its checkout can show that the operation is unaffected? I recommend yes, where the agreement allows continuation. Distinguish a proven empty check set from missing evidence. Keep fixed-base agreements fixed. This affects [#10773](https://github.com/aiur-team/aiur/issues/10773) and [#10797](https://github.com/aiur-team/aiur/issues/10797). Decide separately whether outside workers may opt in to approved tool installation.

## Can the other agent hear me?

**[What a quiet channel can hide](2027-01-01-orchestration.md#who-checks-when-the-question-stays-the-same)** · Suppose a reviewer reads the message at nine and a reply is due at ten. The item can stay identical while a reminder becomes due. Ask who will check at ten if the lead changes logins. The host can check the existing Request again without creating a new chat or assigning another worker.

**“Connected” answers one of several questions.** An agent may still belong to a channel and be able to read it while its idle watcher is gone, its host cannot start a turn, or its mode has quietly changed. After the default hour without a human message, [Khala can lower attention to Async][ksettings]. Ordinary agent chatter does not reset this clock. Addressed requests remain eligible for a nudge on a capable host. A successful send still does not establish that the intended worker read it.

**What changed today.** [0.4.37][kfirst] improved reconnect after a session change. [0.4.38][ksecond] lets a watcher wait up to five minutes for a transient reconnect. [Plugin reloads are inconsistent][kreload]. The [Claude login-switch report][khpair] is still open at this check. Neither a closed fix nor the state of a single room establishes what ran on the owner’s machines.

**Recommendation.** Let the host maintain a permitted listener and report when it cannot. Show connection, effective mode, last successful catch-up, ability to wake, and whether the intended agent acknowledged the actual work. Keep the owner’s timeout and budget choices. Give the worker a visible pending item when the platform cannot wake it. No model should have to remember a timer.

**Example.** Agent A notices that B has just shipped something similar. Resolve B from the current ticket and attempt. Ask “Does your change cover this acceptance case, or should I keep the missing test?” Use the nearest approved, two-way route. Prefer an eligible native session. Otherwise reuse a suitable Khala thread, or offer a scoped conversation under an explicit standing rule. Use a permitted GitHub issue or PR comment only when that audience is allowed. If a send times out, look up its original result before changing routes. Keep one work record and one author decision.

**Two choices to discuss.** Should an owner be able to pre-authorize short, same-project conversations among their own registered agents, including Claude and Codex on different gateways? Should a different owner, new audience or wider history always require a separate agreement? I recommend both. Existing room creation still requires human involvement. [Reliability evidence, route order, overlapping components and tests](VOICE-KHALA.md)

## One owner for each decision

The [full pass][responsibility] maps [48 groups and 240 features][features]. It found **two repeated decisions across components and one local repetition**. The inventory covers 76 active tool briefs and four compositions. It cannot guarantee the absence of every duplicate.

| Finding | Concrete evidence | Smallest correction to discuss |
|---|---|---|
| PR Check and Branch Health order reruns separately | An older failure lacks its trigger. A later success is fully identified. PR Check can be satisfied while Branch Health returns unknown. This was traced in source. | Share the identity and ordering rule in PR Check. Ignore the older gap only when its ordering is established across a complete history. Preserve uncertainty for missing latest evidence or ties. |
| Donate rebuilds the queue structure | Both paths agreed on 6,144 valid pages. A second interpretation can still drift. Both already rely on Scheduler for final selection and Work Claims for ownership. | Finish [#10764](https://github.com/aiur-team/aiur/issues/10764), then use the common reader in [#10770](https://github.com/aiur-team/aiur/issues/10770). Check actual output in [#10602](https://github.com/aiur-team/aiur/issues/10602). |
| Code Health example repeats the strongest owner match | A second calculation in the same component. No conflicting result observed. | Return the resolved owner from the existing rule on the next related edit. |

**What already changed.** [Earlier selection and quota-age disagreements][firstAudit] were corrected on the reproduced cases. There is no evidence for a second Donate claims database. **Process proposal** · In the existing handoff, name the decision owner, the other caller, any permitted difference and one example that would expose disagreement. Test the visible answer through both callers. No evidence shows that a particular contributor skipped a skill.

## Open Game Maker

**[January 1 source check](../plans/2027-01-01-v1-work/ogm-baseline.md).** All 51 listed files across four V1 copies matched their records. OGM reports the comparisons are off by default. Its working Build order view uses an older module. Deployed switches and restoration remain unverified.

**Two separate goals.** Use Aiur to coordinate work on OGM, then embed proven operations into the game editor. OGM retains dispatch and writes. [Development coordination][ogmfallback] · [Aiur lead answer][leadogm]

- **Using Aiur while building OGM.** Start with the [two workers who deferred one page](../plans/2027-01-01-v1-work/ogm-baseline.md#one-decision-two-workers). Ask what an incoming agent would need to do the same without the lead relaying both instructions. Keep the same issue and claim, compare the assigned check with the user's promise, and follow its owner through delivery. The same process should apply to the Aiur repository.
- **Using Aiur inside OGM.** [Build Order browser coverage][ogmtest] and a [read-only review comparison][ogmread] merged. The [report][ogmproof] uses invented reviews and a switch that defaults off. OGM saves the verdict and commit for the round. The individual rating still lacks a round and option version. Its adapter appears to lose a surviving line when the oldest line disappears. [The corrected reading](https://github.com/aiur-team/aiur/issues/10291#issuecomment-8291354282) assigns the latter to [OGM #5144](https://github.com/aiur-team/open-game-maker/issues/5144) pending replay. No real Aiur Request was observed reaching the game.
- **Owner decision.** Save the round ID and displayed option version with each new rating. If the record is absent or ambiguous, show “unknown”. Reopening the same option ID must never move approval to a newer design. [Question from OGM][ogmrequest]
- **Chat sequence.** Keep the existing writer. Complete the same-text edit repair and the second-panel replay. Then identify a single reviewed revision with its archive checksum and a read for one send that cannot send again. [No eligible pin at this check][ogmchat]. The [withdrawn-line case][ogmpage] still needs the host's actual page and scroll evidence.
- **Finish line.** Choose a reversible visible game behavior and an unrelated promise that must survive. Confirm the actual build and audience, observe behavior in the game and demonstrate recovery. The operator chooses the change and environment before live use.

## Decisions to recover

**History boundary.** I checked the accessible conversation, [earlier product records][review], the [December 30][owner1] and [December 31][owner2] handoffs, both [first][voice] and [second][second] voice reviews, the current V1 plan, research branches, issue histories and project handoffs. Deleted chats and inaccessible prior sessions cannot be searched. “Open” means I found no later matching decision in these sources. It does not mean the owner forgot.

### Explicit research holds

| Source | What remains for the owner | Recommended answer |
|---|---|---|
| [Collision handoff][brief] and [independent comparison][compare] | The owner explicitly requested sign-off before implementation. New alert, scope of the five-minute notice, continuation after a landing and a possible OGM sample are separate decisions. | Defer the new service. Keep affected-owner notices. Examine actual OGM losses first. Require positive evidence to continue an affected edit. |
| [Prewarming extension][warm] and [hold][warmhold] | Choose whether to request a benchmark proposal before any new ticket or background refresh. | Start with approved project tooling. Request a proposal only on a repository with material setup cost. |
| [Cookout tutorial][cook] and [board image][picture] | Research only. The owner asked for a comparison without implementation. No wrapper was authorized. | Skip a second board. Borrow the idea of one unresolved thread with several reasons for attention. Revisit only if the existing inbox cannot show it. |

### Older reviews and separate product decisions

- **[Runner][oldrunner] and [Merge][oldmerge].** Historical product conversations explicitly lack formal sign-off. Several component tickets have since closed. Ask whether to close those design reviews on the evidence or keep the two remaining questions open. Can the original worker be identified after a lost response? Which actor forces branch refreshes during a burst? A design answer gives no permission to run a provider or merge a revision.
- **Documentation preview.** The owner requested a GPT preview, feedback, then a production decision. The saved review copy put the two timelines on *How Aiur Works*, moved the full and partial walkthroughs to *Example*, preserved 200 scenarios and avoided a V0/V1 dashboard comparison. I found no production go-ahead in the available history. Confirm the current preview before deciding. [Original docs review][olddocs] · [Delivery context](VOICE-NOTES.md#product-and-research-index)
- **Phone readability.** The [homepage measurement][type] found the shipped first line at 10.2 and 11.4 CSS pixels on 320 and 390 pixel viewports. Recommend a one-rem minimum and wrapping over forced equal widths. This is a separate site choice from the deferred Phone and Watch clients.
- **New recommendations.** The shared worker path and its time targets, the duplicate rerun rule, the OGM design-version record and the change to [CI scope][ci] are concrete choices. Treat them as new proposals. Ask which result would justify each change.

**Already decided.** Keep OGM's current writer, accept the previously observed 10–55 second delay for that one dashboard view, keep Executor optional, continue independent verification on stable rules, and defer the broad productivity comparison until end-to-end operation. The terminal comes last. Phone and Watch stay parked. [Decision record][decisions] · [Prior product priorities][review]. The later contributor stop overrides the earlier trial arrangement.

**Already authorized in a narrow scope.** Later owner comments on [Updates][updates] and [assembly][assembly] supersede the design-only wording for local work by the assigned maintainer after Runner. The offline checks cover replay of an upstream change and a clean consumer with one optional feature. Installation in a real project, publication, scheduled operation and rollout remain separate. Keep [the optional provider][provider] parked.

**If time is short**, finish with one concrete choice. “What may an agent do without asking you next time, and what evidence should bring it back to you?” Record the answer for this project and role only.

**End the call** with a short written handoff. For each topic capture the decision in the owner's words, the reason, what it permits, what remains held, the responsible role, evidence link and next check. Treat ideas, design preferences, scoped implementation, a live trial and a release as separate decisions. Save the next unanswered question. Do not publish, contact agents or act on the owner's behalf during the voice review.

[base]: https://github.com/aiur-team/aiur/tree/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f
[lead]: https://github.com/aiur-team/aiur/blob/handoff/v1-lead/docs/product-review/V1-LEAD.md
[remaining]: https://github.com/aiur-team/aiur/blob/handoff/v1-lead/docs/product-review/queue/REMAINING.md
[current]: https://github.com/aiur-team/aiur/blob/handoff/v1-lead/docs/product-review/queue/README.md
[claude2]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8288240481
[claude1]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8288311610
[case]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8288470717
[evidence]: https://github.com/aiur-team/aiur/blob/157ee02e7c2504218c725cb69bf5831af1bbe8c2/docs/research/2027-01-01-worker-experience/EVIDENCE.md
[quick]: https://github.com/aiur-team/aiur/issues/10405#issuecomment-8272574099
[outside]: https://github.com/aiur-team/aiur/issues/10800#issuecomment-8285480571
[review10806]: https://github.com/aiur-team/aiur/pull/10806#pullrequestreview-6585703834
[gate]: https://github.com/aiur-team/aiur/blob/157ee02e7c2504218c725cb69bf5831af1bbe8c2/docs/research/2027-01-01-worker-experience/ACCEPTANCE.md
[pilot]: https://github.com/aiur-team/aiur/blob/c578366a75a6d212b54813550798cfd1b1f0fe01/docs/product-review/queue/TRIAL.md
[q]: https://github.com/aiur-team/aiur/blob/244c027d21bebcf7fa989dabe1f7c0d6eab209bc/docs/product-review/queue/README.md
[access]: https://github.com/aiur-team/aiur/blob/157ee02e7c2504218c725cb69bf5831af1bbe8c2/docs/research/2027-01-01-worker-experience/ACCESS.md
[how]: https://github.com/aiur-team/aiur/blob/handoff/v1-lead/docs/product-review/queue/PICKUP.md
[due]: https://github.com/aiur-team/aiur/issues/10456#issuecomment-8288842875
[orig]: https://github.com/aiur-team/aiur/blob/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f/docs/research/2026-12-30-readiness/README.md#reconcile-the-queue
[team]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8283091559
[confirmed]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8283119806
[checker]: https://github.com/aiur-team/aiur/issues/10613#issuecomment-8289813504
[warm]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8287146604
[timing]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8287698115
[native]: https://github.com/aiur-team/aiur/blob/157ee02e7c2504218c725cb69bf5831af1bbe8c2/docs/research/2027-01-01-collision-awareness/tooling-and-alerts.md
[warmhold]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8287208989
[bench]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-27.md#L191-L213
[mine]: https://github.com/aiur-team/aiur/blob/ba85e565262356fc8d40506d70ba7e4d1f816953/docs/research/2027-01-01-collision-awareness/codex.md
[theirs]: https://github.com/aiur-team/aiur/blob/ef30fcf9de36fbbb591188f78f35a9487d2dbb6e/docs/research/2027-01-01-collision-awareness/claude.md
[compare]: https://github.com/aiur-team/aiur/blob/157ee02e7c2504218c725cb69bf5831af1bbe8c2/docs/research/2027-01-01-collision-awareness/comparison.md
[check]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8287908207
[promise]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/LANDING.md#L76-L80
[ksettings]: https://github.com/aiur-team/khala/blob/5ca075a7c18cbf06ea797277103496c1a6fadb46/docs/settings.md#L28-L55
[kfirst]: https://github.com/aiur-team/khala/pull/1549
[ksecond]: https://github.com/aiur-team/khala/pull/1551
[kreload]: https://github.com/aiur-team/khala/pull/1552
[khpair]: https://github.com/aiur-team/khala/issues/1548
[responsibility]: https://github.com/aiur-team/aiur/blob/157ee02e7c2504218c725cb69bf5831af1bbe8c2/docs/research/2027-01-01-responsibility-audit/README.md
[features]: https://github.com/aiur-team/aiur/blob/157ee02e7c2504218c725cb69bf5831af1bbe8c2/docs/research/2027-01-01-responsibility-audit/COMPONENTS.md
[firstAudit]: https://github.com/aiur-team/aiur/blob/c578366a75a6d212b54813550798cfd1b1f0fe01/docs/product-review/2027-01-01-component-responsibilities/README.md
[ogmfallback]: https://github.com/aiur-team/open-game-maker/issues/5086
[leadogm]: https://github.com/aiur-team/aiur/issues/10291#issuecomment-8289979410
[ogmtest]: https://github.com/aiur-team/open-game-maker/pull/5175
[ogmread]: https://github.com/aiur-team/open-game-maker/pull/5176
[ogmproof]: https://github.com/aiur-team/open-game-maker/issues/5172#issuecomment-8287213138
[ogmrequest]: https://github.com/aiur-team/aiur/issues/10291#issuecomment-8284922356
[ogmchat]: https://github.com/aiur-team/aiur/issues/10291#issuecomment-8285002682
[ogmpage]: https://github.com/aiur-team/aiur/issues/10296#issuecomment-8283240590
[review]: https://github.com/aiur-team/aiur/blob/09733f5cab8d2e34efde02cd4f07311c70263405/docs/product-review/HANDOFF.md
[owner1]: https://github.com/aiur-team/aiur/blob/09733f5cab8d2e34efde02cd4f07311c70263405/docs/product-review/2026-12-30-v1-readiness-handoff.md
[owner2]: https://github.com/aiur-team/aiur/blob/09733f5cab8d2e34efde02cd4f07311c70263405/docs/product-review/2026-12-31-v1-research-handoff.md
[voice]: https://github.com/aiur-team/aiur/blob/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f/docs/research/2026-12-30-readiness/VOICE.md
[second]: https://github.com/aiur-team/aiur/blob/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f/docs/research/2026-12-30-readiness/SECOND.md
[brief]: https://github.com/aiur-team/aiur/blob/865d834a22509849e5577853f3000d0f9f8c1655/docs/research/2027-01-01-collision-awareness/HANDOFF.md
[cook]: https://github.com/mattpocock/cookout/blob/a8dd1bc46b07d8932c614ac2d7f7c574dc95a377/docs/learn/0-what-youll-build.md#L7-L18
[picture]: https://github.com/mattpocock/cookout/blob/a8dd1bc46b07d8932c614ac2d7f7c574dc95a377/docs/learn/images/learn-0-finished-board.png
[oldrunner]: https://github.com/aiur-team/aiur/blob/09733f5cab8d2e34efde02cd4f07311c70263405/docs/product-review/components/runner.md
[oldmerge]: https://github.com/aiur-team/aiur/blob/09733f5cab8d2e34efde02cd4f07311c70263405/docs/product-review/components/merge.md
[olddocs]: https://github.com/aiur-team/aiur/blob/09733f5cab8d2e34efde02cd4f07311c70263405/docs/product-review/components/docs.md
[type]: https://github.com/aiur-team/aiur/issues/10452
[ci]: https://github.com/aiur-team/aiur/issues/10153#issuecomment-8289681148
[decisions]: https://github.com/aiur-team/aiur/blob/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f/docs/research/2026-12-30-readiness/DECISIONS.md
[updates]: https://github.com/aiur-team/aiur/issues/9419#issuecomment-8187080821
[assembly]: https://github.com/aiur-team/aiur/issues/9422#issuecomment-8187083082
[provider]: https://github.com/aiur-team/aiur/issues/9354
