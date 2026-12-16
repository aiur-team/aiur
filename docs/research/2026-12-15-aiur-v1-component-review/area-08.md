# Analytics & experiments

[Review instructions](README.md) · [Common checks](DESIGN.md#common-checks) · [Registry map](REGISTRY.md)

These are draft boundaries. Evidence describes the cited revision. The checks are proposals for future verification.

- [BO-05 · Experiments](area-08.md#bo-05)
- [BO-33 · Analytics](area-08.md#bo-33)
- [BO-61 · Experiment Statistics](area-08.md#bo-61)
- [BO-62 · Configuration Optimizer](area-08.md#bo-62)

## BO-05

**Experiments** · `group-experiments` · `/aiur-experiment compare` · Wave 1 · Impact rank 8

Compare a change with its baseline, try different builds or evaluate a canary. Keep the question, evidence and decision together.

**Integration prerequisites**  —
**Direct dependents**  [BO-62](area-08.md#bo-62)

Start with a saved baseline from the direct agent workflow. Then compare before and after a release, isolated builds or a canary. Link optional rollout evidence as it becomes available. Keep the first comparison independent.

**Why group these capabilities**  One experiment record links the hypothesis, selected measures, dependencies, variants, actual exposure and decision. Direct-agent benchmarks and voice comparisons use that same record. A separate viewer can open it offline.

Start from saved observations without Analytics or a running factory. Optional integrations capture a baseline, build variants, assign eligible work and verify live versions. Release Manager alone controls deployment. Experiment Statistics remains independently usable.

**Example**  Compare cold setup with a warmed checkout and a warmed build. Reuse the same base revision. Check whether more requests finish on time without raising failure rates.

**Judgment and code** · 3/5 · Shared

- **Agent**  Choose a representative direct-agent baseline, define equivalent success and explain confounding factors before interpreting a result.
- **Code**  Pin definitions, evidence, assignments, actual builds and stop rules. Make each trial reproducible. Count failures and keep missing outcomes unknown.
- **Proposed change**  Assign benchmark design and qualitative interpretation to the skill and reuse Experiment Statistics for quantitative analysis.
- **Native alternative**  Use provider evaluations for comparable trials. Retain independent evidence across providers and an unchanged direct-agent control.
- **MCP**  Offer a bounded read of one study revision, its coverage and decision. Starting trials and changing rollout require separate authority.
- **Risk**  Missing observations can be mistaken for success or zero cost.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/experiments/evaluator.ex#L51-L69)**  The evaluator marks missing metric definitions unavailable when processing observations from a built-in metric pack.

**Review checks**

- Reproduce an inconclusive study from saved evidence. Test single-change and randomized comparisons, shared prerequisites, stable assignment, mixed versions, multiple comparisons, interrupted rollout and explicit rollback. Verify guardrails before any recommendation.
- Replay the incomplete #8716 analysis. Refuse a winner when the baseline and comparison disagree on inputs or a candidate skipped a required test. Verify the same answer without a daemon.
- Capture a direct baseline before the first trial. Keep historical reports separate from the control group. Compare Aiur and OGM independently, include failed and unfinished requests and separate operator wait from worker delay.
- Start with offline before/after and matched trials. Then test multi-build assignment and canary evidence via optional adapters. Replay study #8716 without live access. Return inconclusive with reasons.
- Use identical fresh starts and hidden checks for the two BO-05.1 specimens. Report time, token coverage, failed builds and human help against direct execution. Record the chosen patch and downstream replay or explain why none was adopted.

### BO-05.1 · Factory trial

[Compare the four documented implementations and read the proposed 30-run protocol](FACTORIES.md). The [worksheet](trial.json) is blank.

### Experiment Manager · `experiment-manager`

Define a change, its success measure and the evidence needed to judge it.

Freeze a change hypothesis, unit, outcomes and stop rules. Import historical windows or compare multiple builds with a control. Record the version that actually served each unit, flag missing evidence and link a reviewable decision. Reopen the study after a restart without rerunning work.

**Earlier evidence**  The daemon already journals experiments, freezes evidence, assigns observed cohorts and tracks feature, version and release changes. Assigning future work to candidate builds is a separate proposal.

**Example**  Test whether prewarming speeds up the first useful action on a fresh checkout.

**Check**  Compare with a checked calculation on a frozen sample. Include missing data, uncertainty and time to a usable answer.

**Skill guidance**  Freeze the comparison, workload and stopping criteria before running trials.

C9 Events & Experiments · Experiments A/B testing A/B/n before after variants canary control rollout baseline feature release · Registry [experiments](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/experiments.json)

[Existing experiment state](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/website/docs-app/concepts/experiments.md#L19-L37) · [Build Order integration](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/website/docs-app/concepts/build-orders.md#L458) · [Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/concepts/experiments.md) · [aiur-experiment](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/skills.md#agent-workspace-skills)

### Direct Agent Benchmark · `direct-agent-benchmark`

Time the same task with and without a component, through verified completion.

Let the selected agent use its ordinary tools and parallel workers in the control group. Change one component at a time. Hold the starting revision, effort, budgets, tests and review standard fixed. Include discovery, setup, retries, waiting and human handoffs. Repeat on the composed workflow to catch delays between tools.

**Earlier evidence**  The experiment tools and run logs supply useful measurements. No matched result establishes a speed advantage in this review. Continuous comparisons are proposed.

**Example**  Compare time to the last accepted merge for the same independent tasks using native background agents and the Aiur ticket workflow.

**Check**  Use a fixed, labeled timing dataset. Compare time to the correct recommendation with a direct agent analysis. Count missed failures, uncertainty errors and false wins.

**Skill guidance**  Define the outcome first. Pair comparable runs and report confidence, failures, time, cost and the direct fallback.

C9 Events & Experiments · baseline continuous benchmarks do no harm north star speed latency overhead parity direct Claude Codex · No direct registry match

[Ticket metrics](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/concepts/experiments.md#L351-L397) · [Offline statistics](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/experiment-statistics.md#L23-L42) · [Driver ledger](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/nuc-findings/codex-driver-runs.md#L6-L32)

### Voice Comparison · `voice-comparison`

Compare two voice providers on the same material and save the listener’s ratings.

Choose a small set of prompts, specify both providers and set a trial limit. The tool pairs each response with its counterpart and saves ratings alongside the settings used. Reviewers can revisit individual clips to explain a preference or investigate an outlier.

**Earlier evidence**  The in-app voice conversation component includes this evaluation.

**Example**  Compare how two voices pronounce character names in the same ten lines.

**Check**  Verify intended device, transcript or action. Include reconnection, recognition errors and time to correction.

**Skill guidance**  Identify provider capabilities and test supported recording, playback and cancellation behavior.

C11 Surfaces · Voice · Registry [voice-conversation](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/voice-conversation.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/voice-conversation.json)

### Experiment Viewer · `experiment-viewer`

Inspect an experiment’s baseline, results and supporting evidence side by side.

Move from a selected report to a draft study. Inspect eligible and unfinished work, assigned and observed builds, uncertainty and confounders. Read results from an exported bundle. Open a review in Request when a decision is needed. Keep writes separately authorized.

**Earlier evidence**  The current LiveView describes itself as a read-only index and evidence shell.

**Example**  Inspect a faster median alongside a worse completion rate. Open the missed requests before deciding whether to continue.

**Check**  Give each path the same user task and data. Include integration time, keyboard access, correctness and time to task completion.

**Skill guidance**  Show each comparison with its controls, unfinished trials and uncertainty.

C11 Surfaces · Dashboard (web shell, web kit, dashboard UI) · Registry [experiments-page](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/experiments-page.json)

[Read-only view](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur_web/live/experiments_live.ex#L1-L11) · [Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/guide/gui.md#read-an-experiment) · [aiur-experiment](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/skills.md#agent-workspace-skills)

[Back to build order](README.md#build-order)

---

## BO-33

**Analytics** · `group-delivery` · `/aiur-analytics` · Wave 3 · Impact rank 37

Ask where work stalled, how often a failure recurs or what changed. Combine measurements from selected components.

**Integration prerequisites**  [BO-31](area-09.md#bo-31), [BO-07](area-13.md#bo-07)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Query selected metric definitions once across interfaces. Start with time to verified delivery and work that stopped progressing. Turn a scoped result into a reproducible study input.

**Why group these capabilities**  Delivery Analytics becomes the first report in a shared query tool. Each component can offer its own measures. Dashboard, CLI, TUI, MCP, experiments and standalone apps can read the same result.

Open a file or supply a scoped reader. Compute each measure with its owner’s definition. Analytics handles selection, grouping, coverage and export. The component still runs alone with collection disabled. Keep /aiur-delivery-report as a shortcut.

**Example**  See how many requests missed their deadline on one gateway. Inspect their wait times and freeze that exact selection to compare a change.

**Judgment and code** · 3/5 · Shared

- **Agent**  Explain which delays deserve investigation, cite the relevant intervals and distinguish likely causes from demonstrated ones.
- **Code**  Resolve versioned definitions and compute elapsed time, distinct counts, retries and wait categories once from deduplicated evidence with explicit gaps. Return the same answer to every caller.
- **Proposed change**  Keep calculations reusable offline. Let a skill write the narrative only when requested, using existing triggers for periodic delivery.
- **Native alternative**  Let an agent explain bottlenecks from saved timings. Retire custom reports when the direct analysis reproduces the same intervals and counts.
- **MCP**  Expose a bounded, read-only measurement query with coverage and scope. Financial data and raw evidence need separate access.
- **Risk**  Missing observations can be mistaken for success or zero cost.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/analytics/lib/analytics/reduce.py#L53-L84)**  The analytics reducer orders and deduplicates records, checks sequence gaps and returns warnings alongside source information.

**Review checks**

- Reconcile mirrored events, retries and corrected snapshots. Distinguish one request with two PRs from two finished requests. Recompute offline and compare across clients. Measure peak memory and time added to a run.
- Reconcile a saved sample across the command line, MCP and an embedded panel. Check that one mirrored event stays one and a corrected usage total replaces the old value.
- Compare matched Aiur and OGM cohorts. Include completion coverage, waiting with eligible work, operator interruptions and redelivery. Measure review decision to agent consumption separately from time to visible result.
- Reuse versioned metric packs across direct, CLI, TUI, Web API, SDK, MCP and dashboard reads. Compare answers, scope and permissions. No repeated collection. Preserve unknown samples.

### Delivery Analytics · `delivery-analytics`

Measure time from request to merge and see how much work is still open.

Choose a set of tickets and a date range, then supply issue and pull request history. Compare elapsed time, time on hold and the age of unfinished work. Include open tickets in the report so a handful of quick merges cannot hide a growing backlog.

**Earlier evidence**  The existing experiment pack defines 32 delivery metrics. Some lack inputs. The dashboard calculates separate headline numbers.

**Example**  Compare the median delivery time and oldest open ticket before and after a review change.

**Check**  Compare with a checked calculation on a frozen sample. Include missing data, uncertainty and time to a usable answer.

**Skill guidance**  Follow each original request through acceptance, including requests still open.

C9 Events & Experiments · Telemetry & projections /analytics metrics throughput performance bottleneck cross-component measurement /aiur-analytics · Registry [telemetry](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/telemetry.json), [experiments](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/experiments.json)

[Existing measures](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur/experiments/packs/delivery_speed.ex#L8-L47) · [KPI definitions](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur_web/operator_control_center/analytics/presenter.ex#L313-L359) · [Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/concepts/experiments.md#L352-L387)

### Run Efficiency · `run-efficiency`

Find where repeated attempts, idle workers and restarts cost a build time.

Trace a job across its attempts using saved run logs. Break the elapsed time into work, waiting and repeated steps, and point to the events behind each interval. Flag gaps where the logs cannot establish what the worker was doing.

**Earlier evidence**  Repository reports cover efficiency and Build Orders across runs.

**Example**  See how much time went into reinstalling the same dependencies after two restarts.

**Check**  Compare with a checked calculation on a frozen sample. Include missing data, uncertainty and time to a usable answer.

**Skill guidance**  Separate useful progress, retries and idle time within a run.

C9 Events & Experiments · Telemetry & projections · Registry [telemetry](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/telemetry.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/analytics/README.md#L70-L88)

### Capacity History · `capacity-history`

Replay past scheduling decisions to discover why available workers sat idle.

Match the queue at each point in time with the worker slots, provider limits and restrictions recorded then. Show which constraints prevented work from starting and when eligible work waited despite spare capacity. Keep missing observations visible in the timeline.

**Earlier evidence**  A historical capacity report exists alongside the live capacity query.

**Example**  Check whether the overnight queue stopped because of a quota reset or a busy host.

**Check**  Verify the result against the same timestamped provider data and limits. Count incorrect decisions and extra calls.

**Skill guidance**  Summarize measured capacity over a time window and flag gaps.

C9 Events & Experiments · Telemetry & projections · Registry [accounting](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/accounting.json), [telemetry](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/telemetry.json), [orchestration](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/orchestration.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/cli-operations.md)

### Daily Digest · `daily-digest`

Summarize a day’s progress, unresolved decisions and operator notes on one page.

Choose a project, a reporting day and the activity records to include. Group completed changes, stalled work and questions needing a response into a dated brief. Link each item to the underlying ticket or run so a reader can follow up quickly.

**Earlier evidence**  The registry lists a reporting client that compiles a PDF.

**Example**  Prepare a morning handoff covering overnight merges and two decisions still awaiting review.

**Check**  Compare with a checked calculation on a frozen sample. Include missing data, uncertainty and time to a usable answer.

**Skill guidance**  Turn the most recent evidence into a dated report with outstanding questions and sources.

C11 Surfaces · Registry [newsletter](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/newsletter.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/guide/newsletter.md) · [status-report](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/status-report/SKILL.md)

[Back to build order](README.md#build-order)

---

## BO-61

**Experiment Statistics** · `experiment-statistics` · `/aiur-experiment statistics` · Wave 1 · Impact rank 38

Compare two saved samples and see how large and reliable the difference is.

**Integration prerequisites**  —
**Direct dependents**  [BO-62](area-08.md#bo-62)

Compare two saved samples with uncertainty estimates. Avoid treating a small or noisy change as a reliable win.

Give the tool two fixed sets of observations and a measure to compare. It returns the sample sizes, estimated change and a range of plausible effects. Run the analysis offline so another person can reproduce it from the same files.

**Earlier evidence**  The registry lists a package. The docs describe an offline tool.

**Example**  Check whether five unusually slow builds explain an apparent drop in average startup time.

**Skill guidance**  Report effect estimates, sample counts and uncertainty for the supplied observations.

C9 Events & Experiments · Experiments · Registry [experiment-stats](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/experiment-stats.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/experiment-statistics.md) · [aiur-experiment](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/skills.md#agent-workspace-skills)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to supply the agreed metric and frozen samples, then explain the reported uncertainty.
- **Code**  Calculate estimates, sample sizes and uncertainty reproducibly, and compare the stored result against a fresh calculation.
- **Proposed change**  Retain the offline calculation and keep metric selection and conclusions outside its numerical implementation.
- **Native alternative**  Use a proven statistics library for the calculation. The agent may explain uncertainty but must reproduce the result from saved samples.
- **MCP**  Use the calculation library from a comparison operation. Avoid a general remote math wrapper.
- **Risk**  Missing observations can be mistaken for success or zero cost.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/analytics/lib/analytics/experiment_stats_cmd.py#L27-L48)**  The offline command compares recomputed and stored result bodies without rounding and excludes the generated timestamp.

**Review checks**

- Compare with a checked calculation on a frozen sample. Include missing data, uncertainty and time to a usable answer.
- Alter a stored estimate below display precision and verify a fresh calculation still detects the change.
- Reproduce the offline reference cases. Check censoring and preregistered comparisons against control with family correction. Reject unsupported multi-arm inference.

[Back to build order](README.md#build-order)

---

## BO-62

**Configuration Optimizer** · `configuration-optimizer` · `/aiur-config optimize` · Wave 3 · Impact rank 63

Use past results to suggest one settings change and a way to test it.

**Integration prerequisites**  [BO-05](area-08.md#bo-05), [BO-61](area-08.md#bo-61), [BO-21](area-13.md#bo-21)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Suggest a single reversible change with a comparison against baseline. Stop noisy or unverified recommendations from changing defaults.

Give the tool a configuration and the outcomes of recent runs. It proposes a bounded adjustment, links it to observed delays or failures and names the measure that should improve. The person responsible can inspect the evidence before applying anything. Submit a reversible proposal with a baseline, scope, expected effect and stop condition. Let the owner approve or reject it. Update only through the documented operation.

**Earlier evidence**  The app already proposes adjustments. Approval remains a separate action.

**Example**  Try a lower worker limit on a machine that repeatedly slows down during parallel builds.

**Skill guidance**  Review measured friction. Prefer simplification and propose a bounded change with an evaluation plan.

C9 Events & Experiments · Optimization loop · Registry [optimizer](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/optimizer.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/configuration-optimizer.md) · [meta-improve](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/meta-improve/SKILL.md)

**Judgment and code** · 3/5 · Shared

- **Agent**  Compare possible causes of a slowdown and propose one reversible settings change with a falsifiable prediction.
- **Code**  Validate evidence quality, configuration bounds and effort floors, then record the baseline and require approval before applying changes.
- **Proposed change**  Use a skill to suggest one change. Reuse Experiments for trials and Configuration for validation, preview and rollback.
- **Native alternative**  Let an agent propose one settings change. Retire custom recommendation logic if the direct proposal wins comparable trials under the same limits.
- **MCP**  Read measurements and recommend an experiment. A permanent settings change belongs to a separate approval.
- **Risk**  Missing observations can be mistaken for success or zero cost.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/priv/optimizer/analyze.mts#L56-L71)**  The optimizer filters recommendations by sample size and thresholds, then computes a proposed benefit from a fixed fraction.

**Review checks**

- Compare with a checked calculation on a frozen sample. Include missing data, uncertainty and time to a usable answer.
- Feed two outliers from a tiny sample and verify no speculative recommendation changes the active configuration.
- Consume a study verdict and suggest one bounded change. Confounded or insufficient evidence must never imply a settings update.

[Back to build order](README.md#build-order)
