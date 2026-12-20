# The smallest verified change

**For the planned V1 tickets.** Read the issue and its one example first. Stop when the example and safety checks pass. A proposal, dependency diagram or estimate does not authorize more scope. If an existing command passes, save the evidence and skip custom logic. [Delivery still requires an Aiur package wrapper](requirements.md#component-packages). Reuse one that already passes.

**New feature outside the launch plan?** Follow the [V1 delivery process](../../../../V1.md#from-request-to-delivery). The exact paths and scope checker below apply to the 285 planned tickets. [Examples](integration/learning/FEATURES.md) show how to reuse existing work and when a design concern deserves action.

## Before writing code

**One implementation per approved change.** Ordinary verification uses the caller's check and its failure case. A direct control can be an existing function or recorded example. Never commission another agent or start an experiment as part of that check.

For “the A/B/C/D test” read the [deferred plan](../benchmark/ABCD.md). It needs a working feature, a specific owner request and separate owner approval of a single budgeted comparison. No automatic trial, milestone, extra gate or weekly obligation. This also applies to free trials and warm-ups.

For changes to the factory, reuse the [aiur-improve decision](integration/OPTIMIZE.md#start-with-a-factory-request) from intake about which guarantees need code. Skip a repeat review on each ticket. When evidence changes, [replay the affected example](integration/learning/README.md#when-to-reopen-a-decision) and keep an opposite case that must still work.

1. Name the caller, input, expected result and failure case. Check an existing example or authorized native path first. If none exists, start with a failing example and implement the simplest correct solution once.
2. Run `node docs/v1.mts <issue>` and check the live scope. Use an adjacent test only where permitted. For example, #9061 permits `attempt.test.ts` alongside the source. #9119 owns the test itself. A missing shared edit goes to [its owner](requirements.md#when-a-prerequisite-is-missing). Pause only the affected work.
3. Respect the caller's actual latency and resource limits. Where none exist, record the observed cost of the ordinary check when available. A single observation can guide a later question. It cannot establish a speedup.

For a consequential rule that examples leave uncertain, use the [optional verification procedure](integration/VERIFICATION.md#one-procedure-for-any-repository). Keep ordinary changes on the existing test path.

For repeated edits, name the observation that could justify another turn and the stop condition. Add a [workflow or graph dependency](integration/LOOPS.md) only for a concrete missing behavior. Identify the code or operational work it would remove.

## Review defaults

- One operation and one owner. Use values and functions until two real callers need the same behavior. Use the standard library first. Keep branch decisions typed, exhaustive and testable without a model. No plugin system, universal event bus, abstract factory or configuration surface for hypothetical callers.
- Zero **incidental** dependencies, network calls, polls, durable stores, resident processes, background work, required accounts, public switches or lifecycle states. An explicitly required effect such as a single provider call has a named budget and failure test. A local read stays local. A skill never needs a daemon just to display instructions.
- Bound input, fan-out, cancellation, retries and retention. Distinguish unavailable, empty and unknown. Fail safely on ambiguous external writes. Test the smallest success and the cheapest adversarial case. Run the established repository checks. No relaxed assertions, hidden prewarming, unbounded queues or fake success.
- Check the changed behavior at its boundary. At package delivery, verify a clean external install and report changes in bytes, dependencies and required tools. A Rust binary must work from Node without a compiler. An earlier unit such as #9061 can prove reservation with zero launches and no package build.
- Resolve design tradeoffs in the existing review. Request a separate decision only when required by authority or scope. List what grew, why a smaller option failed, evidence, owner and rollback trigger. No new tracking state, permanent review committee, running telemetry service or requirement to instrument every helper. Scope growth needs a separate decision. A speedup never licenses weaker correctness, ownership, accessibility or recovery.

## When an optimization earns its complexity

Use existing evidence first. Without a demonstrated gain, keep the simpler implementation. Prepare a new experiment only on request. Wait for separate owner approval of its scope and budget before collecting samples, even locally at no charge. The paired timing procedure below applies to an approved optimization study only.

Predict a mechanism from a profile and choose **one** primary metric, minimum useful gain, workload mix, tail and resource limits, independent sample count and stopping rule in advance. Examples include cold invocation time, peak bytes or provider requests per verified result. Lower is better here. For throughput use time per fixed amount of verified work. Verify the same outputs and recovery behavior. Repeat the end-to-end path even for a microbenchmark win.

Compare immutable baseline and candidate revisions on identical hardware, inputs, versions and limits. Randomize or counterbalance order within independent pairs. Reset caches for cold trials and measure warm trials separately. Report p50, p95 and sample counts. Count setup, retries, failures, tokens, cost, human time and slow paths. Keep raw observations, script and environment with the review. Do not drop failures, select the fastest run or inspect repeatedly until a threshold passes.

Use [the offline checker](tools/proof.mts) and [the measured Git example](CHECKOUT-TRIAL.md) for cheap, independent paired trials. Its one-sided exact sign test asks if the median relative gain exceeds the predeclared threshold. Ties count against the change. At least 20 pairs and p ≤ 0.05 are a floor for this screen. Small samples barely characterize the tail. Increase the planned count for a consequential tail decision. Choose one representative primary workload or correct for multiple comparisons before collecting. Check every supported environment for regressions. A passing screen does not prove generality or causation.

For each pair supply `before`, `after`, `sameResult`, `recoveryPassed`, `withinBudget` and `order` (AB or BA). Use finite positive baseline measurements and the same units. The other input fields are illustrated by the synthetic test. Attach the dated preregistration and raw evidence for all flags, including cost and memory. Reviewers must check these independently. The checker cannot detect an invented workload or verify a claim in a Boolean.

```sh
node tools/proof.mts --test
node tools/proof.mts /path/to/paired-results.json
```

If the advantage is smaller than the planned threshold, noise dominates, a new failure appears or a guard regresses, keep the simpler path. For expensive or correlated measurements use the [factory protocol](../BENCHMARK.md) with independent review of the analysis and prior budget approval. Never extrapolate a shell timing into a model-delivery claim.

## Pull request evidence

Use the existing review. Identify the caller, issue, revision, changed paths and direct alternative. Give one reproducible success and one failure or recovery check with their outcomes. Report skipped checks, new costs, available usage and rollback. Explain any inapplicable timing. Run the independent V1 checks and any affected package checks. A documentation change can verify the example and its links.

For package delivery, add the external caller and installation result. For an optimization claim, link the approved study, script, measurements and recovery results. Stop when the scoped result is verified.

## Mechanical enforcement

The offline V1 checks validate the research graph, exclusive paths, ticket size and synthetic performance controls. An implementation review can run the following from the V1 root. Pass the **complete** committed diff and the assigned ID. Keep the checker and plan from the trusted base. A proof with no edits needs only the reproduction.

```sh
R=docs/research/2026-12-15-aiur-v1-component-review/implementation
git diff --no-renames --name-only -z "$base" "$head" | node "$R/tools/scope.mts" V1-01-A
```

This rejects out-of-scope paths, including shared manifests and lockfiles. The optional adjacent test uses the same stem with a `.test` infix. Changes needing different ownership require a reviewed scope adjustment before implementation. Path checks cannot prove a dependency-free implementation or validate a timing claim. Review the imports, actual install tree, runtime behavior and raw samples. The research workflow tests the rule. Runtime branch protection remains a separate activation decision.
