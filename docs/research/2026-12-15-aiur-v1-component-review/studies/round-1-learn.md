[Study index](README.md) · Round 1 · 8 briefs · Research draft, 15 December 2026

# How will we know it helped?

**BO-05 Experiments leads this study.** Can the direct route finish sooner by skipping the required evidence? How will abandoned attempts count?

**Return one shared result.** A paired trial format shared by Aiur and OGM, including eligible starts, failures, verified outcomes, effort, time, spend and manual steps.

**Compare** · [Anthropic skill-creator](alternatives.md#creator) · [SWE-Skills-Bench](alternatives.md#swe) · [SkillsBench](alternatives.md#bench) · [Promptfoo](alternatives.md#evals)

The first method is primary. Other methods are checks. Peers share a question. Only the integration plan sets build prerequisites. The observations below describe the cited snapshots. The checks are proposed, and availability and performance remain unverified.

| Brief | Component | Lead method |
| --- | --- | --- |
| [BO-05](#bo-05) | Experiments | Measure against native |
| [BO-12](#bo-12) | Code Health | Test a skill first |
| [BO-31](#bo-31) | Run Telemetry | Settle interfaces |
| [BO-32](#bo-32) | Run Snapshots | Trace existing behavior |
| [BO-33](#bo-33) | Analytics | Trace existing behavior |
| [BO-61](#bo-61) | Experiment Statistics | Measure against native |
| [BO-62](#bo-62) | Configuration Optimizer | Measure against native |
| [BO-77](#bo-77) | Component Tests | Settle interfaces |

## BO-05

**Experiments** · Measure against native · Define fresh scope

Which matched baseline, success rule and stopping rule would let us reverse a slower change? Start with one direct delegation and one mediated run.

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/experiments/evaluator.ex#L51-L69) · The evaluator marks missing metric definitions unavailable when processing observations from a built-in metric pack.

**Failure to test** · Replay the incomplete #8716 analysis. Refuse a winner when the baseline and comparison disagree on inputs or a candidate skipped a required test. Verify the same answer without a daemon.

**Direct alternative** · Use provider evaluations for comparable trials. Retain independent evidence across providers and an unchanged direct-agent control.

**Peers** · [BO-01](round-1-run.md#bo-01), [BO-33](round-1-learn.md#bo-33), [BO-61](round-1-learn.md#bo-61)

**Compare** · [Anthropic skill-creator](alternatives.md#creator) · [SWE-Skills-Bench](alternatives.md#swe)

**Prior skills** · [meta-improve](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/meta-improve/SKILL.md)

## BO-12

**Code Health** · Test a skill first · Measure against native

Try a shared simplification review on prior changes. Which repeated findings justify an automatic ownership, growth or duplication check?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/scripts/check-components.py#L234-L262) · The repository checker reports unowned files, equally specific competing owners and stale path patterns.

**Failure to test** · Reject a second declared owner for one operation, but let an agent justify two similar functions with different purposes.

**Direct alternative** · Let models suggest simplifications. Replace custom checks with existing linters and CI rules where they catch the same known regressions.

**Peers** · [BO-14](round-2-work.md#bo-14), [BO-40](round-2-skill.md#bo-40), [BO-77](round-1-learn.md#bo-77)

**Compare** · [Superpowers](alternatives.md#super) · [gstack](alternatives.md#gstack)

**Prior skills** · [full-review-audit](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/full-review-audit/SKILL.md) · [meta-improve](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/meta-improve/SKILL.md)

## BO-31

**Run Telemetry** · Settle interfaces · Trace existing behavior

Trace an attempt from runner events to a stalled import. What is authoritative when monitoring is disabled or records arrive late?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/run_telemetry.ex#L113-L126) · RunTelemetry.record returns success even when recording is disabled or the writer exits.

**Failure to test** · Stop the writer mid-run, then import overlapping records twice. Preserve the terminal result, count each observation once and flag remaining gaps.

**Direct alternative** · Ingest native traces when they include terminal records and stable run IDs. Remove duplicate collectors for covered providers.

**Peers** · [BO-01](round-1-run.md#bo-01), [BO-22](round-2-fleet.md#bo-22), [BO-32](round-1-learn.md#bo-32), [BO-33](round-1-learn.md#bo-33)

**Compare** · [OpenHands](alternatives.md#hands)

## BO-32

**Run Snapshots** · Trace existing behavior · Settle interfaces

Rebuild a run summary from a truncated stream with duplicates. Which field must remain unknown instead of showing completion?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/current_run_outcome_snapshot/projection.ex#L43-L64) · The outcome projection marks invalid merge entries and truncated results as partial before returning the public state.

**Failure to test** · Replay a truncated stream twice at the same position. Both clients must report the same incomplete status without inventing success.

**Direct alternative** · Use native status directly when it can reproduce the same answer after reconnect. Keep a projection only across inconsistent sources.

**Peers** · [BO-31](round-1-learn.md#bo-31), [BO-39](round-3-embed.md#bo-39), [BO-51](round-2-deliver.md#bo-51)

**Compare** · [Symphony](alternatives.md#sym)

## BO-33

**Analytics** · Trace existing behavior · Settle interfaces · Measure against native

Recompute time to verified merge from one cohort. Which existing reducers disagree on missing runs, retries or duplicate observations?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/analytics/lib/analytics/reduce.py#L53-L84) · The analytics reducer orders and deduplicates records, checks sequence gaps and returns warnings alongside source information.

**Failure to test** · Reconcile a saved sample across the command line, MCP and an embedded panel. Check that one mirrored event stays one and a corrected usage total replaces the old value.

**Direct alternative** · Let an agent explain bottlenecks from saved timings. Retire custom reports when the direct analysis reproduces the same intervals and counts.

**Peers** · [BO-05](round-1-learn.md#bo-05), [BO-22](round-2-fleet.md#bo-22), [BO-31](round-1-learn.md#bo-31), [BO-61](round-1-learn.md#bo-61)

**Compare** · [Anthropic skill-creator](alternatives.md#creator)

## BO-61

**Experiment Statistics** · Measure against native · Trace existing behavior

Replay small, noisy, skewed and incomplete samples. Can an existing statistics library justify a decision or explicitly report insufficient evidence?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/analytics/lib/analytics/experiment_stats_cmd.py#L27-L48) · The offline command compares recomputed and stored result bodies without rounding and excludes the generated timestamp.

**Failure to test** · Alter a stored estimate below display precision and verify a fresh calculation still detects the change.

**Direct alternative** · Use a proven statistics library for the calculation. The agent may explain uncertainty but must reproduce the result from saved samples.

**Peers** · [BO-05](round-1-learn.md#bo-05), [BO-33](round-1-learn.md#bo-33), [BO-62](round-1-learn.md#bo-62)

**Compare** · [SkillsBench](alternatives.md#bench) · [SWE-Skills-Bench](alternatives.md#swe)

## BO-62

**Configuration Optimizer** · Measure against native · Define fresh scope

Compare a suggested setting with no change, across both repos. What evidence permits even suggesting a change, and how would we undo it?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/priv/optimizer/analyze.mts#L56-L71) · The optimizer filters recommendations by sample size and thresholds, then computes a proposed benefit from a fixed fraction.

**Failure to test** · Feed two outliers from a tiny sample and verify no speculative recommendation changes the active configuration.

**Direct alternative** · Let an agent propose one settings change. Retire custom recommendation logic if the direct proposal wins comparable trials under the same limits.

**Peers** · [BO-05](round-1-learn.md#bo-05), [BO-21](round-1-surface.md#bo-21), [BO-61](round-1-learn.md#bo-61)

**Compare** · [Anthropic skill-creator](alternatives.md#creator)

## BO-77

**Component Tests** · Settle interfaces · Measure against native

Separate the first clean-consumer fixture from the final suite. Which checks can every ticket run before the other packages exist?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/aiur-contracts/scripts/check-package.mjs#L8-L44) · The contracts check installs a packed npm artifact in a temporary consumer and runs TypeScript and runtime probes.

**Failure to test** · Pass a local package check with one gateway offline. The local verdict stays green and the two-machine case remains unverified.

**Direct alternative** · Delegate test execution to existing CI when it verifies the actual artifacts in clean consumers. Preserve evidence of failures and skipped checks.

**Peers** · [BO-04](round-1-surface.md#bo-04), [BO-05](round-1-learn.md#bo-05), [BO-12](round-1-learn.md#bo-12), [BO-43](round-1-surface.md#bo-43)

**Compare** · [Anthropic skill-creator](alternatives.md#creator) · [Warp Open Factory Spec](alternatives.md#warp)

**Prior skills** · [build-order](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/build-order/SKILL.md)
