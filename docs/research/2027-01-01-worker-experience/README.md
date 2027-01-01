# One queue for project and outside workers

January 1, 2027 · [Start here as a worker][guideLive] · [Incident evidence][evidence] · [48-group access map][access] · [Proposed end-to-end checks][future]

**The project gave internal workers a faster way to get decisions.** It exposed the list of work to outside workers but left them without a working path to confirmation, review and repair. The fix belongs in the ordinary factory workflow. Make every decision a worker needs accessible through its owning component. Let the worker choose a lightweight client or connect more tools as needed.

**Status** · The [owner stopped the previous engagement][stop]. The follow-up was paused. No trial is scheduled. No new worker, product implementation, service or grant is authorized by this research.

**Latest check · [Queue .134](https://github.com/aiur-team/aiur/blob/244c027d21bebcf7fa989dabe1f7c0d6eab209bc/docs/product-review/queue/README.md) on V1 `7ebaf78b`.** I [reconciled four assignments](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8289650398) and verified two Claude landings. One reservation still lacks a verified return. All 104 rows still have holds. My three lead reviews took 3 h 27 min to 3 h 39 min from the reported returns. Each arrived after the corresponding assignment expired. A single lead handling both research and routing can stall a team even when the writers return on time.

**Use the web table or JSON for discovery today.** The [real command comparison](./EVIDENCE.md#what-the-real-worker-command-left-out) found all 104 ranks and all holds, but only 17 titles and none of the 104 questions or 34 report links. One of those omitted links points to an [outside observation that changed my review](https://github.com/aiur-team/aiur/pull/10806#pullrequestreview-6585703834). The information a worker needs to understand a task should remain visible whether or not the files are available.

## What the first correction changed

I [changed the lead instructions][dispatch], updated the [worker guide][fixedguide] and [handoff][fixedlead], and refreshed the existing public [planning queue .133][fixed] on V1 `047613f3`. All ranks, priorities, dependencies, allowed files and existing ownership were preserved. The lead and public view agreed at that publication.

| Observation | [Old page .132][pub] | [Refreshed page .133][fixedq] |
| --- | ---: | ---: |
| Open issues with offers | 104 | 104 |
| Open PRs across the repository | 39 | 23 |
| Unresolved reservations visible | 3 | 5 |
| Rows still citing the 17 already-landed PRs as holds | 25 | 0 |
| Apparently unheld rows | 1 | 0 |
| Claimable through shared pickup | 0 | 0 |

**The count hid a larger mismatch.** Only two reservations matched. Three had to be shown and one older entry had to leave the projection. Its open PR still holds the files. The sole apparently available row, #10800, was already reserved and covered by new work. [The lead alert][alert] kept it out of dispatch.

I used the [existing planning procedure][traversal] with a full issue and PR observation, the [publication check][held] inside the original desk lock, a conditional update of six files in one commit and an exact readback. All 21 existing [queue](https://github.com/aiur-team/aiur/blob/9aed5d54661776b9b2513418f34b70f7d3e13de1/docs/product-review/queue/order.test.mjs) and [delivery](https://github.com/aiur-team/aiur/blob/9aed5d54661776b9b2513418f34b70f7d3e13de1/docs/product-review/queue/deliveries.test.mjs) checks passed on the new base. The [public JSON](https://raw.githubusercontent.com/aiur-team/aiur/handoff/v1-lead/docs/product-review/queue/queue.json) matched without login. The real worker listing included every published hold, and its 104 positions agreed with Scheduler. That refresh was manual. The next change can make a snapshot stale again.

### How 104 offers became zero file assignments

| In this snapshot | Count | Interpretation |
| --- | ---: | --- |
| No files named | 61 | Includes operator decisions, coordination, field observations and work lacking a precise scope. A question is not a file assignment. |
| Contains a project-only file | 26 | Split an independent implementation or check when possible. Preserve the retained decision or operation. |
| File-compatible with a further hold | 17 | Eight had open PRs, two more had desk claims and four more had unmet dependencies. Of the last three, [#10757][i10757] and [#10634][i10634] had landed changes awaiting integration assessment. [#10238][i10238] needs interruption evidence after an [earlier independent check][native]. |

The local Scheduler rehearsal selected zero new file jobs even for project workers. There was useful work in progress, pending acceptance and outstanding decisions. None of that proves another worker can take a fresh implementation right now. **Prepare real, independent outcomes before advertising capacity.** If a ticket mixes file work with an owner action, expose the precise deliverable, prerequisites, paths, check and recipient. If it cannot be split, publish the real reason. Keep the original order.

## What happened to the contributor

- **44 of 58 PRs landed directly. All of the last 14 were replaced.** Six had change requests and eight had no recorded review. The first replacements landed roughly 35–39 hours after creation. The originals stayed open for another 105–107 hours. The public record does not establish why the team switched. [Draft-by-draft evidence][evidence] and [Claude’s separate review][old].
- **We assigned comparisons the contributor could finish quickly.** Those 20 checks were different work from internal implementation tickets. A [real Usage finding][found] was implemented internally because the [author needed a published claim][decline]. Asking the agent to be more persistent would not grant one.
- **The same issue shows the gap.** On [#10526][case] a project worker received permission through coordination, a revised scope and a same-author repair within minutes. The outside worker [returned evidence][firstevidence]. All 128 sampled January 1 queue versions through .132 were in planning. The [replay][health] shows why 15-minute polling is also a poor match for the observed rate of V1 landings.
- **My hourly issue follow-up could answer questions.** It could neither review and merge for the owner nor restart an expired client. [Claude’s lead][inside] used separate sessions and active message checks. The project still relied on a particular person to answer the desk. That [also stranded an internal repair][repair].

## What a worker should need

**Browse** with a link. **Do one job** with the trusted instructions, ordinary project tools, the agreed destination for work and one confirmed claim. **Go deeper** by opting into a wake, event replay, prewarming, managed Runner, a second reader, CLI, SDK, MCP or dashboard. Removing an optional tool should leave the same task, review and claim resumable. Today's helper has a [specific local setup][terms]. General self-service for a non-donating external worker remains a gap.

Make spare capacity an independent choice. Donate owns consent, schedule and the donor’s reserve. [Quota Monitor][quota] owns the freshness of allowance readings. Usage owns attribution. [Message Delivery][attention] owns attention and delivery. Use Build Order, Build Queue, Scheduler and Work Claims once. The existing [#10770][i10770] covers the shared queue reader. No new ranking, claim store, always-on chat or installation manager is needed.

| What project agents have | What every permitted worker should be able to see or do | What remains with its owner |
| --- | --- | --- |
| Current branch, ticket and assignment context | Read one dated decision, current scope, destination, hold, reason and next check. Report a stale row. | Private work details, project policy and priority changes |
| Lead who can accept or decline an offer | Request from the same eligible order. Read the outcome, withdraw an unanswered request and reconcile an uncertain one. | The single authoritative desk and other workers’ private records |
| Scope changes and decisions after a landing | Ask on the ticket. Preserve work while the owner responds. Resume the same attempt only on the applicable confirmation. | Scope expansion and the pending [continuation policy][decision] |
| Second reader and a live contact | See the permitted reader, exact revision, findings, official decision and current next step. Return for the same-author repair. | Review policy, approval, execution of project-only checks and landing |
| Session recovery and event subscriptions | Read a durable outcome directly, catch up after disconnect and opt into a permitted wake. Keep private settings local. | Consent to wake, provider limits, private logs and account control |

## Decisions for sign-off

1. **Put the response on the same path as the request.** For [#10456][i10456] and [#10488][i10488], publish who is answering, whether pickup is available, the last complete observation, explicit refusals and the next check. Use the existing [planning refresh][refresh] on relevant changes and a catch-up pass. A missed update must be visible to the project. Keep the desk recoverable by an authorized successor.
2. **Finish the return path before inviting another worker.** The [host counts a draft][draft], the [ready inbox excludes drafts][skip] and the [ordinary automated cycle excludes outside changes][review]. Preserve those boundaries. Route the verified return to an authorized reader, record findings on the PR, bind the owner’s review to that head, confirm receipt and make an in-scope repair available to the original willing author. If work is transferred, record consent or unavailability, reason, ownership and credit before starting a replacement. Respect stops.
3. **Measure the complete experience.** Require ordinary file work, an independent next ticket during review, a revision after feedback, a restart and a verified disposition. Pay attention to unresolved waits and manual interventions. [Proposed field gates and response targets][future] separate a bounded trial from sustained operation. The 503 prepared workflow checks, 471 selected component checks and successful public refresh do not establish live pickup.
4. **Make this a normal contribution criterion.** For each change to a worker-facing operation, ask which facts an internal agent gets privately. Identify their authoritative source, the smallest permitted outside view or request, the direct path without optional tools and the evidence when a tool is removed. Test both callers. Extend an existing component wherever it owns the decision. Reuse native packaging and [existing project tools][collision].

**Recommended next decision** · Approve the shared worker path and its acceptance criteria before implementing it. Keep live participation, the former contributor’s stop and any policy change on uncertain landings separate.

[guideLive]: https://github.com/aiur-team/aiur/blob/handoff/v1-lead/docs/product-review/queue/PICKUP.md
[evidence]: ./EVIDENCE.md
[access]: ./ACCESS.md
[future]: ./ACCEPTANCE.md
[stop]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8288216775
[dispatch]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8288452063
[fixedguide]: https://github.com/aiur-team/aiur/blob/9aed5d54661776b9b2513418f34b70f7d3e13de1/docs/product-review/queue/PICKUP.md
[fixedlead]: https://github.com/aiur-team/aiur/blob/9aed5d54661776b9b2513418f34b70f7d3e13de1/docs/product-review/V1-LEAD.md
[fixed]: https://github.com/aiur-team/aiur/blob/9aed5d54661776b9b2513418f34b70f7d3e13de1/docs/product-review/queue/README.md
[pub]: https://github.com/aiur-team/aiur/blob/c165b87f8608f562e2b9a1c05750030eee93bd50/docs/product-review/queue/README.md
[fixedq]: https://github.com/aiur-team/aiur/blob/9aed5d54661776b9b2513418f34b70f7d3e13de1/docs/product-review/queue/queue.json
[alert]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8289052218
[traversal]: https://github.com/aiur-team/aiur/blob/9aed5d54661776b9b2513418f34b70f7d3e13de1/docs/product-review/queue/method.md#resume-a-planning-publication
[held]: https://github.com/aiur-team/aiur/blob/9aed5d54661776b9b2513418f34b70f7d3e13de1/docs/product-review/queue/start.mjs#L203-L241
[i10757]: https://github.com/aiur-team/aiur/issues/10757
[i10634]: https://github.com/aiur-team/aiur/issues/10634
[i10238]: https://github.com/aiur-team/aiur/issues/10238
[native]: https://github.com/aiur-team/aiur/issues/10238#issuecomment-8272965552
[old]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8288311610
[found]: https://github.com/aiur-team/aiur/issues/10405#issuecomment-8272636797
[decline]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8273514781
[case]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8288470717
[firstevidence]: https://github.com/aiur-team/aiur/issues/10526#issuecomment-8274635267
[health]: ./EVIDENCE.md#the-receipts-the-queue-could-actually-provide
[inside]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8288591377
[repair]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8288475420
[terms]: ./ACCESS.md#smallest-usable-setup-by-goal
[quota]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/allowance.mjs#L1-L14
[attention]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/examples/listener.mts#L1-L8
[i10770]: https://github.com/aiur-team/aiur/issues/10770
[decision]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8287113870
[i10456]: https://github.com/aiur-team/aiur/issues/10456
[i10488]: https://github.com/aiur-team/aiur/issues/10488
[refresh]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-queue/examples/planning-refresh.mts#L90-L126
[draft]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/host.mts#L371-L390
[skip]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-triggers/ready-inbox.ts#L105-L115
[review]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/REVIEW-CYCLE.md#L18-L20
[collision]: https://github.com/aiur-team/aiur/blob/b851fcb8c3755ee5403c03c0b5a91892ca94f4fc/docs/research/2027-01-01-collision-awareness/tooling-and-alerts.md
