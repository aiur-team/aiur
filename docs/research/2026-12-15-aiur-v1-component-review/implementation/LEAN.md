# The smallest verified change

**For the planned V1 tickets.** Read the issue and its one example first. Stop when the example and safety checks pass. A proposal, dependency diagram or estimate does not authorize more scope. If an existing command passes, save the evidence and skip custom logic. [Delivery still requires an Aiur package wrapper](requirements.md#component-packages). Reuse one that already passes.

**New feature outside the launch plan?** Follow the [normal contribution guidance](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/CONTRIBUTING.md#reuse-before-invention). The packet paths, evidence template and scope checker below belong to the launch plan. [Examples](integration/learning/FEATURES.md) show when a design concern deserves action.

## Before writing code

**One implementation per approved change.** Ordinary verification uses the caller's check and its failure case. A direct control can be an existing function or recorded example. Never commission another agent or start an experiment as part of that check.

For “the A/B/C/D test” read the [deferred plan](../benchmark/ABCD.md). It needs a working feature, a specific owner request and separate owner approval of a single budgeted comparison. No automatic trial, milestone, extra gate or weekly obligation. This also applies to free trials and warm-ups.

For changes to the factory, reuse the [aiur-improve](integration/OPTIMIZE.md#start-with-a-factory-request) decision from intake. [Worked decisions](integration/OPTIMIZE.md#start-with-a-factory-request) show when a guide is enough and which guarantees need code. Skip a repeat review on each ticket. When evidence changes, [replay the affected example](integration/learning/README.md#when-to-reopen-a-decision) and keep an opposite case that must still work.

1. Name the one caller, input, expected result and failure case. Try the native command or an existing function in a clean workspace. Save that reproduction. For a new capability without a baseline, implement the simplest correct reference first.
2. Reserve only the issue's exact paths and a colocated test. No concurrent edits to a manifest, lockfile, barrel, schema, registry or public command. When a shared edit is essential, stop, use its one owner and re-level the graph. Prefer deletion or an adapter over a second writer.
3. Write down the performance budget **before** timing. Use the caller's actual latency or resource limit where one exists. Otherwise keep the current envelope, measure the first useful version and use it as the next baseline. New work must specify the waiting time the user can tolerate. No universal millisecond target across a parser, a network call and a model run.

For a consequential rule that examples leave uncertain, use the [optional verification procedure](integration/VERIFICATION.md#one-procedure-for-any-repository). Keep ordinary changes on the existing test path.

For repeated edits, name the observation that could justify another turn and the stop condition. Add a [workflow or graph dependency](integration/LOOPS.md) only for a concrete missing behavior. Identify the code or operational work it would remove.

## Review defaults

- One operation and one owner. Use values and functions until two real callers need the same behavior. Use the standard library first. Keep branch decisions typed, exhaustive and testable without a model. No plugin system, universal event bus, abstract factory or configuration surface for hypothetical callers.
- Zero **incidental** dependencies, network calls, polls, durable stores, resident processes, background work, required accounts, public switches or lifecycle states. An explicitly required effect such as a single provider call has a named budget and failure test. A local read stays local. A skill never needs a daemon just to display instructions.
- Bound input, fan-out, cancellation, retries and retention. Distinguish unavailable, empty and unknown. Fail safely on ambiguous external writes. Test the smallest success and the cheapest adversarial case. Run the established repository checks. No relaxed assertions, hidden prewarming, unbounded queues or fake success.
- Keep the hot path visible. Count package bytes, transitive installs, startup, peak memory, I/O and external calls at the consumer. Report a direct invocation and a clean install. Include cold startup for CLIs, idle cost for services and first useful paint for a UI. Show p50 and p95 with sample counts. A Rust binary must work from Node without a compiler.
- Resolve design tradeoffs in the existing review. Request a separate decision only when required by authority or scope. List what grew, why a smaller option failed, evidence, owner and rollback trigger. No new tracking state, permanent review committee, running telemetry service or requirement to instrument every helper. Scope growth needs a separate decision. A speedup never licenses weaker correctness, ownership, accessibility or recovery.

## When an optimization earns its complexity

Predict a mechanism from a profile and choose **one** primary metric, minimum useful gain, workload mix, tail and resource limits, independent sample count and stopping rule in advance. Examples include cold invocation time, peak bytes or provider requests per verified result. Lower is better here. For throughput use time per fixed amount of verified work. Verify the same outputs and recovery behavior. Repeat the end-to-end path even for a microbenchmark win.

Compare immutable baseline and candidate revisions on identical hardware, inputs, versions and limits. Randomize or counterbalance order within independent pairs. Reset caches for cold trials and measure warm trials separately. Count setup, retries, failures, tokens, cost, human time and slow paths. Keep raw observations, script and environment with the review. Do not drop failures, select the fastest run or inspect repeatedly until a threshold passes.

Use [the offline checker](tools/proof.mts) and [the measured Git example](CHECKOUT-TRIAL.md) for cheap, independent paired trials. Its one-sided exact sign test asks if the median relative gain exceeds the predeclared threshold. Ties count against the change. At least 20 pairs and p ≤ 0.05 are a floor for this screen. Small samples barely characterize the tail. Increase the planned count for a consequential tail decision. Choose one representative primary workload or correct for multiple comparisons before collecting. Check every supported environment for regressions. A passing screen does not prove generality or causation.

For each pair supply `before`, `after`, `sameResult`, `recoveryPassed`, `withinBudget` and `order` (AB or BA). Use finite positive baseline measurements and the same units. The other input fields are illustrated by the synthetic test. Attach the dated preregistration and raw evidence for all flags, including cost and memory. Reviewers must check these independently. The checker cannot detect an invented workload or verify a claim in a Boolean.

```sh
node tools/proof.mts --test
node tools/proof.mts /path/to/paired-results.json
```

If the advantage is smaller than the planned threshold, noise dominates, a new failure appears or a guard regresses, keep the simpler path. For expensive or correlated measurements use the [factory protocol](../BENCHMARK.md) with independent review of the analysis and prior budget approval. Never extrapolate a shell timing into a model-delivery claim.

## Pull request evidence

Paste the following short record into the existing review. The owner checks scope and the reviewer checks the reproduction. Reject missing evidence. For documentation or a removal that cannot affect execution, give the reason timing is inapplicable and verify the example. The planning checks run offline. Run the independent V1 checks in a clean checkout. Add a package check with the first implementation before allowing unattended work.

```text
Caller / issue / allowed paths / direct alternative:
One success + one failure command, outputs and recovery:
For delivery, Aiur package / unchanged caller / clean install / rollback:
Before → after: surface counts, bytes, cold/warm p50/p95, attempts and cost:
Any new cost, its explicit requirement, owner and rollback:
Optimization only: preregistration, paired data, script, result and end-to-end check:
Stop here. Remaining ideas are deferred:
```

## Mechanical enforcement

The existing website checks validate the research graph, exclusive paths, ticket size and synthetic performance controls. A future implementation review can run the following from the repository root with the reviewed tools present. Pass the **complete** committed diff and the assigned ID. Keep the checker and plan from the trusted base. A proof with no edits needs only the reproduction.

```sh
R=docs/research/2026-12-15-aiur-v1-component-review/implementation
git diff --no-renames --name-only -z "$base" "$head" | node "$R/tools/scope.mts" V1-01-A
```

This rejects out-of-scope paths, including shared manifests and lockfiles. The optional adjacent test uses the same stem with a `.test` infix. Changes needing different ownership require a reviewed scope adjustment before implementation. Path checks cannot prove a dependency-free implementation or validate a timing claim. Review the imports, actual install tree, runtime behavior and raw samples. The research workflow tests the rule. Runtime branch protection remains a separate activation decision.
