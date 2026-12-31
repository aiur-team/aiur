# How to tell whether the factory helped

> **Updated December 31.** Run the [targeted scheduler replay](FIELD.md) and [bounded proof pilot](https://github.com/aiur-team/aiur/pull/10407) first. Defer the matched productivity study until the end-to-end factory works. See the [revised staffing decision](SECOND.md#how-to-speed-up-delivery) for the limits of cloud delegation.

[Readiness](README.md) · [Decisions](DECISIONS.md) · [One ticket](JOURNEY.md) · [Operations](OPERATIONS.md)

**Measure verified delivery and what it cost to get there.** A visible improvement can come from the old path. A correct comparison can still make delivery slower. Keep the result, the actual call and the counterfactual separate.

## Where another agent saves time

The [initial forecast](https://github.com/aiur-team/aiur/issues/10291#issuecomment-8237838932) measured eight internal PRs opened and merged before the forecast. Median elapsed time after opening was 15m28s, ranging from 6m11s to 2h53m19s. Median final successful check duration was 29s. This excludes writing and does not isolate review from other waiting. Even on the same project, identical work can face different runner queues. Compare the [post-merge check](https://github.com/aiur-team/aiur/actions/runs/52873757341/job/163685382693) with the earlier checks before assigning more workers.

| Choice | How to use available time | Estimated effect on the next demonstration |
| --- | --- | --- |
| Lead and one reviewer | Shorten the first trial, reserve review capacity, prepare the failing examples before access is available. Finish pending PRs first. | Baseline. While no route qualifies, a smaller offline test gives the earliest useful feedback. |
| Lead and two available assistants | First qualified host runs the smallest allowed test. A second host prepares the repeat independently. Lead connects the installed review path. | Allow 2–4 hours of overlapping preparation less about one hour of handoff and checking. Roughly 1–3 hours saved if both are ready. Zero reduction in the wait for access. |
| Add cloud workers | Give one a disjoint consumer comparison with a ready fixture, independent output and reviewer. Exclude the shared admission files and occupied host. | No expected reduction in the serial provider path. Count model use, setup, CI and review. If a reviewer must wait for another revision of the same files, finish the first PR before dispatching another. |

These are planning assumptions. No extra paid capacity is budgeted. This environment can delegate local tasks. No independent cloud worker lifecycle has been demonstrated here. Verify provision, observation, cancellation, cleanup and cost on the chosen route before counting it. A second login sharing the same ceiling adds no independent allowance. Preserve the existing owner for an open PR until landing or confirmed transfer.

**Stop adding writers when delivery slows.** Per target, track arrivals, landings, open count, age of the oldest change, useful checks per runner hour, conflicts and abandoned runs. Record each PR's next action and time ready for that action. Compare like windows. An increase in draft investigations differs from reviewed PRs awaiting CI. A dashboard snapshot alone cannot diagnose the bottleneck.

## Compare with V0 by outcome

The [original feature history](../2026-12-27-v0-outcomes/origins.md) and [responsibility map](../2026-12-27-v0-outcomes/components.md) distinguish introduced capabilities from repair traffic. The [200 earlier scenarios](../2026-12-27-v0-outcomes/README.md) yielded 28 local replays, 160 partial results, three differences, seven open and two deferred. [The subsequent repairs](../2026-12-27-v0-outcomes/follow-up.md) narrow gaps. They cannot change the historical sample. Repeat the same scenarios on the receiving host before rescoring.

- The [daily-use audit](../2026-12-27-v0-outcomes/daily-use.md) found no explicit Cloudflare or Tailscale requirement in the original 285 briefs. [Setup](../../../components/project-setup/src/access.ts) now distinguishes private access and webhook ingress. Disconnect each independently. Check that fallback polling leaves a visible ingress fault and that a reconnect honors revoked access.
- Compare the [original Build interactions](https://github.com/aiur-team/aiur/blob/92542918610cea651da3d95be3dd0def96254c2d/docs/research/2026-12-30-build-state/PARITY.md) at desktop and phone widths. Test a live refresh while reading older chat. [Nested dismissal](https://github.com/aiur-team/aiur/pull/10391) checks one interaction. [#10376](https://github.com/aiur-team/aiur/issues/10376) needs all 285 nodes and 383 directed dependencies, correct selection, saved links and access on the consuming page. A screenshot or a package-only demo cannot complete [#9906](https://github.com/aiur-team/aiur/issues/9906).
- Trace an interrupted checkout, paused decision, abandoned PR and late notification against the [same operator's goal](JOURNEY.md). Flag a missing operation separately from a site that never invokes it. Retire legacy transitions that consumed attempts without delivering anything.

## OGM baseline

| Observation | What it establishes | Next disproof to try |
| --- | --- | --- |
| [Eight development tickets](https://github.com/aiur-team/aiur/issues/10231#issuecomment-8204173317), two using the local adapter and six using the preview across 13 saved runs. Five PRs had merged when reported | Agents used the recommendations. OGM still did the writing and delivery. | Save the unassisted choice first. Count decisions actually changed, recovered duplicates and all manual relays. |
| [119 real plan steps](https://github.com/aiur-team/aiur/issues/10231#issuecomment-8216630675) retained order. 15 of 16 open prerequisites explained. Four incomplete lists hid eight outside prerequisites. | Replayed real rows. The complete synthetic case exposed four neutral notices. | Try an active plan with observed invocation. Preserve audience boundaries and count missing dependencies and additional reads. |
| [85 conversations](https://github.com/aiur-team/aiur/issues/10231#issuecomment-8236322013), 15,808 lines in order, 82 used the reader and three lacked a server generation. Each path took 392 reads. A later line cost 1–6 extra reads after full scrollback. | The old view preserved three outcomes. Inputs and pages were prepared outside the browser. | Open a real long thread, interrupt a page read, add a reply and revoke access. Measure the visible anchor and requests. |
| The [same comparison](https://github.com/aiur-team/aiur/issues/10231#issuecomment-8236322013) matched 43 running rows across 11 games with **zero new calls**. 433 reconstructed review rows yielded 426 distinct decisions. | Missing generation, grant and revision prevented the running reader. Seven exact repeats were removed in the reconstructed inbox. | Supply genuine host facts and observe the read. Use a real open decision and explicit rejection. Check refusal separately from an unavailable reader. |

**Design the comparison before selecting successes.** Pair changes by project, area, complexity, starting risk, runner pressure and review requirements. Capture the old plan before showing a read-only recommendation. Alternate which eligible item receives the recommendation. Keep all blocked, failed, abandoned and reverted items in the denominator. If exposure or matching is poor, report the cases without attributing causality.

For each attempt record the input revision, actual operation, version, caller, outcome, fallback, elapsed setup, ready time with spare capacity, queue waits, interventions, retries, rework, CI minutes and total tokens and spend through review. Distinguish an unknown charge from zero. Include tokens spent recreating listener scripts, polling status and rediscovering test commands. Match repeated work by purpose, compare a reused operation with a fresh one and count its maintenance cost too. Do not infer token savings from the number of scripts.

Report median, slowest tenth, sample size and uncertainty for time to verified change, merge and first playable build separately. Show unfinished ages. Record escaped faults, reversions and extra review rounds. Have two readers compare clarity, reuse, maintainability, unnecessary process and user experience against the same rubric. Keep disagreements and review time. Avoid collecting private prompts or workspace details.

**Installation cost.** The [pinned import study](https://github.com/aiur-team/aiur/blob/92542918610cea651da3d95be3dd0def96254c2d/docs/research/2026-12-30-build-state/OGM.md) observed three modules for one Build Order comparison. Measure archive and installed bytes, modules opened, emitted JS, deferred chunks and first-use latency independently. Test without unrelated interfaces, daemons or proof tools. A smaller bundle can have an unchanged install footprint.

## What Verify can claim

**Start with one meaningful claim for each public group, then add a second where it covers a distinct failure.** Prioritize ownership, admission, permissions, pause and evidence. Group names index results. The operation is the unit checked. Keep review of skill judgment explicit. Do not count it as a theorem.

| Evidence | Coverage and limit |
| --- | --- |
| [Executable reference](../../formal/INDEX.md) | 81 model routes plus three journeys. The [earlier evidence guide](https://github.com/aiur-team/aiur/blob/92542918610cea651da3d95be3dd0def96254c2d/docs/research/2026-12-30-build-state/EVIDENCE.md) reported 838 named checks and 3,957 component tests at its snapshot. Refresh changed models before attributing those results to another revision. |
| Selected comparisons | 14 comparisons exercised 3,524 cases across Merge, Review, Runner, Setup, Tickets and Voice. 2,724 cases concerned Setup. The deeper study adds Tests to this set. Work Claims belongs to Tickets. These seven groups have selected examples at the cited revisions. Other tests may exist. |
| [Revised proof study](../2026-12-25-component-proofs/CURRENT.md) | Lean proves specific decisions over arbitrary lists for Tests and Review under stated assumptions. TLC explored bounded Runner and Work Claims states. The four comparisons with TypeScript at [4f5b2206](https://github.com/aiur-team/aiur/tree/4f5b2206fefd2915fb7f19094a40344869971e2c) agreed in 2,423,249 cases. Separate controls challenged eight weakened Lean rules, twelve TLC scenarios and fifteen incorrect implementations. |
| Field evidence | A bounded model of a reservation cannot show whether a provider started a second process. Run [the interrupted start](JOURNEY.md#2-qualify-one-real-start-first) separately. Link the observer, revision, result and missing evidence. |

**Why refresh the reference?** The historical test judge disagreed on 3,660 cases after a disputed earlier attempt became material. The older claims importer also produced 311,618 disagreements because it dropped timing and authority data. The revised rule and corrected importer resolve these at the study pin. Preserve the old evidence as historical. Match implementation, assumptions, tool and adapter inputs before reuse. A later history decoder is outside the admission proof.

**Page first.** On the [Verify preview](https://github.com/aiur-team/aiur/pull/10333), show the assertion, starting assumptions, allowed states and excluded path beside the exact implementation. For example, after a lost response, highlight the held reservation and the barred second start. Label every edge as a model decision or observed action. Show a failed example. Use distinct labels for unit test, bounded exploration, theorem, code comparison and host result. Flag missing and stale inputs by default.

**Estimated effort, in engineering time.** Mapping and checking a first claim at 30–60 minutes per group would take 24–48 hours, plus 12–24 hours of independent review. At 2–6 hours apiece, adding a first executable comparison to all 41 groups outside the selected sample would cost 82–246 hours if each needed one. First inspect existing tests and omit inapplicable comparisons. Allow 1–3 days for a new deep proof of a small stable rule. A routine refresh may take 30–120 minutes. A semantic change can cost half a day to two days. These are estimates, independent of the Monday delivery forecast.

Keep a small stable core now. Log affected claims per specification change, proof edits, build minutes, counterexamples and actual defects found. Run comparisons on changed owners, measure cost and review deeper coverage after integration stabilizes. A green model that no longer represents the implementation should lose its current label immediately.
