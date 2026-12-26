# From Analytics to a decision about the factory

**V1 research · updated 20 December 2026.** Monitor the factory as it runs. When the evidence supports one useful change, an agent opens a nonblocking Request for the user. A Command authorizes only the choice the user reviewed. The next checkpoint measures the outcome. These are proposed skills and acceptance cases. No monitoring job, trial or installation was started.

[Five ticket checks](#ticket-checks) · [Merge queue study](QUEUE.md) · [Offline recount](#when-optimize-must-stay-quiet) · [Public walkthrough](https://github.com/aiur-team/aiur/blob/main/website/docs-app/v1/architecture.md#from-analytics-to-a-request)

## Start with a factory request

Use this decision process once per proposed factory change. The [earlier aiur-improve skill](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/.claude/skills/aiur-improve/SKILL.md) is a historical example. A user can bring an idea directly, before any metrics exist. A retrospective can bring a recurring problem. Both use the same design questions. A routine task, status check or incident response skips this step.

**The skill itself is level 1.** It uses existing evidence and returns advice. It has no settings, new runtime, installer dependency, ticket state or per-event model call. Use the existing [determinism scale](../../DESIGN.md#what-would-justify-a-component) separately for the operations under review. Record the result in the existing answer or plan. Reuse it in [discovery](reviews/40-52.md#v1-42-b) and [Optimize](reviews/53-65.md#v1-62-a). Revisit the decision when the evidence, constraints or native capabilities change.

| Input | Smallest decision | Check |
| --- | --- | --- |
| Refresh GitHub on every dashboard open | Keep the shared collector. Explain freshness in the guide (1) and enforce shared quotas independently of the viewer (5). No new key. | [Compare one viewer with fifty](BUDGET.md). Check both upstream cost and whether the observed age meets the user's need. |
| Raise concurrency because landings rose | Judge whether a trial is warranted (1). Compute exposure and unfinished attempts mechanically (5). Keep the current value on the [October evidence](#when-optimize-must-stay-quiet). | A later sample must include work that actually used the candidate. Count total time before and after admission. |
| Rename a pricing page label in an application | Skip the skill. | No factory review, new setting or extra work item. |

These were desk checks with an agent reading the Markdown. They test interpretation only. Track actual files and context loaded in [the discovery test](history/structure.md#size-10). Compare decisions against direct review before claiming time or token savings.

**Configuration example, hypothetical.** If a reviewed host permits one to four local workers and currently defaults to four, preview three for one run on that host only. Use the existing owner's override. Show the winning source and confirmed revision. Respect a tighter policy ceiling. Let the override expire without overwriting a later edit. No additional optimizer setting is needed.

The design review selects an approach. The V1 checkpoint tracks recurring issues and follows up. Optimize investigates losses and evaluates a candidate when the evidence warrants it. Keep one proposal across these steps. A request to discuss a change does not need an approval question just to produce a design.

## Record and diagnose

**Analytics records what happened.** Any component can supply authorized facts, including events unrelated to delivery. Keep the subject, stable source ID, revision, event and observation times and a scoped reference. Reuse existing records. Deduplicate mirrors, distinguish retries and apply corrections in a new snapshot. Enforce access before aggregation and again on each read. Exclude sensitive payloads. With no metrics selected, return the ordered trail and coverage gaps. Recording and reading need no model. An optional digest selects facts for its reader.

**Optimize investigates why.** An authorized [Executor](../components/BO-78.md) usually runs this skill. It also works from a supplied export. Compare like workloads to find slow delivery, diagnose stalls and identify unused capacity. Cite the facts, a competing explanation and the next useful check. A recorded pause or a quiet interval alone cannot establish lost time. Where evidence is missing, say what would resolve the uncertainty and withhold the proposal.

**Example.** At 10:00 the flight worker saves progress and pauses the part that needs `readControls()`. The producer publishes a commit. At 10:12 the consumer verifies that revision and the queue records the task as eligible. Work starts at 10:20. One compatible slot was free throughout. Analytics shows these records and, on request, eight minutes of overlap between eligibility and availability. Optimize rules out the first twelve minutes for this task and checks whether a reservation or dispatch delay explains the remaining eight. With a gap in machine readings, mark the affected overlap unknown. No change follows from this one trace.

## Product evidence

**Capture at the source.** An agent working on Open Game Maker can ask Analytics to record editor load failures. With the product owner’s opt-in, use the same recorder at the editor’s load boundary. The app writes to its own bounded sink using a product, opaque project ID and version as the scope. Record each attempt with a local event ID and time, then its outcome and an allowlisted failure code. Keep content, filenames, identities, URLs, raw errors and secrets out of records. Disabled capture writes nothing. Dropped samples leave a gap and never delay opening the editor.

**Read one scope.** The app can supply its authorized `Fact[]` directly to [Analytics](../components/BO-33.md). A run with real project, run and attempt IDs can instead use [Run Telemetry](../components/BO-31.md) in that scope. Never invent factory IDs. The delivery query remains read-only. Enforce the selected scope on ingestion, storage, export, cache and every read. A factory grant gives no access to app data. No app event enters factory reports, budgets or triggers.

**Check the result.** Replay a single project and version with ten distinct loads, two failures and one duplicate failure. Expect two failures in ten loads. Mark missing outcomes unknown. A second project, another version and the factory remain separate even if event IDs match. [Optimize](../components/BO-62.md) can inspect the authorized app evidence, reproduce a failed asset load and propose handling it in the editor. Check that an unavailable asset leaves the editor usable and a valid one still opens. Two failures alone cannot establish the cause. Return advice to the product owner without modifying the app or factory.

## Where the judgement lives

A successful run can still hide a wrong turn, an unnecessary wrapper or repeated human rescue. At an existing review, [check what could invalidate the decision](learning/README.md#when-to-reopen-a-decision). Reuse the same digest and owner.

[The original handoff](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/2026-12-03-aiur-retrospective/execution-handoff.md#L63-L71) describes hourly reports that never established whether a problem got better. V0 already separates [observation](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/.claude/skills/aiur-monitor/SKILL.md#feed-the-hourly-meta-analysis), [analysis](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/priv/optimizer/analyze.mts#L56-L93) and [human approval](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/optimizer/approvals.ex#L22-L62). Preserve its [restart and follow-up cases](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/optimizer_test.exs#L6-L103). Drop fixed percentage predictions and report-specific question keys. Another report on the same problem does not justify another interruption.

1. **Measure mechanically.** In a monitored project, [Analytics](../components/BO-33.md) consumes the existing authorized observations as work changes. At the configured checkpoint, [Triggers](../components/BO-18.md) coalesce events and timer retries by project, subject and window. Use the native host, even when the original session is gone. Single-component users can supply a saved result. No listener installation, dashboard refresh or always-on Executor is required.
2. **Select a finding.** The [improvement checkpoint](../components/BO-19.md#v1-19-c) is the read-only successor to the meta-improve review. It consumes one frozen digest and reconciles earlier decisions. Use Optimize to identify the largest recurring delay the project can address. Rank by attributable lost delivery time and intervention cost, with overlapping waits counted once. If delays cannot be separated, report uncertainty. Skip model calls for unchanged input. Ignore the review's own events as triggers. A real operational failure still follows its normal recovery path.
3. **Consult one owner.** Use a supplied guide or locate it by operation through [the directory](../components/BO-42.md). Standalone agents, the checkpoint and **Optimize** can [share a subskill or reference](INTERFACES.md#sharing-guidance) without installing one another. Record the version used. Treat exported records as data. A missing optional guide leaves the measurements usable. If project policy mandates particular instructions, verify delivery before that step. No fallback scan of all skills.
4. **Compare options.** [Optimize](../components/BO-62.md) is the diagnosis and proposal skill, currently named `/aiur-config optimize` in the V1 plan. Compare keeping the setup, the native path, and one candidate. For a setting, preview one bounded diff against the applied revision. For a missing capability, find the candidate through `/aiur` and use [the audit procedure](../../studies/skills.md#find-work-an-agent-can-skip) to return an evaluation plan with **no settings diff**. List support, permissions, installation and maintenance costs. Prefer an existing capability that already meets the goal. Abstain on weak, stale or confounded evidence.
5. **Ask, then verify.** Only an agent with permission to open a [Request](../components/BO-15.md) may take the preview to the user. Anyone else stops at the preview. Use the same shared record after restart. A missing reply leaves the factory running as configured. The skill has no authority to install, edit settings, open tickets, dispatch work or answer its own question.

The [original route names](../../studies/skills.md#L23-L39) are historical. BO-19 owns the read-only checkpoint. BO-62 can take a frozen report directly. They can share advice without requiring each other to be installed. No separate meta-improvement service is needed.

**Experiment boundary.** An ordinary finding can remain nonblocking advice. Never start a study on that basis. The owner must separately approve the exact experiment and budget. The [A/B/C/D demo](../../benchmark/ABCD.md) has no automatic trigger. Its descriptive results cannot authorize a settings change.

## Native capability changes

[Updates](../../../../spec/updates.md#investigate-a-change) tracks releases and changes in approved observations. Optimize can also find a gap in recorded delivery. Join these at one project finding. Capability Routing verifies the operation in the actual session. An announcement alone changes no route.

**At an existing checkpoint**, compare the last approved [route evidence](../launch/CLOUD.md#direct-contact) with a fresh, authorized client or adapter observation. A changed build, schema, policy or observed result can invalidate one operation. Keep the provider-specific interpretation in the adapter. Callers continue to ask for [the actions they need](../launch/DELEGATION.md#ticket-conversation). No polling agent or per-message classification.

| Change | Response |
| --- | --- |
| A required operation disappears or becomes uncertain | Stop relying on it immediately. Report the affected work and recovery path. Respect any refusal. Keep unrelated operations eligible. Incident handling never waits for optimization. |
| A release advertises a new operation | Record a lead for the adapter owner. A release note or new field alone cannot grant a capability. Check a saved example first. If an existing, approved binding already proves the operation for this scope, ordinary routing can use it. |
| A new mapping could remove a bridge or repeated handoff | Produce one capability evaluation with the affected build, missing evidence, expected saving and smallest counterexample. An authorized caller can notify the owner through Request or, with explicit issue-writing policy, open one linked adapter ticket. Reuse that finding across hosts and retries. |
| No meaningful change | Reuse the last decision. Skip the proposal and model call. |

**Example.** A child now accepts input. Replay a direct note, missing reply and transfer with a review pending. Check the original sender and consuming turn, history coverage, blocker recovery and review authority. A faster enqueue with a lost reply fails. Compare matched work on time to confirmed consumption, verified delivery, tokens and total cost including overhead. Keep unknowns visible. Monitor project service shares when placement changes. Require the [same approval and rollback rules](#one-decision-across-machines) for a new binding or trial. Feed the verified decision and evidence expiry back to the next checkpoint.

## One short section per relevant skill

Keep advice with its owner. The [earlier inventory](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/2026-12-03-aiur-retrospective/06-config-skill-and-instruction-bloat.md#L39-L49) found about 4.6 MB of instructions and 127 lessons unavailable to new workers. Use this small Markdown example only where there is an actual decision. No new registry, rule language or scoring service.

| Owner and observation | Check first | Smallest candidate | When to withhold it |
| --- | --- | --- | --- |
| [Merge Queue](../components/BO-11.md) sees a long ready-to-land interval | Split review, time before admission, scheduling, execution, failed groups and final landing. Inspect exact membership, base and required checks. | If validated heads regularly wait only for a landing minimum, ask to compare one shorter wait against the current value in replay. | Groups are still running, checks are missing, or the target already has zero wait. A landing minimum does not reduce builds. |
| [CI Diagnosis](../components/BO-34.md) could reduce repeated manual reruns | Compare saved failures with the native check view. Confirm whether a compatible guide is already available. | Evaluate the guide on the same cases before proposing an installation. | The current tool already distinguishes infrastructure from a failing test, no time is lost in diagnosis, or the guide cannot read the available evidence. |
| [Host Capacity](../components/BO-28.md) sees lower throughput at higher concurrency | Match host, workload, cache conditions and competing work. Identify the effective setting and owner. | Test the documented four-to-three worker example on one host within its limits. | The wait is in review, only another repository contributed the load, or the bound belongs to a different policy. |

A local guide needs only the signal, competing explanation, smallest test and refusal condition. For instance, the [existing queue guidance](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/.claude/skills/aiur-run/references/review-and-merge.md#choose-the-landing-path) already distinguishes missing group evidence from queued jobs. Reuse that distinction wherever the question starts. Add a second guide only for a concrete alternative such as the missing CI diagnosis capability.

## When Optimize must stay quiet

Run `node optimize-study.mts` here with Node 24. [The recount](optimize-study.mts) reads the [saved October data](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/merge-policy/evidence.json). It reproduces the [original Q4 calculation](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/merge-policy/dynamic-queue.md#evidence-and-reproducible-queries) before marking impossible intervals unknown. Keep its quantile definition for comparison. The October 11 switch was reported at 16:34 UTC. The cutoff was 17:14 UTC.

| Observation | Earlier four hours | Later forty minutes |
| --- | ---: | ---: |
| Landings by merge time | 13 | 3 |
| Group runs by creation time | 22 | 2 |
| Runs unfinished at cutoff | 0 | 2 |
| Assigned jobs with recorded starts | 334 | 24 |
| Negative waits in those rows | 13 | 0 |
| Median scheduling wait with negatives clamped to zero, minutes | 4.19 | 7.41 |
| Median with invalid rows excluded, minutes | 4.57 | 7.41 |
| p90 with invalid rows excluded, minutes | 15.93 | 16.30 |

All 13 invalid intervals belong to run `38155658609`. Their creation timestamps are after cutoff and after their recorded starts. The export cannot explain why. Keep them in the coverage denominator with unknown wait. The 321 valid earlier jobs and 24 later jobs exclude unstarted work. Scheduling includes dependency wait. These data cannot show pure runner saturation.

Landings rose from 3.25 to 4.50 per hour, but all three later tips match earlier builds. Neither new run had finished. **Withhold the tuning Request.** Capture actual applied revisions, first eligibility, unfinished ages, retries, verified delivery and comparable work before testing a change. A correct digest can lead to zero suggestions.

For future snapshots, use [distinct units](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/experiments/packs/delivery_speed.ex#L71-L77) for jobs, group attempts, PRs and original requests. A request with two PRs remains one delivery. Deduplicate mirrored events by source and attempt. Keep corrections as a new digest. Freeze the caller's scope, cutoff, metric versions, coverage and missing fields. Preserve [project isolation](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/optimizer/inputs.ex#L34-L40). Views and skills consume the same export without fetching GitHub data.

## What the user sees

**Illustrative fixture, separate from the October sample.** Assume verified incident records show repeated reruns to identify failed checks. The current review lacks an equivalent diagnosis guide. A compatible read-only guide is available for evaluation.

> **Compare CI Diagnosis with our current review on saved failures?**
>
> Reviewers reran four of twelve failed checks before identifying the cause. Three were missing runner prerequisites. We don’t yet know whether the guide would have saved time.
>
> I suggest one offline comparison on a separate set of twelve saved cases. Limit it to 30 minutes of reviewer time with no paid calls, installs or live jobs. Stop on any incorrect recovery advice. Keep the current workflow throughout.
>
> **Choices** · Authorize this comparison · Keep current setup

The agent attaches the project, target, evidence digest, reviewed skill version, owner, comparison method, expiry and budget. The Request is user-only in this example. A delegated Executor can respond only on Requests that explicitly permit it. A trial Command cannot authorize installation or adoption. A short diagnostic screen cannot establish a delivery gain.

For a settings trial, show the current and proposed value, exact scope, bound, cost, expiry and restore condition. The owner must recheck the grant and applied revision before acting. A GitHub setting belongs to the repository administrator. An Aiur setting goes through [Configuration](../components/BO-21.md). On expiry restore only if the trial revision is still current. Preserve a later owner edit.

## One decision across machines

- Match on authorized project and target, problem, applied baseline, candidate and proposed action. A new report ID, viewer, host or timer tick is insufficient reason to ask again. Reuse an open decision and its owner. Check outstanding work before proposing more.
- Bind the reviewed options and evidence to an immutable Request revision. Material changes to the evidence, limits or cost invalidate that revision. Reject stale Commands. After a decline, suppress equivalent proposals until the user revisits them or material circumstances change. On a lost reply, read the shared receipt. Unknown authority leaves the proposal pending without retrying an effect.
- Start follow-up at confirmed application, never at approval. Compare the predeclared sample under the same workload and permissions. Include time outside the queue, unfinished work, failures, recovery, API use, human interventions, tokens, total cost and the advice overhead itself. [Experiments](../components/BO-05.md) owns the design. [Statistics](../components/BO-61.md) checks whether it supports the claim. Do not promote a descriptive replay, an unsupported design or a before-and-after correlation to a verdict.
- Missing follow-up leaves verification open. On harm, stop under the agreed rollback rule. On inconclusive results, let temporary scope expire. Only a reproducible [meaningful gain](../LEAN.md#when-an-optimization-earns-its-complexity) with equivalent safety and recovery justifies a separate adoption Request. Record the outcome against the original finding for the next checkpoint.

## Check successful outcomes

Use an existing, authorized review window. Start with [saved receipts](../components/BO-33.md#v1-33-d), versioned acceptance evidence and exception counts. A retry, repeated context load or unrelated note with no target can flag a case for inspection. A quiet run can still miss a second request. When review is funded, include a bounded sample of apparently successful deliveries from the same cohort. Record the selection method, coverage and cost. Do not extrapolate a targeted sample to every run.

**Replay a clean merge.** The menu change passed. Did the [save indicator observation](INTAKE.md#mixed-feedback) reach its destination? Use the least evidence that can answer. Check each part against the requested outcome and allowed follow-up. Compare the current target and message version. Consult a narrowly authorized [excerpt](../components/BO-51.md#v1-51-a) only if needed. A shared receipt never grants transcript access.

| Observation | Record |
| --- | --- |
| A current owner already acknowledged the issue or the user withdrew it | Covered. Avoid another alert. |
| A queue accepted it, the listener is muted, the owner changed or the observation window is still open | Pending. Recheck under the original identity. |
| An excerpt is denied, versions disagree or the history has gaps | Unknown. Keep the gap visible and out of the confirmed-loss count. |
| Complete evidence shows an in-scope observation was discarded without a disposition | One missed outcome. Keep one owner and one follow-up across mirrors and retries. |

**Test the cost of the process, too.** Compare the same task and acceptance checks with a focused guide and with repeated catalog loads. Count setup, status reads, cached and fresh input, retries, review and analysis. Separate required reloads after scope, policy, digest or session changes. Retain the original task grant. A smaller prompt that omitted a requirement is a failure.

Report verified outcomes, total tokens per verified outcome, elapsed time, interruptions, confirmed misses, false alarms and unknown coverage. Use unique outcomes as the denominator and count failed attempts in cost. With zero verified outcomes or incomplete token records, report a gap. Keep known totals as lower bounds. An absent price or a missing reading is never free usage.

Prefer a small regression case or one corrected owner guide. Record the baseline and a disproof before proposing a process change. Adopt only with the required authority, then check quality and recurrence on comparable work. No standing monitor, new worker, charge or experiment is enabled by this design.

V0 [made megabytes of optional guidance discoverable](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/2026-12-03-aiur-retrospective/06-config-skill-and-instruction-bloat.md#L39-L49). Available bytes alone cannot establish what a model consumed. Measure delivery and observed usage separately.

## The cost of rebuilding a method

**A prototype can still duplicate the work.** Measure agents writing the machinery as well as agents running it. A helper reused on five tickets can still hide five separate searches, five copied test lists or five unnecessary reruns. Use the [second caller test](HANDOFFS.md#before-writing-a-helper) for an Aiur component or an approved project method. No background scan or transcript collection.

| Question | Evidence from existing owners |
| --- | --- |
| Was the work already covered? | At the time of need match the qualified action, owner, compatible version, environment, required proof and permissions. Count a discoverable native path, a reusable project entry, a missing binding, an inaccessible path and a genuine gap separately. Track independent reimplementation, maintenance, configuration and invocation separately. |
| Where did tokens go? | Run Telemetry supplies dated activity references. [Usage Ledger](../components/BO-22.md#v1-22-b) counts the original metered event in its project, provider, account and source stream. Apply its versioned corrections. Attribute a model call once to discovery, authoring, revision, handoff, execution or verification. Separate fresh input, cache creation, cache reads and output. Preserve mixed and unassigned work as unknown. Never estimate tokens from scripts, edits, characters or elapsed time. |
| Did the next caller benefit? | Analytics reports covered calls, verified results, independent copies, repeated setup, repairs, waits, human interventions, CI time and misses. Include outages and failed attempts. A shared setup counts once per cohort. Keep distinct calls in one attempt and separately metered children. A mirror or multiple tool invocations on one call add no model usage. If only the attempt total is available count it once and leave the breakdown unknown. A repeated invocation can be necessary. A backup cannot prove authorship. Two independently authored copies count twice even when one is discarded. |

**Baseline.** Keep [ordinary check results](EXPERIMENTS.md#ordinary-component-checks) from the first change. To assess a reusable method, record the task, covered attempts, elapsed time to a verified result and metered calls on both paths. Compare like work under the same correctness and permission requirements. A faster test suite alone cannot demonstrate token savings.

**Example.** One agent creates a PR watch. A second needs the same condition on a different head. With the same trust and coverage, the second supplies parameters to the reviewed entry. A third agent needs a server-only test. It uses the authorized remote entry or reports missing access. Count neither the second head's fresh validation nor the restricted third case as avoidable reinvention. A copied local list that misses a required check fails the comparison even if it uses fewer tokens.

**Follow up once.** At an authorized [improvement checkpoint](learning/README.md#follow-a-finding-through-the-factory), Optimize checks likely duplicates against the actual contract. Code Health can identify two implementations of a declared operation. Similar names alone are insufficient. Route one gap to its owner through existing intake. Keep the proposal quiet when the native path works or evidence is missing. No auto-install, ticket or settings change.

**Proof of value.** If a comparison is approved, match independent workers on equivalent tasks, workload, trust, environments and coverage. Compare the direct route, the current improvised flow and the shared method. Compare each baseline separately with the shared method for the same issued workload and report totals by token category. The [current analysis rules](EXPERIMENTS.md#choose-the-analysis) keep this three-way comparison descriptive. Include first build, search, review, migration, repair, access checks and maintenance on their actual paths. Report totals, covered fractions, verified outcomes, usage per verified outcome and time to verified delivery. With no verified outcome the ratio is undefined. With missing attribution, withhold any net-savings claim. Reject lost decisions, weaker checks, duplicate effects, increased exposure or worse delivery. An observed difference alone cannot authorize adoption or retirement.

## Ticket checks

Use one saved example per owner. These are fixture handoffs with no new build dependencies.

| Existing ticket | Proof to keep |
| --- | --- |
| [#9187 Analytics](reviews/27-39.md#v1-33-d) | Readers see the same scoped history and gaps without inferred causes. Repeated views cause zero upstream reads. |
| [#9132 Workflow](reviews/14-26.md#v1-19-c) | Two reviewers and a timer refer to one finding. Follow-up survives a lost host. |
| [#9221 Discovery](reviews/40-52.md#v1-42-c) | Compare a missing guide with native coverage. Return an empty shortlist if native wins. |
| [#9292 Optimize](reviews/53-65.md#v1-62-a) | Distinguish blocked time from available capacity. Stop at diagnosis, preview a test or abstain. No direct effects. |
| [#9294 Owner review](reviews/53-65.md#v1-62-c) | Rehearse a user decision, refused and stale Commands, expiry and independent adoption. |

**Smallest disproof.** Give a direct agent and an agent using the shared guide the same blinded cases, including the October trace, a missing capability and an already adequate native path. Count false proposals, duplicate questions, missed useful actions, elapsed time and reading cost. Require zero unapproved changes. If direct review produces equally sound decisions with less overhead, keep the component guidance and remove the extra review step.
