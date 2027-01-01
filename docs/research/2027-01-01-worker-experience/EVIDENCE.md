# What stopped an outside worker?

1 January 2027 · All times UTC · [V1 at 047613f3][v1] · [Published .132][pub] · [Action on #10456][handoff]

**We had delivery capacity and no released way for this worker to claim it.** I treated an issue list, unanswered questions and passing local handoffs as if they could keep another writer moving. They could not. The worker followed its agreement. The [owner has stopped the engagement][stop]. This record asks nothing further of the contributor.

## What the real worker command left out

After the 20:02 UTC publication I checked [page .134](https://github.com/aiur-team/aiur/blob/244c027d21bebcf7fa989dabe1f7c0d6eab209bc/docs/product-review/queue/README.md) on [V1 `7ebaf78b`](https://github.com/aiur-team/aiur/tree/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f). The [public JSON](https://github.com/aiur-team/aiur/blob/244c027d21bebcf7fa989dabe1f7c0d6eab209bc/docs/product-review/queue/queue.json) matched the published bytes without signing in. The small source reader still consisted of the same 24 files as the trusted checkout. I used the signed-in GitHub CLI with `node components/donate/donate.mjs list`. I compared each entry with the [existing Scheduler](https://github.com/aiur-team/aiur/blob/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f/components/group-scheduler/examples/queue.mts#L45-L87) and the published fields.

| What the worker could find | Public page data | Direct command output |
| --- | ---: | ---: |
| Ranks and priorities | 104 | 104 |
| Rows displaying every published hold | 104 | 104 |
| Titles | 104 | **17** |
| Complete outcome text | 104 | 0 |
| Questions | 104 | 0 |
| Report links | 34 on 24 rows | 0 |

For each position, compare the number, priority and issue ID, then the printed title on that line. Check each published reason against its wait line. Count each nonempty outcome, question and report URL literally in the command output. The [worker command](https://github.com/aiur-team/aiur/blob/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f/components/donate/donate.mjs#L131-L138) takes the title from an editable task. The [task reader](https://github.com/aiur-team/aiur/blob/7ebaf78b6c782d8080f0bf58d2d82e6ece80672f/components/donate/queue.ts#L85-L103) returns only reasons on rows without a qualifying file set. That accounts for all 87 blank titles, 61 without files and 26 with a project-only path. The command also omits the question and evidence on the 17 file-compatible rows.

**One result that mattered.** At rank 62, #10800 had a [valid outside example](https://github.com/aiur-team/aiur/issues/10800#issuecomment-8285480571). A complete empty Request source gives no rows and no gaps. I reproduced it in the trusted model, [posted the finding on the draft](https://github.com/aiur-team/aiur/pull/10806#pullrequestreview-6585703834) and [resolved the wording question](https://github.com/aiur-team/aiur/issues/10800#issuecomment-8289685280). The command showed the issue number and holds without that title or any of the three links. The web table let a reader see which question had been answered. The author retained the draft.

This reproduces [the prior .120 observation](https://github.com/aiur-team/aiur/issues/10602#issuecomment-8283018182) on a new page with the actual command. Keep [#10764](https://github.com/aiur-team/aiur/issues/10764) as the shared description, [#10770](https://github.com/aiur-team/aiur/issues/10770) as the adapter and [#10602](https://github.com/aiur-team/aiur/issues/10602) as the command. A description must be readable even when work is held. Showing it grants no work.

### Time to a lead response

Four existing project assignments returned before expiry. The desk had no recorded handback when I reached them. Times are January 1 UTC, from the original return on #10447 to **my comment on the current PR revision or my issue answer**. They measure elapsed time. We do not know the staffed hours or the interval to the first independent reader. They include an interval while I was doing research.

| Ticket | Report | Lead response | Elapsed | Result |
| --- | --- | --- | --- | --- |
| [#10753](https://github.com/aiur-team/aiur/issues/10753) | [16:12:48](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8285233152) | [19:52:03](https://github.com/aiur-team/aiur/pull/10761#pullrequestreview-6585708429) | 3 h 39 min 15 s | Landed in #10761 |
| [#10796](https://github.com/aiur-team/aiur/issues/10796) | [16:18:42](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8285357977) | [19:52:46](https://github.com/aiur-team/aiur/pull/10802#pullrequestreview-6585713058) | 3 h 34 min 04 s | Landed in #10802 |
| [#10800](https://github.com/aiur-team/aiur/issues/10800) | [16:24:09](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8285489715) | [19:51:20](https://github.com/aiur-team/aiur/pull/10806#pullrequestreview-6585703834) | 3 h 27 min 11 s | Correction requested on #10806 |
| [#10613](https://github.com/aiur-team/aiur/issues/10613) | [16:56:39](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8286111471) | [19:49:53](https://github.com/aiur-team/aiur/issues/10613#issuecomment-8289488265) | 2 h 53 min 14 s | Two questions answered, checkpoint retained |

I checked the original assignment, stopped work, reported checkout, retained edits and [independent](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8289496798) [lead](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8289525616) [observations](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8289576237). For remote work the leads could compare recorded command results and session state. Direct inspection by another person was available for one checkout. These are point-in-time observations. They do not establish exclusive control of remote machines. I reconciled the four expired assignments on the [original desk](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8289650398). No new generation was issued. #10559 still lacked a verified return. The open draft and the unpublished work kept their own holds.

[Claude reported the two landings](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8289567409). All four file blobs matched the reviewed revisions. The three PR jobs had used integrations on `46b1c933`. I ran the combined check on the actual landed `7ebaf78b` instead. Initial restricted runs failed at file level. Without test isolation, 61 of 64 passed and three cases had empty child output. With subprocess output available and normal isolation, all **64 named checks** passed with no skips. The command was `node --test --test-concurrency=1 --test-reporter=tap` with these paths on trusted V1.

```text
components/group-runner/examples/attempt-attention.test.mts
components/group-runner/examples/attempt-source.test.mts
components/group-queue/examples/filed-repair.test.mts
components/group-queue/test/repeat-priority.test.ts
components/group-intake/examples/repair-pickup.test.mts
```

The four returns left one outstanding claim. After the two landings, 21 PRs remained open across the repository. All 104 rows were still held. The planning replay and 21 queue checks passed on the new base. A manual lead cleared the returns, refreshed the page and directed the review. These actions leave the outside self-service and unattended recovery gates open.

## One ticket, two experiences

The best comparison is [#10526][i10526]. Both agents were active on the same work. The public record establishes opportunity and access, not which worker should have won.

| January 1 | Project worker | Contributor using the public route |
| --- | --- | --- |
| 06:09:24 | [An available row appeared][first]. | Could read it. Shared pickup was in planning. |
| 06:10:39 | [V1 advanced](https://github.com/aiur-team/aiur/commit/aee51b3f1ac4e7832de77f58977c405857923637). | That published base was now older as well. |
| 06:11:34 to 06:13:52 | [Asked the lead][firstask] and [received the go-ahead][yes]. | At 06:12:47 [returned evidence on this very ticket][firstevidence]. Could not use a hand assignment to edit. |
| 06:20:43 | Got [a third file added to scope][third] and a revised assignment. | Could flag the missing file. No demonstrated way to obtain the changed scope through pickup. |
| 06:42:28 to 06:52:20 | [A second reader found a gap][case]. Same author cleared to repair at 06:44:02. [Result landed][land]. | No comparable public route from second-reader feedback to a new confirmation was demonstrated. |

The public row appeared before the internal request in this case. **Publishing earlier alone cannot fix it.** Separately, I named candidates for the following tickets before they appeared on the page. Each eventual start came after publication. The early suggestions were neither exclusive claims nor proof of a lost race.

| Ticket | Created | Named in coordination | First public queue commit | Confirmed start |
| --- | --- | --- | --- |
| [#10768](https://github.com/aiur-team/aiur/issues/10768) | 14:28:31 | [14:28:48](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8283194959) | [14:33:32](https://github.com/aiur-team/aiur/blob/b683b1dc2ba6d3e1f85b2bcaccac4120742651f5/docs/product-review/queue/README.md) | [14:34:10](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8283294395) |
| [#10774](https://github.com/aiur-team/aiur/issues/10774) | 14:41:58 | [14:42:22](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8283445760) | [14:47:55](https://github.com/aiur-team/aiur/blob/4c865721c73ae1682383c6208eb248722337949d/docs/product-review/queue/README.md) | [14:51:58](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8283619401) |
| [#10794](https://github.com/aiur-team/aiur/issues/10794) | 15:20:36 | [15:20:57](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8284203290) | [15:23:49](https://github.com/aiur-team/aiur/blob/bc3fafd4b2eaaecc68849caa7a9dfa28aecfe8dc/docs/product-review/queue/README.md) | [15:28:37](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8284348854) |

I [changed the dispatch instruction][dispatch] to publish first and consider eligible offers together. [Claude described][crew] the advantage of named routing, a lead watching for replies and short checks needing renewal. In [#10613][repair] even a project worker stalled. A [return at 16:56:39][t5] and [new proposal at 17:44:12][t6] did not produce a confirmed repair by the 18:56 report. Generation 5 on the page cannot stand for a new generation. The incident concerns the missing answer, not proof that a request was refused.

## What happened to the drafts?

GitHub shows [58 closed V1 PRs][prs] from 25 December 16:01:28 through 26 December 04:19:29 by **creation time**. [The first 44][landed] all merged directly (75.9%). Their PR numbers match all 44 entries in the [accepted mapping][accepted] and the corresponding commits on trusted V1. Median creation to merge was 82.1 minutes. The slowest took 8.64 hours. [The last 14][replaced] all closed without merging. Both the strong start and the complete change at the end matter.

For each of the last 14, I matched ticket and draft references in historical GitHub records against landing subjects on trusted V1. The links below point to the landed commits. The clocks are creation to the first referenced replacement merge, then that merge to closure of the original, in hours. Two replacements cover pairs of drafts. One draft has an additional later reference. This gives 12 distinct first landings and 13 distinct linked PRs.

| Original | Issue | GitHub review filter | Landed work | To replacement (h) | Then to closure (h) |
| --- | --- | --- | --- | ---: | ---: |
| #9488 | #9076 | No review | [#9875](https://github.com/aiur-team/aiur/commit/1f289a5b27d93358212c33b0c1e9641632a615c4) | 37.93 | 106.44 |
| #9489 | #9094 | Changes requested | [#9897](https://github.com/aiur-team/aiur/commit/1eb4595e005d3e360b5da057f4c48e1c535b3d95) | 38.65 | 105.49 |
| #9490 | #9157 | Changes requested | [#9877](https://github.com/aiur-team/aiur/commit/19a816e84a3e9785526c44853c481302f2689026) | 37.97 | 106.04 |
| #9492 | #9112 | Changes requested | [#9886](https://github.com/aiur-team/aiur/commit/6feea9a08639c206ef09912831b9d49ed1228338) | 38.09 | 105.87 |
| #9493 | #9114 | Changes requested | [#9878](https://github.com/aiur-team/aiur/commit/5c20bcff1b08c57a2ce789055383ba43b4791415) | 37.87 | 106.03 |
| #9495 | #9101 | No review | [#9885](https://github.com/aiur-team/aiur/commit/3388fc0ffc4b1f268106f2ae865e1d9a9bd1ec15) | 37.84 | 106.19 |
| #9509 | #9253 | Changes requested | [#9902](https://github.com/aiur-team/aiur/commit/d8d7de0bee9ced5cc4bd55bbf5b74c3cd4a56ad9) | 36.38 | 105.26 |
| #9510 | #9071 | No review | [#9874](https://github.com/aiur-team/aiur/commit/2a120dfb6132bb99cc3d5af0844ee51a3486d22d) | 35.18 | 106.62 |
| #9511 | #9105 | No review | [#9880](https://github.com/aiur-team/aiur/commit/1351045d862942c48dea466ef2f518881cefbc9c) | 35.55 | 106.17 |
| #9512 | #9068 | Changes requested | [#9871](https://github.com/aiur-team/aiur/commit/56a808cc987ebf85b37447dfc6389ee9d9205ecd) | 35.30 | 106.09 |
| #9513 | #9093 | No review | [#9897](https://github.com/aiur-team/aiur/commit/1eb4595e005d3e360b5da057f4c48e1c535b3d95) | 35.77 | 105.69 |
| #9514 | #9096 | No review | [#9876](https://github.com/aiur-team/aiur/commit/f8dd69cd2e8d10dc4a1f546bbad41b63c43d453e) and later [#9890](https://github.com/aiur-team/aiur/commit/a503f2a7bb59c8bf6e475ecb10dd533ca743a22c) | 34.80 | 106.57 |
| #9517 | #9189 | No review | [#9879](https://github.com/aiur-team/aiur/commit/b1d9f9a6626e2e760367ac6a7fe81bbdd50665ef) | 34.94 | 106.35 |
| #9518 | #9102 | No review | [#9885](https://github.com/aiur-team/aiur/commit/3388fc0ffc4b1f268106f2ae865e1d9a9bd1ec15) | 35.03 | 106.19 |

[Six change requests][chg] and [eight with no recorded review][none] partition these drafts. The filters do not prove anyone received a notice or exclude informal discussion. **Why the team changed its approach is undocumented.** The narrower packaging work in [#9873][i9873] is context. It cannot establish that a particular original was unsuitable. Neither a reference nor overlapping files measure reused ideas.

[Cloud-Aiurv1’s separate review][old] reports maintainer fixes on 18 of the directly merged branches, explicit credit on replacement work, and no explicit notice to the author in the examined issue and draft threads. It reports about 94% line retention for the direct merges and 77 of 2,644 longer lines matching in the replacements. Those are Claude’s counts. The denominators and methods differ. I verified the sequence, linkage, timings and review filters independently. I did not run or inspect submitted code to estimate its quality.

## Why more work on V1 did not mean more work here

- **December.** Of [75 original offers][catalog], 44 are in the accepted mapping. Fourteen of the other 31 correspond to the replaced drafts. Of the remaining 17, [12 directly depended on one of those 14 and one more did through an intermediate ticket][graph]. The [ticket mapping][tracker] leaves #9063, #9064, #9220 and #9158 outside that dependency set. This calculation does not make those four eligible. The three historical files were unchanged from [the expansion](https://github.com/aiur-team/aiur/commit/28778f2b2867532f489e604a76bdf3823fc29414) through the observed tip. There were 439 V1 commits on December 27–31. The [current reader][plan] follows the published queue. Counting the old catalog as today’s source would misdiagnose the failure.
- **January 1.** I found 80 contributor issue comments across 67 issues from 02:07:34 through 18:28:41. This measures public reporting, not agent uptime. [Ready at 02:07][ready], [unable to claim at 02:53][empty]. I [announced 20 checks][checks] at 03:32:38. [All 20 were reported][done] by 03:58:53. They were bounded comparisons. They do not represent 20 implemented tickets or a measured 26-minute coding rate.
- **One useful finding.** A [Usage discrepancy][found] became [#10491][i10491]. The author [explicitly declined a manual assignment][decline] because its terms required a released helper and published claim. The [fix landed][lesson] at 05:40:12. Acknowledging a finding and implementing that fix are different contributions. The second route was unavailable to its finder.
- **Coordination.** My historical hourly follow-up was scoped to checking reports and answering on issues. It could not run a client, activate pickup or merge. I paused it when the owner stopped the work. I have no complete run history or basis to infer lost allowance, token spend, or how long the client was awake from comments. The [updated lead handoff][lead] and [trial page][trial] preserve the stop.

## The receipts the queue could actually provide

The [128 saved queue changes][plog] from 01:52:52 through 16:06:02 on January 1 all said `planning`. Of those, 124 explicitly reported zero claimable and four lacked the field. I kept missing data separate. The [public contract][unify] and the [worker skill][safe] both require a pause in that mode. No private process can be inferred from a page alone.

| On [page .132][json] | Offered | No files | Includes project-only paths | Passes initial file checks | Can claim |
| --- | ---: | ---: | ---: | ---: | ---: |
| P1 | 42 | 15 | 19 | 8 | 0 |
| P2 | 32 | 16 | 7 | 9 | 0 |
| P3 | 13 | 13 | 0 | 0 | 0 |
| P4 | 17 | 17 | 0 | 0 | 0 |
| **Total** | **104** | **61** | **26** | **17** | **0** |

The first three file categories partition the offered rows using [the real reader][queue]. Missing files can be deliberate for a decision or field observation. Of the 17 with a candidate scope, counting the first applicable reason, 11 cited PRs, two active or reserved work, three unmet dependencies and one an integration wait. Of all 104 rows, 103 were held. The sole unheld row, #10800, needed project paths. All 104 included a question. Questions are neither claims nor proof of unanswered work.

At 19:15 I compared the open issue inventory with the captured IDs, titles, priority labels and `donate:open`. They all matched. The [V1 history][log] since `2ab3fedd` contained 17 landings by `047613f3`. Their PR numbers still appeared in holds on **25 unique rows**. My initial count of 22 matched single-PR holds. Splitting the combined lists on #10437, #10602 and #10538 accounts for three more rows. There were 29 stale row-to-PR links in all. Three of the 25 rows passed the initial contributor file checks. Other holds and actual returns still require reconciliation. The three projected reservations (#10559, #10773, #10613) were past their printed end times. That cannot release them.

**A live check changed the diagnosis.** At 19:26, reading only the public projection of the original desk under its normal lock showed five unresolved reservations. [Two matched, three were missing and one was obsolete](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8289052218). #10800 was both reserved and covered by a new PR despite being the one unheld row on .132. Nothing here authorizes work. Keep the [current page](https://github.com/aiur-team/aiur/blob/handoff/v1-lead/docs/product-review/queue/README.md) distinct from the historical snapshot below.

### A different failure even if pickup opened

The [capacity method][how] recorded both selection counts on 85 pages. At least one file-compatible candidate appeared on 73, at least two on 61. [Page .48][peak] peaked at 14 and its V1 base changed 44 seconds after the page commit. [Page .59][mid] showed nine and [a rehearsal][trialold] walked those nine. These are overlapping snapshots of possible choices, never 61 batches of live jobs.

To avoid counting the same base repeatedly I took the first page with at least two such choices for each of **39 distinct bases**. From page commit to the next V1 commit the **median was 3 minutes 32 seconds**. On 26 bases less than five minutes remained, on 37 less than 15 minutes. The maximum was 21 minutes 3 seconds. All 39 first pages fell within their base’s commit interval.

This measures branch turnover using Git commit times. A push may arrive later. A hold can change earlier. Several changes may arrive together. The clock excludes preparation before the page. It cannot measure real queue availability or predict how many drafts would have succeeded. It does explain why [15-minute retry guidance][safe], a [fixed-base host][cap] and [pickup checks on a moving branch][keep] need to be tested together in normal traffic. A wake alone cannot keep work valid.

### What I replayed

| Check | Outcome | What it proves |
| --- | --- | --- |
| Outside read | Downloaded the [queue][raw] and [guide][guide] without a login. Both matched the pinned copies byte for byte. | The information is reachable. It cannot grant a claim. |
| Minimal listing | Node 24.22.3, 20 source modules and four JSON inputs from trusted V1 in a new folder. No package install, compiler selection or Git checkout in that folder. The current reader of the downloaded JSON agreed with all 104 ranks. The [real list command][cli] with signed-in GitHub CLI printed the pause for all 104. | A small read path works. This is a dependency measurement. Use the trusted checkout for contributions. |
| Historical replay | The current Donate reader parsed 126 pages with 11,754 row observations. Every row had the planning hold. Revisions .3 and .4 were incompatible. The [Scheduler reader][sched] could compare 73 pages with 6,973 rows. All comparable ranks agreed. | The public order survived replay. Older formats, execution, eligibility and live responses are different questions. |
| Worker and project checks | [503 local cases](#local-checks) passed with prepared inputs. Another 21 queue and handoff checks passed on the page’s own V1 base before and after guide edits. | Covers local selection, handoff, interruption and recovery with substituted services. |
| Independent Claude check | [Two local tickets and host restarts][cloud], with real component calls, simulated accounts, GitHub and drafts. | No release evidence for a real fork, sustained listener or unattended review. |

The [host counts an open draft][draft]. The [ordinary ready inbox skips drafts][skip]. The [automated cycle excludes external PRs][review]. [The review reader][formal] selects one owner’s formal review on the current head. Other readers appear as advisory counts. The [watch script][watch] stops after at most ten foreground reads. The [desk][desk] needs a separate reconciliation to release a stopped checkout and to permit a fresh revision request. These are observed integration boundaries. They do not establish which listeners ran in December. The three-unreleased-pickup limit could stop a future fourth job, but cannot explain a worker that never entered the two-ticket trial.

### Local checks

Use Node 24 in a clean copy of the cited trusted V1, with the [repository’s reviewed CI inputs][testing] installed separately. Run `node --test --test-concurrency=2 --test-reporter=tap` with these file arguments from the root. No outside head or live service is required.

<details>
<summary>Files in the prepared run</summary>

```text
components/donate/models.test.mjs
components/donate/plan.test.mjs
components/donate/session.test.mjs
components/donate/cli.test.mjs
components/donate/allowance.test.mjs
components/donate/notice.test.mjs
components/donate/feedback.test.mjs
components/donate/queue.test.mjs
components/donate/pickup.test.mjs
components/donate/host.test.mts
components/donate/examples/listener.test.mts
components/group-scheduler/examples/contributor.test.mts
components/group-scheduler/examples/available.test.mts
components/group-scheduler/examples/continuation.test.mts
components/group-scheduler/examples/project-queue.test.mts
components/group-scheduler/examples/project-return.test.mts
components/group-triggers/review.test.ts
components/group-triggers/examples/feedback-inbox.test.mts
components/group-triggers/examples/ready-inbox.test.mts
components/group-triggers/examples/repair-receipts.test.mts
components/message-delivery/examples/repair-readback.test.mts
components/group-tickets/src/reconcile.test.ts
components/group-triggers/examples/queue-refresh.test.mts
```

</details>

My initial run used [the single Donate test entry][check] for its first nine imports and no `AIUR_TYPESCRIPT` setting. It passed 464/503. After selecting the pinned TypeScript 5.9.3 as documented and invoking those nine files separately, 503/503 passed with the same test names and multiplicity. No skips or cancellations. The prepared run is not a green run of the original bundled command.

- **38 failures in continuation paths.** An isolated [equal-answer case][caseunit] returned a hold with a missing compiler diagnostic. Changing just the compiler setting made it pass. The [dependency analysis][compiler] runs on the deciding side. Do not turn an analysis tool into a prerequisite for reading the queue or ask a donor to install it to fix a project host.
- **One timing-sensitive assertion.** The [notice fixture][tick] builds a 14-minute-old comment at module import. The actual read uses the current clock within a 15-minute window. It failed late in the bundle and passed alone with either compiler setup. [#10262][i10262] is separate. Its mock post sent nothing to GitHub.
- These checks use local histories, fixtures and simulated external actors. They cannot establish that either failure occurred on the former contributor’s machine.

### Reproduction notes

1. Filter closed V1 PRs by the historical author and creation dates in the linked searches. Sort by creation time. Match the merged set against the accepted mapping, and the other set against landed draft references and original issues. Count distinct original drafts once, even when two share a replacement. Compute intervals using GitHub timestamps. Use Git commit subjects to check landing identity.
2. Walk changes to `docs/product-review/queue/queue.json` in [handoff history][plog] through `c165b87f` in chronological order. Read each file and its matching README from the same commit, including revisions without counts. Use [Donate’s reader][plan] and [Scheduler][sched] on unmodified inputs with each page’s own base for the historical comparison. Treat a parse failure as unavailable. Count ranks and holds separately.
3. Read the two capacity figures only where both are recorded. Join each full base SHA to trusted V1 history. Take the earliest qualifying handoff commit per base and subtract its committer time from the next V1 commit time. Do not join by issue creation or by guide edit date.
4. For the late snapshot compare the saved [source inventory][srcs] and public issue list. Extract the final PR reference in each V1 landing subject after the page base. Parse each PR number in every hold starting with `PR `, including comma-separated lists. Compare the resulting set with the landings and count distinct rows. Page .132 had no refresh as part of this work. Its original JSON SHA-256 was `2c06063f6087b0afff6dac40d3637bf380a8fc31217c0ef5c6243d8e65aa8393`. New issue or branch facts require a fresh check with the original desk.

[v1]: https://github.com/aiur-team/aiur/tree/047613f328d4097976b95de754681cba31bbd785
[pub]: https://github.com/aiur-team/aiur/blob/c165b87f8608f562e2b9a1c05750030eee93bd50/docs/product-review/queue/README.md
[handoff]: https://github.com/aiur-team/aiur/issues/10456#issuecomment-8288842875
[stop]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8288216775
[i10526]: https://github.com/aiur-team/aiur/issues/10526
[first]: https://github.com/aiur-team/aiur/blob/8513f2061bab933a010ace302d0cc25ab3b8a65b/docs/product-review/queue/README.md
[firstask]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8274615911
[yes]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8274652117
[firstevidence]: https://github.com/aiur-team/aiur/issues/10526#issuecomment-8274635267
[third]: https://github.com/aiur-team/aiur/issues/10526#issuecomment-8274758625
[case]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8288470717
[land]: https://github.com/aiur-team/aiur/commit/f2ca4282eeca3507697e9bbcc82c56cc95ecf0ff
[dispatch]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8288452063
[crew]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8288240481
[repair]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8288475420
[t5]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8286111471
[t6]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8287069575
[prs]: https://github.com/aiur-team/aiur/pulls?q=is%3Apr%20base%3Av1%20is%3Aclosed%20author%3Acarmensea%20created%3A2026-12-25..2026-12-26
[landed]: https://github.com/aiur-team/aiur/pulls?q=is%3Apr%20base%3Av1%20is%3Aclosed%20author%3Acarmensea%20created%3A2026-12-25..2026-12-26%20is%3Amerged
[accepted]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/project.json
[replaced]: https://github.com/aiur-team/aiur/pulls?q=is%3Apr%20base%3Av1%20is%3Aclosed%20author%3Acarmensea%20created%3A2026-12-25..2026-12-26%20is%3Aunmerged
[chg]: https://github.com/aiur-team/aiur/pulls?q=is%3Apr%20base%3Av1%20is%3Aclosed%20author%3Acarmensea%20created%3A2026-12-25..2026-12-26%20is%3Aunmerged%20review%3Achanges_requested
[none]: https://github.com/aiur-team/aiur/pulls?q=is%3Apr%20base%3Av1%20is%3Aclosed%20author%3Acarmensea%20created%3A2026-12-25..2026-12-26%20is%3Aunmerged%20review%3Anone
[i9873]: https://github.com/aiur-team/aiur/issues/9873
[old]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8288311610
[catalog]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/donate-scopes.json
[graph]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/graph.json
[tracker]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/tracker.json
[plan]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/plan.mjs#L26-L68
[ready]: https://github.com/aiur-team/aiur/issues/10456#issuecomment-8270784734
[empty]: https://github.com/aiur-team/aiur/issues/10456#issuecomment-8271545891
[checks]: https://github.com/aiur-team/aiur/issues/10456#issuecomment-8272165375
[done]: https://github.com/aiur-team/aiur/issues/10405#issuecomment-8272574099
[found]: https://github.com/aiur-team/aiur/issues/10405#issuecomment-8272636797
[i10491]: https://github.com/aiur-team/aiur/issues/10491
[decline]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8273514781
[lesson]: https://github.com/aiur-team/aiur/commit/147d5c71c0be31bd4a8232387242f223a21e9807
[lead]: https://github.com/aiur-team/aiur/blob/b503cc4843761cf87a8286baf1640762d29444f1/docs/product-review/V1-LEAD.md
[trial]: https://github.com/aiur-team/aiur/blob/b503cc4843761cf87a8286baf1640762d29444f1/docs/product-review/queue/TRIAL.md
[plog]: https://github.com/aiur-team/aiur/commits/c165b87f8608f562e2b9a1c05750030eee93bd50/docs/product-review/queue/queue.json
[unify]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/spec/public-build-queue.md
[safe]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/SKILL.md#L12-L39
[json]: https://github.com/aiur-team/aiur/blob/c165b87f8608f562e2b9a1c05750030eee93bd50/docs/product-review/queue/queue.json
[queue]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/queue.ts#L44-L56
[log]: https://github.com/aiur-team/aiur/commits/047613f328d4097976b95de754681cba31bbd785/
[how]: https://github.com/aiur-team/aiur/blob/c165b87f8608f562e2b9a1c05750030eee93bd50/docs/product-review/queue/method.md
[peak]: https://github.com/aiur-team/aiur/blob/04ca8f1a4e6610f23efb2f1a360c201bd21a4ff9/docs/product-review/queue/README.md
[mid]: https://github.com/aiur-team/aiur/blob/6f8894c052531bdbf0689e53471e60ee37f6af50/docs/product-review/queue/README.md
[trialold]: https://github.com/aiur-team/aiur/blob/c165b87f8608f562e2b9a1c05750030eee93bd50/docs/product-review/queue/TRIAL.md
[cap]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/HOST.md#L36-L54
[keep]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/dispatch.mjs#L112-L120
[raw]: https://raw.githubusercontent.com/aiur-team/aiur/c165b87f8608f562e2b9a1c05750030eee93bd50/docs/product-review/queue/queue.json
[guide]: https://github.com/aiur-team/aiur/blob/b503cc4843761cf87a8286baf1640762d29444f1/docs/product-review/queue/PICKUP.md
[cli]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/donate.mjs#L129-L144
[sched]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-scheduler/examples/queue.mts
[cloud]: https://github.com/aiur-team/aiur/issues/10456#issuecomment-8287037061
[draft]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/host.mts#L371-L390
[skip]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-triggers/ready-inbox.ts#L105-L115
[review]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/REVIEW-CYCLE.md#L18-L20
[formal]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/feedback.mjs#L48-L81
[watch]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/review.sh#L14-L34
[desk]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/README.md#L68-L76
[testing]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/TESTING.md#L23-L36
[check]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/checks/donate.test.mjs
[caseunit]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-scheduler/examples/continuation.test.mts#L74-L82
[compiler]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-scheduler/examples/continuation.mts#L363-L376
[tick]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/notice.test.mjs#L1-L28
[i10262]: https://github.com/aiur-team/aiur/issues/10262
[srcs]: https://github.com/aiur-team/aiur/blob/c165b87f8608f562e2b9a1c05750030eee93bd50/docs/product-review/queue/sources.json
