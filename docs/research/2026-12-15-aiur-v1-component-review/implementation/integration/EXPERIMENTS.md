# Compare a product change or a change to the factory

**Proposed V1 guide.** Use `/aiur-experiment compare` to choose a meaningful measure and plan a comparison. `aiur experiment plan` previews it. Start with authorized, saved records. The examples below are synthetic.

[Analytics](../components/BO-33.md) records facts. [Optimize](OPTIMIZE.md) investigates a problem and can suggest a change. [Experiments](../components/BO-05.md) defines the metric and study, matches outcomes to assignments and compares the results. [Experiment Statistics](../components/BO-61.md) checks supported samples and quantifies uncertainty. Each can take supplied evidence independently.

## Ordinary component checks

The [local test runner](https://github.com/aiur-team/aiur/blob/v1/CONTRIBUTING.md#measure-a-change) records each attempt before a study exists. One bounded [reader](https://github.com/aiur-team/aiur/blob/v1/components/group-delivery/src/checks.ts) uses [Run Telemetry](../components/BO-31.md) to identify replayed records and [Analytics](../components/BO-33.md) to report a frozen scope. It reads one trusted log at a time without uploading it.

| Evidence | Meaning |
| --- | --- |
| `component-checks/wall` v1 | Elapsed ms from Node’s test runner for one invocation, including concurrent tests. Excludes repository checks and time waiting in CI. |
| `component-checks/file` v1 | Elapsed ms reported by each test file. Report the observed mean and the timed and selected file counts. A missing file remains eligible. |
| Identity | Tested commit, hosted base and head, attempt, runner and per-file fingerprints, Node, platform, available parallelism and declared cache state. Compare a single unchanged file separately from a changing suite. |
| Guard | All selected checks pass at a clean, unchanged revision. Keep failures, unavailable managers, incomplete runs and reruns. A green job with skipped coverage cannot establish a speedup. |
| Limits | Test file hashes exclude imported helpers and data such as the build graph. Record those inputs separately. Verify comparable hardware, load and cache state. Keep both exports beyond CI retention. These timings alone cannot establish causation. |

### Timing targets

A [local timing check](https://github.com/aiur-team/aiur/blob/v1/CONTRIBUTING.md#check-a-timing-target) answers a narrow question about an ordinary test workload. It starts no study. Before editing, bind the metric, minimum reduction, cutoff, exact baseline evidence and all-pass requirement. Use 2–24 sequential observations per revision. Prefer at least four. Baselines must fit in the same time window immediately before the goal. Keep at least as many candidate runs, including extra attempts. Each candidate records a digest of the same goal before starting.

| Result | Interpretation |
| --- | --- |
| Met | The slowest candidate meets the target against the fastest baseline. |
| Missed | Even the fastest candidate misses against the slowest baseline. |
| Inconclusive | Results overlap the target, or identity, timing or correctness evidence is incomplete. |

With 100 and 110 ms baselines, 80 and 90 ms meet a 10% target. A 70 and 110 ms pair is inconclusive. Do not drop the slow run. An unchanged file may be assessed separately when other tests change. All previous files must still pass at least as many tests. Report contention, changed fixtures and any earlier failures. File-level measurements cannot establish an improvement for the full suite.

A digest detects drift within the supplied records. Host identity, omitted local runs and when editing began remain unverified. For important decisions, repeat on the old revision afterward to check for changing load. When editing the reader, compare from the trusted old revision. No result authorizes rollout. Use the study design below to investigate causes or estimate uncertainty.

## Freeze a study

The skill chooses the question, baseline, metric, observation points and smallest improvement worth acting on. Check whether existing records can answer it. Report missing evidence before proposing collection. Label prior knowledge of outcomes and any later changes. Reviewing history cannot establish a blind registration.

Code binds the following choices to the study digest before assignment. Keep these in the worksheet, alongside the existing [summary inputs](../components/BO-05.md#interfaces).

| Choice | Freeze |
| --- | --- |
| Population | Product or factory scope, project, versions, eligibility, exclusions and reasons, unit of assignment and unit of analysis. |
| Comparison | Control and candidate, assignment method, seed, pairing or strata, matching criteria, expected builds and evidence of actual exposure. |
| Measurement | Versioned metric, numerator, denominator, units, direction, minimum useful effect, start event, success, failure, timeout and missing outcome. |
| Timing and limits | Observation windows, equal follow-up, cutoff, planned sample size, total time and cost limits, quality guardrails, failure budget and stop rule. |
| Analysis | Effect and units, estimator, uncertainty method, confidence level, primary comparisons, significance threshold (alpha) and correction. Mark inference inapplicable for descriptive studies. |

Check input revisions on import and replay. A changed definition needs a new digest. Preserve the original and record why it changed. Reconcile every issued unit once, including missing reports. Keep actual exposure separate from assignment. Never convert an unissued plan into an observation or a missing cost into zero.

## Editor load failures

**Question.** Did a change to Open Game Maker reduce editor load failures? Compare authorized records for the same project and two identified builds. Check that both versions counted starts before initialization, covered the same devices and workloads and allowed the same time to finish.

**When records are missing.** A log emitted only after the editor opens misses the failures of interest. With separate permission to change the product and collect this metric, install a narrow [Analytics](../components/BO-33.md) hook in the launcher before loading the editor. Record an opaque attempt ID, product, project, version and start time. Join the ready signal, failure code or observed timeout from outside the editor. Use an approved local sink, bounded retention and no private content. Replaying an event keeps its ID. A deliberate retry gets its own ID. Keep app records out of factory reports. Without permission, report the gap and stop.

**Denominator.** Count every eligible start, including an immediate crash. Count explicit failures and confirmed timeouts by the fixed deadline in the numerator. A missing outcome remains unknown. If starts themselves are missing, withhold the rate. Do not reconstruct an old baseline from successful opens. Collect comparable windows only under the approved plan.

**Example.** Two failures in ten starts before and one in ten after give a decrease of ten percentage points. The observed change alone cannot identify the cause. If one further outcome in the second group is unknown, the failure rate there could be 10% to 20%. That range reflects missing data. It is separate from sampling uncertainty.

## Factory delivery

Compare fresh and prewarmed checkouts on the same tasks, base, verifier and deadline. Time from assignment through setup to verified delivery. Report verified completions per issued assignment, elapsed time, retries, cost and missing evidence. A fallback still belongs to its assigned arm. Flag the actual build or missing exposure proof. One pass, a timeout and an absent report give one verified completion in three. Preserve elapsed follow-up for unfinished work.

These repeated tasks form pairs. Report paired differences where both observations exist and list incomplete pairs. A new build, changed acceptance check or different cache policy cannot silently replace the approved conditions.

## Choose the analysis

- **History or unsupported designs.** Compare like windows descriptively. Show sample sizes, effects, gaps and plausible confounders. Before/after windows do not create randomized assignments. Keep paired, clustered, repeated-unit and multi-arm evidence descriptive under the current contract. No independent-group p-value, interval or causal verdict. Multiple loads from one project can be related.
- **Two independent groups.** Use `/aiur-experiment statistics` only for a supported frozen design with distinct units and the complete comparison family. Check assignment balance, coverage and exposure first. [Experiment Statistics](../components/BO-61.md) owns one offline TypeScript calculation. For binary outcomes check candidate minus baseline proportions, the Newcombe interval and Fisher’s exact test against independently calculated values before enabling each method. For elapsed time with unfinished units use supported survival methods and preserve censoring. Report an unavailable estimate if required follow-up is missing or the estimator is disputed.
- **Report the evidence.** Show counts, the effect in its units and the interval with its confidence level. Use the registered alpha and Holm adjustment for the primary family. Keep interim looks descriptive. Suppress unsupported statistics and give the reason. An inconclusive result cannot establish equivalence. Do not switch metrics, exclusions or methods after seeing the outcome to obtain a win.

## Approval and stopping

A preview, saved report or suggested fix grants no permission to run a trial, collect more data or roll out a change. Obtain separate owner approval for the exact study and budget, even for a free pilot. Recheck scope, remaining budget and authorization before any new assignment. Stop on revocation, a missed safety limit, uncertain spending or the frozen stop rule. Preserve pending charges and all observations. The [four-way demo](../../benchmark/ABCD.md) stays on hold until its owner signs off on the exact frozen card and limit. Its comparison remains descriptive.
