# Collision awareness in Aiur

Independent research · 1 January 2027 · Codex

## Recommendation

**Medium confidence.** Test only a private warning when a landing leaves someone’s committed work in a confirmed Git conflict. Keep possible duplicates and shared files available on request through Intake. Keep all work and merge permissions unchanged. V0 records costly repairs and harmful suggestions. If earlier notice fails to save total delivery time, keep the on-demand check alone.

**Measured (M)** means I inspected source or counted records. **Reported (R)** means someone else described the observation. **Guessed (G)** covers proposed design, estimates and thresholds.

| Sources frozen for this report | Revision |
|---|---|
| Aiur V0 · `main` | [`0c4db45a918d4335553302892b1ac96e64cc0451`][main] |
| Aiur V1 · `v1` | [`047613f328d4097976b95de754681cba31bbd785`][v1] |
| Khala · `main` | [`5ca075a7c18cbf06ea797277103496c1a6fadb46`][khala] |

## 1. What did V0 actually do?

**M** · First-parent dates on `main` in 2026. “On” means the normal GitHub project path when eligible. See [startup][children], [tracker][tracker] and [leader][leader]. Deployment dates unknown.

| First on main | Default and effect |
|---|---|
| [Oct 8][c1] → [15][c2] → [19][c3] | **On.** Human-review handoff could refuse upstream file overlap. The exception for approved heads widened before the path veto disappeared. [Actual conflicts][reviewgate] still matter. |
| [Oct 12][c4] | Operator command only. Shared paths print a [note][opmerge]. A confirmed conflict refuses the merge. Separately, [optimistic dependents][c5] get [attention after three conflicting integrations][optimistic] by default. A failed prerequisite can park them. |
| [Oct 16][c6], [Dec 4][c7] | **On.** [Conflicting PRs][guard] can refuse CI-wait or review handback. The [review check][guard2] was tightened in December. |
| [Oct 17][c8], [25][c9] | In hosted recovery a [base refresh][prrefresh] could still send overlapping files to rework instead of updating automatically. |
| [Oct 20][c10]–[21][c11], [24][c12] | **On** for eligible waiting or approved work. [Two same-head polls][poll] can trigger rework. [Landing Watch][routing] handles approved and persistent queue conflicts. An [eligible idle PR][update] gets a capped update attempt before rebase-only rework. |
| [Nov 26][c13] | **On.** [Reviewer][rev] at dispatch and review suggests Build, Extend or Fold via ticket comments. Changed findings can wake the Executor. Five-minute feature scans report pairs. Matching [creator questions][creator] can reuse an open or recent answer (seven days). No automatic Fold pause. [Decision waits][c14] released slots Nov 28, [scope matching][c15] tightened Dec 2 and [Build wakes][c16] stopped Dec 3. |
| [Dec 1][c17] | **On** for [managed filing][intakepolicy]. Require fresh search evidence and a reason to create beside matches. [Consolidation][consolidate] from [Dec 8][c18] requires explicit confirmation. |
| [Dec 1][c19] | **On.** [Minute scans][live] compare branches, PRs and [bounded peer data][peers]. [Prompts][prompt] and queued worker messages add evidence. A strong [text and path match][matcher] between running tickets can raise one [nonblocking sequence-or-fold question][coord]. |
| [Dec 8][c20] | **On.** [BaseConflictNotice][basewatch] coalesces pushes and merges for two seconds, dry-merges running in-progress/rework commits, and messages once per ticket and base while remembered. Remote means last push. Held workers excluded. Up to 20 paths and a request to integrate before handback. |
| [Dec 8][c21] | [Pickup guidance][pickup] adds related-work reading. [Settled-answer lookup][c22] precedes a new question. Extra [approved-work prompt][approved] [off][c23] except selected trials. |
| [Dec 13][c24] | [Hot-path admission][hot] **off** ([empty globs][globs]). Enabling it can skip dispatch on a running overlap **or missing evidence**. Hosted [conflict counts][census] are separate. I found no general open-PR cap from [#9049][i9049]. |

## 2. Who asked?

**R** · [#8136][i8136] explicitly relays a request. [#8312][i8312] attributes a decision. [#9049][i9049] quotes a relayed request during an OGM backlog. [#8800][i8800] and [#9043][i9043] describe operational needs. No first-person owner record surfaced in the issues, comments or repository documents searched. Shared accounts complicate attribution. The [current brief][brief] favors awareness. The quoted request to hold new work in #9049 argues for temporary restraint. It cannot establish a permanent policy.

## 3. What cost time and context?

**M** · I counted all results from [Aiur][queryA] and [OGM][queryO] searches for `"Before dispatch for" in:comments` on issues **created Dec 1–12 UTC**. I matched numbered `**Overlap review**` posts within seven days of the first dispatch **or review** post. Review came first on 2 and 7 tickets respectively. I counted distinct tickets with either a [poll notice][exampleP] or a [landing notice][exampleA] explicitly moving them to rework for a conflict with main.

| Repository | Tickets | Conflict rework | Notices | Build / all overlap posts | Prior Extend or Fold among affected tickets |
|---|---:|---:|---:|---:|---:|
| Aiur | 169 | 18 (10.65%) | 20 | 327 / 335 | 2 / 18 |
| Open Game Maker | 201 | 11 (5.47%) | 21 | 381 / 393 | 1 / 11 |

One [OGM issue][outlier] accounts for ten notices. Starting the clock at dispatch alone misses four OGM tickets. These rates measure visible returns in a selected population. They omit silent fixes and unreported work. The poll template contributed 4 Aiur and 21 OGM notices, the landing template 16 and 0. Overlap advice concerns intent and need not predict Git conflicts. **17 of 18** affected Aiur tickets first received rework before the Dec 8 warning landed. No causal comparison follows.

**M** · Both [first and later turns][turn] can carry [eight rows from a ten-minute snapshot][prompt]. Each permits 32 changed paths plus 12 each shared paths, components and planned paths. An empty match adds no text. **G** · Eight rows with 32 changed and 12 shared paths averaging 43 characters (median across 1,045 V1 `components/` files), no component or planned names, cost about 18,400 characters with compact JSON and wrappers **each turn**. Actual tokens, cache hits and frequency are unknown. Ticket comments are separate.

**R** · [#8228][i8228] reports two five-hour slot holds after Fold advice. The advice named [#4084][fold1] and [#3253][fold2], respectively. [#8497][i8497] reports about two hours stranded across games. [#8432][i8432] reports 55 crashes in one boot, [fixed that day][c25]. [Other gates][gates] and [CI stalls][stalls] also cost hours. No causal total is available.

**Against doing nothing.** [#9043][i9043] reports 29/136 open PRs conflicting and five repair rounds. [OGM][ogmclocks] reports a median 52 minutes from repeat detection to the next distinct fix across 34 resolved observations. [Duplicate repairs][dupes] happened on three dates, with unknown wasted effort. Savings unknown.

## 4. What works in V1?

**M** · [Intake’s `related`][related] ranks supplied paths and references. Its [inspection example][inspect] reports missing coverage. [Work Claims][claim] can reject intersecting declared scopes. [Scheduler preparation][scheduler] accounts for competing PR files. [Publication][publication] can hold on overlap. [#10797][i10797] reports a separate [continuation gap][continuation] where occupied paths are computed but the queue alone is returned.

[Repo Events][affected] already distinguishes affected open heads from unknown coverage and checks both names across renames. It returns SHAs, without a PR-to-worker address or Git verdict. A [packaged handoff][caphandoff] uses it for publication. [Merge Queue][landing] verifies landing evidence. [Triggers][sim] demonstrates one notification per owner in simulation. [The five-minute rule][promise] also mentions stack parents. No installed worker delivery demonstrated. [Readiness][readiness] agrees. Integration alone might suffice.

## 5. Where does it belong?

**G** · Connect existing components in the project host, preserving [Intake semantics][reviewpolicy]. [`observe`][observe] accepts a target change. [`affectedHeads`][affected] narrows checks. Join on project, repository, target, PR, head and current claim generation. Two PRs can share one SHA. Check declared stack parents independently. Read a fresh provider verdict pinned to both commits or use the [V0 dry-merge precedent][dry] with standard Git. Keep the decision with Repo Events. [`planAction`][plan] coalesces inputs given the same operation window. [`deliver`][deliver] owns the send receipt. Reuse the target journal across restarts. A missing journal or ambiguous recipient warrants read-only inspection.

## 6. Events or ask?

**G** · Reuse one existing [target fact][publish] per accepted change. Subscribe a single project resolver. No file broadcasts or new topics. Store one private current finding per affected PR and owner. Warn on entering confirmed conflict, replace details silently across continuing base pushes, clear on verified resolution. Hook and sweep share an operation key. A replay after restart must find the same receipt. Reconcile uncertain sends. Respect listener choices. Target [five minutes][promise] for the private view. This narrows the spec’s broader affected-owner notice.

Illustration per eight hours in one repository, N workers, one open head each, 2N landings, 10% of other heads touched per landing, 10% of those newly conflicting. Fractional expectations rounded. Four voluntary reads per worker for comparison.

| Workers | Existing target facts | Extra bus facts | Candidate checks | Private warnings before muting | Pull-only reads |
|---:|---:|---:|---:|---:|---:|
| 10 | 20 | 0 | 18 | 2 | 40 |
| 50 | 100 | 0 | 490 | 49 | 200 |
| 100 | 200 | 0 | 1,980 | 198 | 400 |

Checks = `2N × (N−1) × .10`. At 100 workers a shared file could cause 19,800 checks. Coalesce superseded bases, bound work, report stale coverage. Pull costs nothing when unused and may win on busy repositories. It misses a landing between reads. These assumed probabilities differ from the ticket rates above.

## 7. How can peers talk?

**M** · [Aiur’s route guide][route] checks send, reply and wake separately. [Gateway inspection][gateway] reads capabilities. [Shared Chat][chat] prefers a sufficient native team or authorized Runner handle for private exchanges and Khala for shared history. [Khala tools][tools] support filtered reads, mentions, handoff and acknowledgement. [Progress events][map] generally stay quiet. Addressed handoffs can wake. [Sync, Async, Steer and Mute][modes] differ. Idle managed [Codex Cloud][cloud] cannot be assumed wakeable. Khala agents can lower attention within owner limits. Aiur separately allows [watch changes][settings] up to an authorized ceiling.

**G** · Offer “Contact owner” with the permitted work reference, exact revision and one question about order. Prefer a verified native Khala client or an authorized bridge to the same approved conversation. Room mentions are public to members. On uncertain send check the original receipt. No automatic public fallback or double-send. Missing pieces are reliable owner-to-session binding and demonstrated receipt through the actual gateways. [Existing chat compatibility][compat] uses fixtures. A human-approved handoff may already suffice.

## 8. The smallest version

**G** · Only a confirmed post-merge warning. Example for one worker.

> Main moved to B. PR 42 at H now conflicts in two files. Inspect the current result or ask the other owner about landing order. Continue independent work.

Offer a private read and optional queued delivery using [`previewMode`][policy]. A clean shared file produces no warning. Unknown coverage gets refresh, never a clean verdict. A moved head supersedes the old finding. Keep the first version to open PRs with verified owners. It misses unpushed work and semantic breakage. Leave [Inbox][inbox] and [device notifications][device] alone until there is a fitting source. No language plug-ins, periodic scans, new claims, automatic edits or extra prompt block.

**Rough size** · 4–6 files assuming existing host ports. One host integration, one scoped read, one or two adapter files and two handoff tests. If a new service is necessary, stop and reassess.

## 9. How could a test prove value?

**G** · Proposal only. [Freeze][study] an owner-approved plan after measuring current V1 eligibility, rate, dispersion and cost. Assign whole independent repositories with their workers and shared queues together. Join connected projects before randomization. Balance by prior volume and conflicts. One connected fleet cannot supply hundreds of independent units. Use separated randomized time blocks with drained carryover and new power estimates, or decline the test.

- **A** keeps voluntary inspection and existing safeguards. **B** adds the warning offer. Follow all assigned starts for seven days, including muted, unfinished and failed work. Primary outcome is any confirmed main-conflict return after handback per started ticket. Blindly audit reasons. Analyze by assigned group with cluster-aware intervals. [Current statistics][stats] assume independent groups. Never pass correlated tickets as independent samples.
- For a 30% relative reduction, two-sided 5% significance and 80% power, the normal two-proportion calculation gives 1,265 per arm at 18/169 and 2,582 at 11/201. With 20 starts per independent cluster and assumed correlation .05, multiply by `1 + 19 × .05`. Round up to **124 or 252 clusters per arm**. These are planning scenarios. Recalculate for actual sizes, missingness and speed guardrails.
- Stop immediately for a wrong recipient, unintended wake, lost work or automatic hold. Otherwise finish the frozen sample and follow-up once, with no early success calls. Treat insufficient power as inconclusive. Require a 95% interval excluding zero in favor of B **and faster verified delivery** from request through landing. Guard p90, completion, defects, duplicate effort, repeated warnings, CI, tokens, turns and total repair time including fixes brought forward. Predefine harm bounds, e.g. exclude a 5% p90 slowdown. Moving rework earlier can game this metric.

## 10. Why build nothing?

**R** · [Splitting a hot manifest][split] took observed overlap from [23 of 89 PRs][hotfiles] to one. [#10278][i10278] reports 17 weak results in 18 hits. Existing search, smaller files and ordinary mergeability checks could be enough. The best case for a warning is the [late response after a known overlap][i8800]. It identifies a moment to help, without claiming to infer intent.

## What would change my mind

**G** · Prefer nothing if the current rate, usable warning window or delivery gains are small. Consider earlier, optional peer suggestions only if independent review finds expensive duplicated outcomes with enough time to change course and low false-positive cost.

## Not found or not checked

No private conversations, live delivery, prompt billing, deployment census, direct owner approval for historical defaults or randomized effect. No new pilot, software, issue or file reservation.

[main]: https://github.com/aiur-team/aiur/tree/0c4db45a918d4335553302892b1ac96e64cc0451
[v1]: https://github.com/aiur-team/aiur/tree/047613f328d4097976b95de754681cba31bbd785
[khala]: https://github.com/aiur-team/khala/tree/5ca075a7c18cbf06ea797277103496c1a6fadb46
[children]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/application/children.ex#L285-L296
[tracker]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/application/project_children.ex#L35-L43
[leader]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/config/schema/instance.ex#L74-L76
[c1]: https://github.com/aiur-team/aiur/commit/e0f8bcf19a9e4eabdf4955b4f478936a4360cb02
[c2]: https://github.com/aiur-team/aiur/commit/2158538980ad9d9d2cedb19e9b85f15be415007a
[c3]: https://github.com/aiur-team/aiur/commit/7637ee642b6702aa2ce13ff7fabdcbf91e70cfcc
[reviewgate]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/github/human_review_gate.ex#L205-L228
[c4]: https://github.com/aiur-team/aiur/commit/3e1817526a6c77567da1807b918767e42af81714
[opmerge]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/pr_merge/merge_result.ex#L40-L59
[c5]: https://github.com/aiur-team/aiur/commit/67f7e8729d2d4af23ceb106621ef5fb6f75f7eef
[optimistic]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/config/schema/build_queue.ex#L55-L60
[c6]: https://github.com/aiur-team/aiur/commit/48a25f87b42ec03d85f9e4ee566ef863af6fabba
[c7]: https://github.com/aiur-team/aiur/commit/e6277c0837b2e5281b3ebeb8a35f9d202895e826
[guard]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/agent_runner/rework_handoff_guard.ex#L190-L202
[guard2]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/github/human_review_mergeability.ex#L7
[c8]: https://github.com/aiur-team/aiur/commit/cca21f64b0516af5ffbf0579de1002a25d986911
[c9]: https://github.com/aiur-team/aiur/commit/5d05d0cf6d02048a22f290a10c6b149a4e82c45e
[prrefresh]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/landing_watch/pr_rerun/refresh.ex#L37-L65
[c10]: https://github.com/aiur-team/aiur/commit/9c453dc1c4746f3d5ed89af4e160a79ba02457e3
[c11]: https://github.com/aiur-team/aiur/commit/badb5c39bd55c4c76489ef3c98b70ef6ff7d1420
[c12]: https://github.com/aiur-team/aiur/commit/3db4773b534b88f743c40d9577d206694c5fbfb5
[poll]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/orchestrator/ci_lifecycle/poll.ex#L404-L415
[routing]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/landing_watch/conflict_routing.ex#L107-L142
[update]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/landing_watch/conflict_update.ex#L13-L52
[c13]: https://github.com/aiur-team/aiur/commit/4a9b5c93194e53e04f092dc3a21c542fa0360663
[rev]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/overlap_reviewer.ex#L14-L120
[creator]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/decision_store/creator_overlap.ex#L8-L53
[c14]: https://github.com/aiur-team/aiur/commit/2dab1e46a512bac9ba4db9080e6de3c02f76d395
[c15]: https://github.com/aiur-team/aiur/commit/c2181c2dccd1bcd628c82f5a6b47ecc201266947
[c16]: https://github.com/aiur-team/aiur/commit/b2ba127ab159500077e6a7a0f92e5c0d00974b27
[c17]: https://github.com/aiur-team/aiur/commit/96a20eb9c2b1741d10ca38d074501ebb9746cadf
[intakepolicy]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/priv/ticket_intake_policy.json#L22-L39
[consolidate]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/ticket_consolidation.ex#L1-L11
[c18]: https://github.com/aiur-team/aiur/commit/d94c0f792b31e79dc6e05f5b988d687c40bc7c5f
[c19]: https://github.com/aiur-team/aiur/commit/adde3c09c56b7d8430db74d5977a5622bfa997b0
[live]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/overlap_reviewer/live.ex#L14-L65
[peers]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/overlap_reviewer/live_index.ex#L73-L97
[prompt]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/agent_runner/overlap_prompt.ex#L17-L56
[matcher]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/priv/overlap/index.ts#L66-L85
[coord]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/overlap_reviewer/coordination.ex#L9-L83
[c20]: https://github.com/aiur-team/aiur/commit/0f1c08612c517023aac3a5a3a511caf35349783e
[basewatch]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/landing_watch/base_conflict_notice.ex#L17-L160
[c21]: https://github.com/aiur-team/aiur/commit/d09fb59edbb5835370d2d52bb87721754bf52afe
[pickup]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/.claude/skills/aiur-agent/turn-workflow.md#L110-L125
[c22]: https://github.com/aiur-team/aiur/commit/c006603912b2ccf5e4e11cd32951737049968038
[approved]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/config/schema/approved_work.ex#L9-L14
[c23]: https://github.com/aiur-team/aiur/commit/59cfa813e83cdebc3670f517c68fb9b22d723b6b
[c24]: https://github.com/aiur-team/aiur/commit/86064cd61e397b2a7a4441ce13feb383a200be19
[hot]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/orchestrator/dispatch_policy/overlap.ex#L10-L35
[globs]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/config/schema/agent.ex#L119-L120
[census]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/landing_watch.ex#L165-L210
[i9049]: https://github.com/aiur-team/aiur/issues/9049
[i8136]: https://github.com/aiur-team/aiur/issues/8136
[i8312]: https://github.com/aiur-team/aiur/issues/8312
[i8800]: https://github.com/aiur-team/aiur/issues/8800
[i9043]: https://github.com/aiur-team/aiur/issues/9043
[brief]: https://github.com/aiur-team/aiur/blob/claude/modest-pasteur-d12pl6/docs/research/2027-01-01-collision-awareness/HANDOFF.md
[queryA]: https://github.com/aiur-team/aiur/issues?q=is%3Aissue%20created%3A2026-12-01..2026-12-12%20%22Before%20dispatch%20for%22%20in%3Acomments
[queryO]: https://github.com/aiur-team/open-game-maker/issues?q=is%3Aissue%20created%3A2026-12-01..2026-12-12%20%22Before%20dispatch%20for%22%20in%3Acomments
[exampleP]: https://github.com/aiur-team/aiur/issues/8583#issuecomment-7366153141
[exampleA]: https://github.com/aiur-team/aiur/issues/8394#issuecomment-7335054293
[outlier]: https://github.com/aiur-team/open-game-maker/issues/2490#issuecomment-7646174249
[turn]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/agent_runner/turn_prompt.ex#L16-L79
[i8228]: https://github.com/aiur-team/aiur/issues/8228
[fold1]: https://github.com/aiur-team/aiur/issues/3456#issuecomment-7234099038
[fold2]: https://github.com/aiur-team/aiur/issues/3485#issuecomment-7234127599
[i8497]: https://github.com/aiur-team/aiur/issues/8497
[i8432]: https://github.com/aiur-team/aiur/issues/8432
[c25]: https://github.com/aiur-team/aiur/commit/991e423c1eb5ac6c8c2bcd189b95ec5997a5ffca
[gates]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/docs/research/2026-12-03-aiur-retrospective/05-gates-labels-and-state.md#L49-L61
[stalls]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/docs/research/2026-12-03-aiur-retrospective/04-merge-queue-and-ci.md#L10-L37
[ogmclocks]: https://github.com/aiur-team/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L41-L52
[dupes]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-23-coordination-overhead/SYNTHESIS.md#L11-L23
[related]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-intake/examples/candidates.mts#L130
[inspect]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-intake/examples/INSPECT.md#L73-L95
[claim]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/work-claims/src/claim.ts#L76-L114
[scheduler]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-scheduler/examples/project-queue.mts#L75-L98
[publication]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-tickets/src/publication.ts#L59-L102
[i10797]: https://github.com/aiur-team/aiur/issues/10797
[continuation]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-scheduler/examples/project-queue.mts#L240-L291
[affected]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/repository-mirror/observe.ts#L81-L102
[caphandoff]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/scripts/packages/cases/repository-cap.handoff.test.mjs#L48-L64
[landing]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/merge-queue/src/observe-landing.ts#L197
[sim]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-triggers/test/checkpoint.test.ts#L380-L394
[promise]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/LANDING.md#L76-L80
[readiness]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-30-readiness/DELIVER.md#L93
[reviewpolicy]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/DECISIONS.md#L92-L106
[observe]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/repository-mirror/observe.ts#L40-L79
[dry]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/landing_watch/conflict_update.ex#L298-L333
[plan]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-triggers/plan.ts#L40-L54
[deliver]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/message-delivery/receipts.ts#L302
[publish]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/event-journal/topics.ts#L30-L64
[route]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/capability-routing/SKILL.md#L14-L44
[gateway]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-gateway/src/client.ts#L148-L183
[chat]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-chat/SKILL.md#L12-L24
[tools]: https://github.com/aiur-team/khala/blob/5ca075a7c18cbf06ea797277103496c1a6fadb46/packages/agent/src/mcp/tools.ts#L159-L225
[map]: https://github.com/aiur-team/khala/blob/5ca075a7c18cbf06ea797277103496c1a6fadb46/packages/contracts/src/m1/from-aiur.ts#L53-L157
[modes]: https://github.com/aiur-team/khala/blob/5ca075a7c18cbf06ea797277103496c1a6fadb46/docs/settings.md#L28-L55
[cloud]: https://github.com/aiur-team/khala/blob/5ca075a7c18cbf06ea797277103496c1a6fadb46/packages/agent/README.md#L47-L100
[settings]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/message-delivery/settings.ts#L61-L77
[compat]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-chat/compatibility.md#L1-L18
[policy]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/message-delivery/policy.ts#L1-L78
[inbox]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/attention-inbox/src/inbox.ts#L1-L23
[device]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/notification-rules/src/reconcile.ts#L14-L23
[study]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-experiments/src/study.ts#L3-L19
[stats]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/experiment-statistics/src/design.ts#L12-L21
[split]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/docs/research/2026-12-03-aiur-retrospective/01-growth-and-structure.md#L35
[hotfiles]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/docs/research/2026-10-11-hot-file-conflicts.md#L26-L42
[i10278]: https://github.com/aiur-team/aiur/issues/10278
