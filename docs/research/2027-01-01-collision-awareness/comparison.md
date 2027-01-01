# Should Aiur warn agents about overlapping work?

1 January 2027 · Research for the owner · [Handoff][brief]

**I now recommend deferring a new alert.** Two of the three conflicts found among merged PRs came from the same shared list. V1 has already removed that reason to edit the list. The [factual check][checkedByClaude] found that 14 other drafts conflicted when their replacements landed. A warning at merge would come too late to prevent a second implementation. [Replay notes][replay] · [Shared list][i9973] · [Change][splitci]

| Independent reports, frozen before comparison | Exact commit |
|---|---|
| [Codex][mine] · test only a confirmed conflict warning | `ba85e565262356fc8d40506d70ba7e4d1f816953` |
| [Claude][theirs] · defer, screen each project first | `ef30fcf9de36fbbb591188f78f35a9487d2dbb6e` |

Shared [V0][main] and [V1][v1] revisions count as one source each. Khala revisions differed ([Codex][khala], [Claude][kother]). [Method notes][replay], [prewarming measurements][extra] and [Claude’s one factual check][checkedByClaude] are separate evidence.

**Measured (M)** means I checked the linked source or arithmetic. **Reported (R)** covers external observations and replays I could not reproduce from the published aggregates. **Guessed (G)** covers estimates, design choices and recommendations.

## 1. What did V0 do?

**M** · Both found the [Nov 26 ticket suggestions][c13], [Dec 1 live context][c19] and [filing rule][c17], [Dec 8 worker warning][c20] and [Dec 13 dispatch hold][c24]. The [reviewer][rev] posts advice. The [hold][hot] checks running work and can skip dispatch on missing evidence, with [empty patterns by default][globs]. The [warning][basewatch] covers running work and remembers a ticket and base. It can repeat on the next base.

Codex also found the [Oct 8][c1]–[19][c3] handoff veto and [a CI refresh path][prrefresh] that could send work back on file overlap alone. Claude’s account of [confirmed conflict rework][routing] covers a different path. Neither found an automatic pause from a Fold suggestion. Source dates cannot establish live settings.

## 2. Who wanted it?

**R** · Both found indirect attribution for [review][i8136] and [awareness][i8312]. Claude adds [search before filing][i8314], which I missed. [#9049][i9049] relays a request to slow intake during one backlog. [#8800][i8800] describes a missed opportunity. Neither establishes a permanent owner instruction. Only a first-person record or owner confirmation would settle that.

## 3. Did it cost time?

**M/R** · Both found noise. I confirmed [533 first-parent landings][historic] in Claude’s Nov 26–Dec 12 UTC window. [Claude][theirs] reports 39 affected merged PRs, 667 Build verdicts in 716 posts and 1,710 overlap findings in 2,943 Executor wakes on one day. [Dec 3][c16] suppressed Build wakes. [Prompt code][prompt] caps rows at eight, with limits on list lengths. Claude’s 7,000 tokens and my 18,400 characters are scenarios, neither a guaranteed ceiling nor measured billing.

My [ticket sample][mine] found 18/169 Aiur and 11/201 OGM tickets publicly returned for conflict. It selects by creation and overlap comments, with seven days of follow-up. Seventeen of those 18 Aiur returns first occurred before the warning landed. These counts cannot measure the warning’s effect or be pooled with Claude’s PR counts.

**R** · [#8228][i8228] reports five-hour pauses. The [first][fold1] and [second][fold2] suggestions named different targets. Those hours cannot be attributed with confidence. [Wrong advice][i8497] reportedly stranded work for two hours and [a crash][i8432] repeated 55 times. The counterweight is [OGM’s 52-minute median][ogmclocks] from repeat detection to a distinct fix across 34 resolved observations.

## 4. What already exists in V1?

**M** · Both found [Intake related work][related], [scope exclusion][claim], [scheduler checks][scheduler] and [`affectedHeads`][affected]. Claude traces the [original design][area]. Codex found the [owner notification simulation][sim] and an important constraint. The [landing contract][promise] already calls for notifying each affected owner once or creating a scoped task within five minutes, including stack parents. A conflict-only policy would narrow it. No connected live delivery was demonstrated. Shared paths, conflicting Git changes and duplicate intent require different evidence.

## 5. Where would it live?

**M/G** · Claude puts the check inside Repository Mirror. I put the connection in the host. The [function][affected] checks both names on renames and returns affected and uncertain head IDs. It gives no Git verdict or worker address. Keep the Git verdict beside Repo Events. Have the host bind repository, target, PR, head and current claim to a worker. Reuse [Triggers][plan] and [Delivery receipts][deliver]. Keep [intent with Intake][reviewpolicy] and grants with Work Claims. Neither report found a reason for another service.

## 6. How much traffic?

**G** · Both reject file broadcasts. Claude proposes one event per head and landing. I would reuse the target change event. I prefer one private queued warning when a clean head first conflicts, with silent updates until clean again. Two consecutive landings that leave the same conflict would then produce one warning. Refresh moved heads or incomplete coverage. Asking on demand interrupts nobody but can miss the useful interval.

| Workers | Claude · conflict notices/day, V0 scenario | Codex · checks / warnings per 8 h | Codex · voluntary reads per 8 h |
|---:|---:|---:|---:|
| 10 | up to 1 | 18 / 2 | 40 |
| 50 | up to 28 | 490 / 49 | 200 |
| 100 | up to 112 | 1,980 / 198 | 400 |

[Claude][theirs] extrapolates by pairs. [Codex][mine] assumes two landings per worker, 10% overlap, 10% new conflicts among those matches and four reads per worker. Different clocks and assumptions explain the difference. **My correction** · Zero extra bus facts assumes an existing retained target stream. [Journal code][publish] supports it but does not prove one runs. Without it, budget another 20, 100 or 200 target facts per shift in my scenario. Count checks, facts and delivered alerts separately.

## 7. How can workers reach each other?

**M/G** · We agree that a PR lacks a verified route to its worker. Claude highlights channel creation. [Local creation][klocal] requires human direction. [Hosted creation][khost] can start with an agent and requires human completion. I checked [listener modes][modes] separately from [Aiur event settings][settings]. A queued notice cannot guarantee a wake, especially on [managed cloud sessions][cloud].

Use an existing approved Khala conversation for shared coordination. Check [native support, then an authorized bridge][route] for the same audience, including the return path. Ask about the other PR only when sequencing matters. Claude suggests falling back to a PR comment. [Shared Chat][chat] requires separate authorization for that audience. An uncertain send requires checking its original receipt.

## 8. Smallest useful version

**G** · If later justified, both converge on a private message to the affected worker after Git confirms a new conflict. Give the base, exact head, files and an optional contact. Offer a private read, queued delivery, immediate or off within [owner limits][settings]. Leave clean shared paths available on request. Skip automatic fixes, general holds, language modules and recurring prompt text. Claude estimates 3–5 files and I estimate 4–6. Neither estimate covers a missing host. It misses unpushed work and clean semantic breakage.

## 9. What would prove value?

**M/G** · Claude’s repair time is closer to what a warning could change than my count of returns after handback. Mine can improve just by moving rework earlier. Both keep interacting agents together. [Claude][theirs] reports 92% of sharing PRs in one connected group on a typical V0 day. My [cluster counts][mine] assume that different outcome. Using [Claude’s inputs][replay], `4 × (2.80 × 0.82 / ln(1 − reduction))²` gives 44 or 166 half-day blocks for 50% or 30% reduction in geometric mean repair hours after adding 0.05 hours to each observation. That reproduces 22 or 83 days **only** under independence at V0 load. The 39 qualifying blocks excluded sparse periods and the calculation omits unresolved conflicts. It cannot size a V1 trial.

**G** · After separate approval, first measure onset, readiness, queued delay, useful time before repair and abandoned work. If warranted, [freeze][study] a comparison across independent project groups. Both keep existing safeguards and required notices. A records the new finding silently and B adds one queued message. With one fleet, randomize whole blocks, account for carryover and re-estimate power from actual block variation. Follow every eligible onset for a fixed day, counting unresolved cases at the full day. Require a 95% interval favoring B for mean time to a verified clean head. Also require faster delivery across assigned starts without worse completion, tail time, defects, CI or token cost. [Existing statistics][stats] assume independent groups. Stop for unintended wakes, wrong recipients, lost work or automatic holds. Otherwise finish the planned sample. An inconclusive result gives no basis to roll out.

## 10. Would building nothing be better?

**R** · Claude’s strongest contribution is a [before/after Git replay][replay]. A landing must turn the same reconstructed PR head from clean to conflicting. My ticket counts cannot detect that transition.

| PRs opened, UTC | Affected among merged | Affected among closed unmerged | Affected among all closed |
|---|---:|---:|---:|
| V0 · Oct 11–Nov 6 | 308 / 1,468 | 60 / 127 | 368 / 1,595 |
| V1 · Dec 20–Jan 1 | 3 / 843 | **14 / 15** | 17 / 858 |

**M** · Subtract merged counts to get the middle column. Closed PR rates are 23.1% and 2.0%. **R** · V1’s median open time was nine minutes. The replay used commit times as a proxy for pushes, required exact path overlap and lacked a head for 144 of 3,201 V1 merged pairs. Active reservations and different windows also limit inference.

**R/M · Factual correction after Claude’s check.** [All 14 affected unmerged drafts][checkedByClaude] were superseded. Each conflict-producing landing matched the replacement named on closure. I verified [all 12 replacement landings][replacements] on Dec 27, including [one crediting two drafts][credit]. Claude checked the closing notes. The 2.0% includes deliberate replacements. It cannot estimate surprise collisions or wasted effort.

**M** · [#9973][i9973] ties two cases to [one landing][sdk]. [The shared list was replaced][splitci] before the [CLI][cli] and [Intake][intake] changes landed. The [third reported case][replay] involved a [generated index][apiindex]. [Its eventual landing][ticketui] omits the index. All three final diffs omit the respective path. Final diffs alone would miss these episodes. [Splitting a V0 file][split] likewise reduced overlap.

**G** · The strongest counterexample is [OGM’s 29/136 open PR snapshot][i9043]. Check closed and unresolved work there before using Claude’s proposed 5% and 30-minute screening thresholds. Neither threshold is validated. If each of the three saved 30 minutes, the average gain would be six seconds per merged PR. Actual savings remain unknown.

## 11. Does installing first solve it?

**M/R** · No. The [compiler][compiler] must be the reviewed TypeScript 5.9.3. [V1 setup][installation] installs the locked CI tools outside the checkout with scripts disabled. [Donate][consent] currently forbids installs. [History][depth], [scope and inputs][moving] and [check records][checked] remain separate. In [Claude’s simulation][theirs] with the compiler and history, 5/15 unstarted examples could proceed and 0/15 with a check due. The [earlier rehearsal][og10773] found four distinct causes. The [strict draft][strict] reportedly allowed 5/15 with checks. Neither is a live success rate.

**G** · Put readiness in project setup, explain it in the skill and accept an explicit “no setup” recipe. Reuse verified tools. A contributor would first need clear terms covering downloads, space and cleanup plus consent. Keep work with no install available.

### Prewarming across a repository

**R** · The [owner’s extension][pw] asks for up-to-date components in parallel. [Claude’s separate measurements][extra] put V1 tool setup at about 1.4 seconds, versus 50 seconds cold and 18 cached in parallel for nine V0 npm installs. Those timings come from a busy host. They cannot isolate the benefit of caching from parallelism. A three-part fixture showed selective rebuilding, while eight installs contained links that [publication][regular] cannot copy. [V0][i8100] once reportedly held dispatch for 36 minutes with no builder running.

**M** · I counted 67 component package manifests at [V1][v1]. Claude reports 38 of 50 landings changed no package input. My narrower count found zero changes to `.github/ci/package{,-lock}.json` and `scripts/api-docs/inspect.mts` across [100 first-parent commits][hundo]. The [current key][warm] still includes revision. The [caller][ready] needs a nonempty set of digests for seeds. Any suitable declared input file can supply one, even without a lockfile. A failed warm attempt can hold the checkout. A missing seed can instead reach [normal setup and verification][cold].

**G** · Keep the [native cache default][warmrule]. If a heavier project warrants it, coalesce accepted main-branch changes to the latest revision. Use the project’s existing graph first. [OGM][ogmroot] already has [pnpm workspaces][ogmws], [changed packages plus dependents][filter] and [bounded dependency order][recursive]. Declare missing inputs, outputs and recipes only where needed. Keep readiness tied to the target revision while reusing outputs for identical verified inputs. Use [host capacity][capacity] for parallel work. Fall back to approved cold setup for the affected part and let unrelated work continue. Never call a failed required check ready. Compare with cached native setup on [16 isolated starts][bench], counting refresh work through the first passing test. No timer or extra cache without a measured win.

## 12. Warn or hold when unsure?

**M/R** · Both oppose needless stops. [Claude][theirs] would allow edits with a warning for absent check records and unknown inputs. [One replay][triage] of 795 simulated pickups found 447 of 495 stops had no change in the inspected inputs, but looking only at target files missed 27 changes. [Another][oldreplay] cut 440 stops to 42 with incomplete coverage. Neither values time lost or defects avoided. My [43 queue rows][queue] × [17 landings][range] measured 21 exact matches. **I missed that every match already named the landing PR in its holds**, 17 in review and four waiting. This says nothing about unexpected collisions during active work.

**M/G** · The [recorded agreement for one contributor][terms] requires pausing edits on uncertainty and preserving the checkout and claim. Other workers’ terms must be checked separately. [Project clearance and local evidence][join] must agree for one operation and tip. Review can catch a bad result later but cannot recover spent time or grant permission retroactively. Keep unrelated authorized work moving.

| Existing scope | Decision under current rules |
|---|---|
| [#10602][i10602] | Explain and recover missing evidence. [Today’s command][dispatch] still ends the pickup on movement. Preserve fixed terms and the return path. |
| [#10773][i10773] | Distinguish a proven empty selection from [missing evidence][focus]. Keep the affected edit on hold when required evidence is missing. |
| [#10797][i10797] | Distinguish the worker’s own draft from [competing writes][scheduler] and reopened prerequisites. Advise on similarity alone. Hold the affected edit for a competing writer under the current assignment rule. |

## Owner decision

**Build nothing new for collision awareness now. Medium confidence.** Preserve existing claims and the five-minute requirement. A demonstrated pattern of repairable delay or lost work in the full population would justify reconsidering only the private warning.

- Should the next research sample cover OGM, separating planned replacements from unexpected overlap?
- Should the five-minute rule keep covering every affected owner or narrow to confirmed conflict?
- Should contributors be offered an explicit opt-in for installing the project’s check tools?
- Is a comparison of native caching and selective prewarming on a heavier repository worth proposing?

No implementation ticket, pilot or change to worker terms follows from this comparison.

[brief]: https://github.com/aiur-team/aiur/blob/865d834a22509849e5577853f3000d0f9f8c1655/docs/research/2027-01-01-collision-awareness/HANDOFF.md
[checkedByClaude]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8287908207
[replay]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8287765865
[i9973]: https://github.com/aiur-team/aiur/issues/9973
[splitci]: https://github.com/aiur-team/aiur/commit/41ef435734df3ac30e20758f7803aaa0a2916f96
[mine]: https://github.com/aiur-team/aiur/blob/ba85e565262356fc8d40506d70ba7e4d1f816953/docs/research/2027-01-01-collision-awareness/codex.md
[theirs]: https://github.com/aiur-team/aiur/blob/ef30fcf9de36fbbb591188f78f35a9487d2dbb6e/docs/research/2027-01-01-collision-awareness/claude.md
[main]: https://github.com/aiur-team/aiur/tree/0c4db45a918d4335553302892b1ac96e64cc0451
[v1]: https://github.com/aiur-team/aiur/tree/047613f328d4097976b95de754681cba31bbd785
[khala]: https://github.com/aiur-team/khala/tree/5ca075a7c18cbf06ea797277103496c1a6fadb46
[kother]: https://github.com/aiur-team/khala/tree/5a1a2867da7ac7d09a4193f28ddee48865e9f110
[extra]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8287698115
[c13]: https://github.com/aiur-team/aiur/commit/4a9b5c93194e53e04f092dc3a21c542fa0360663
[c19]: https://github.com/aiur-team/aiur/commit/adde3c09c56b7d8430db74d5977a5622bfa997b0
[c17]: https://github.com/aiur-team/aiur/commit/96a20eb9c2b1741d10ca38d074501ebb9746cadf
[c20]: https://github.com/aiur-team/aiur/commit/0f1c08612c517023aac3a5a3a511caf35349783e
[c24]: https://github.com/aiur-team/aiur/commit/86064cd61e397b2a7a4441ce13feb383a200be19
[rev]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/overlap_reviewer.ex#L14-L120
[hot]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/orchestrator/dispatch_policy/overlap.ex#L10-L35
[globs]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/config/schema/agent.ex#L119-L120
[basewatch]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/landing_watch/base_conflict_notice.ex#L17-L160
[c1]: https://github.com/aiur-team/aiur/commit/e0f8bcf19a9e4eabdf4955b4f478936a4360cb02
[c3]: https://github.com/aiur-team/aiur/commit/7637ee642b6702aa2ce13ff7fabdcbf91e70cfcc
[prrefresh]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/landing_watch/pr_rerun/refresh.ex#L37-L65
[routing]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/landing_watch/conflict_routing.ex#L107-L142
[i8136]: https://github.com/aiur-team/aiur/issues/8136
[i8312]: https://github.com/aiur-team/aiur/issues/8312
[i8314]: https://github.com/aiur-team/aiur/issues/8314
[i9049]: https://github.com/aiur-team/aiur/issues/9049
[i8800]: https://github.com/aiur-team/aiur/issues/8800
[historic]: https://github.com/aiur-team/aiur/compare/81e61157f68b9a61919097f84e2d8eccc284fd41...c0fff33ba1b175a4dd65a3fec7087fb108d3ef71
[c16]: https://github.com/aiur-team/aiur/commit/b2ba127ab159500077e6a7a0f92e5c0d00974b27
[prompt]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/agent_runner/overlap_prompt.ex#L17-L56
[i8228]: https://github.com/aiur-team/aiur/issues/8228
[fold1]: https://github.com/aiur-team/aiur/issues/3456#issuecomment-7234099038
[fold2]: https://github.com/aiur-team/aiur/issues/3485#issuecomment-7234127599
[i8497]: https://github.com/aiur-team/aiur/issues/8497
[i8432]: https://github.com/aiur-team/aiur/issues/8432
[ogmclocks]: https://github.com/aiur-team/open-game-maker/blob/3702e3409d7805d7b97217548353670f959ca423/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L41-L52
[related]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-intake/examples/candidates.mts#L130
[claim]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/work-claims/src/claim.ts#L76-L114
[scheduler]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-scheduler/examples/project-queue.mts#L75-L98
[affected]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/repository-mirror/observe.ts#L81-L102
[area]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/area-03.md#L131-L147
[sim]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-triggers/test/checkpoint.test.ts#L380-L394
[promise]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/LANDING.md#L76-L80
[plan]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-triggers/plan.ts#L40-L54
[deliver]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/message-delivery/receipts.ts#L302
[reviewpolicy]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/DECISIONS.md#L92-L106
[publish]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/event-journal/topics.ts#L30-L64
[klocal]: https://github.com/aiur-team/khala/blob/5a1a2867da7ac7d09a4193f28ddee48865e9f110/docs/product/khala-spec.md#L59
[khost]: https://github.com/aiur-team/khala/blob/5a1a2867da7ac7d09a4193f28ddee48865e9f110/docs/product/khala-spec.md#L86-L93
[modes]: https://github.com/aiur-team/khala/blob/5ca075a7c18cbf06ea797277103496c1a6fadb46/docs/settings.md#L28-L55
[settings]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/message-delivery/settings.ts#L61-L77
[cloud]: https://github.com/aiur-team/khala/blob/5ca075a7c18cbf06ea797277103496c1a6fadb46/packages/agent/README.md#L47-L100
[route]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/capability-routing/SKILL.md#L14-L44
[chat]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-chat/SKILL.md#L12-L24
[study]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-experiments/src/study.ts#L3-L19
[stats]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/experiment-statistics/src/design.ts#L12-L21
[replacements]: https://github.com/aiur-team/aiur/compare/b1e52c2b046be163d680cc8597ec7fa4c436ef31...d8d7de0bee9ced5cc4bd55bbf5b74c3cd4a56ad9
[credit]: https://github.com/aiur-team/aiur/commit/1eb4595e005d3e360b5da057f4c48e1c535b3d95
[sdk]: https://github.com/aiur-team/aiur/commit/6c33d1d630f5e9699b57cf99d085ef784a6a0753
[cli]: https://github.com/aiur-team/aiur/commit/2eb85a63d195ef9b34c3f19d1cd4698cb487ccee
[intake]: https://github.com/aiur-team/aiur/commit/4c82a3fb6c33bd02cfffa473d1075c76cb43e931
[apiindex]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/api.md#L37-L39
[ticketui]: https://github.com/aiur-team/aiur/commit/e350e42b2a021b4b1c239bb4d92c21417cb66d9d
[split]: https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/docs/research/2026-12-03-aiur-retrospective/01-growth-and-structure.md#L35
[i9043]: https://github.com/aiur-team/aiur/issues/9043
[compiler]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/scripts/api-docs/inspect.mts#L7-L24
[installation]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/TESTING.md#L23-L34
[consent]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/SKILL.md#L104-L107
[depth]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/SKILL.md#L63
[moving]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-scheduler/examples/continuation.mts#L347-L396
[checked]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-scheduler/examples/local-check.mts#L24-L35
[og10773]: https://github.com/aiur-team/aiur/issues/10538#issuecomment-8283383103
[strict]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8286200694
[pw]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8287146604
[regular]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/workspace-prewarming/src/publish.ts#L55-L61
[i8100]: https://github.com/aiur-team/aiur/issues/8100
[hundo]: https://github.com/aiur-team/aiur/compare/5d85265fe084adec88823a115c6b92b15c6a33cd...047613f328d4097976b95de754681cba31bbd785
[warm]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/workspace-prewarming/src/seed.ts#L32-L43
[ready]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/workspace-prewarming/examples/ready.mts#L174-L185
[cold]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/workspace-prewarming/examples/ready.mts#L208-L229
[warmrule]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-27.md#L56-L62
[ogmroot]: https://github.com/aiur-team/open-game-maker/blob/4bd50fb7a777367c25891c12d368bf5e68a56a2c/package.json#L5-L14
[ogmws]: https://github.com/aiur-team/open-game-maker/blob/4bd50fb7a777367c25891c12d368bf5e68a56a2c/pnpm-workspace.yaml#L1-L12
[filter]: https://github.com/pnpm/pnpm.io/blob/0a48276144edbcd50873896288b285c9c537b55f/versioned_docs/version-10.x/filtering.md#L121-L132
[recursive]: https://github.com/pnpm/pnpm.io/blob/0a48276144edbcd50873896288b285c9c537b55f/versioned_docs/version-10.x/cli/recursive.md#L56-L88
[capacity]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/host-capacity/src/grants.ts#L192-L212
[bench]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-27.md#L191-L213
[triage]: https://github.com/aiur-team/aiur/issues/10538#issuecomment-8274908897
[oldreplay]: https://github.com/aiur-team/aiur/issues/10538#issuecomment-8277233421
[queue]: https://github.com/aiur-team/aiur/blob/c165b87f8608f562e2b9a1c05750030eee93bd50/docs/product-review/queue/queue.json
[range]: https://github.com/aiur-team/aiur/compare/2ab3fedde2ec4ef79414d9341b9615631ab0691b...047613f328d4097976b95de754681cba31bbd785
[terms]: https://github.com/aiur-team/aiur/issues/10538#issuecomment-8275383751
[join]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-scheduler/examples/continuation-join.mts#L3-L36
[i10602]: https://github.com/aiur-team/aiur/issues/10602
[dispatch]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/dispatch.mjs#L112-L140
[i10773]: https://github.com/aiur-team/aiur/issues/10773
[focus]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-scheduler/examples/continuation.mts#L378-L396
[i10797]: https://github.com/aiur-team/aiur/issues/10797
