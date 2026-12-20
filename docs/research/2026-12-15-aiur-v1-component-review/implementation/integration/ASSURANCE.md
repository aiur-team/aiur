# Which parts of Aiur deserve a proof?

**Recommendation · 19 December 2026.** Verify small rules that can make many wrong decisions. Let project owners apply the same practice to their software. Make the first benefit concrete by protecting the evidence that says a change works. When that evidence is unreliable, a faster factory can deliver more broken changes per hour.

[One decision for each of 78 components](METHODS.md) · [Cedar source audit](../../../2026-12-17-reuse-options/CEDAR.md) · [Languages and tools](../../../2026-12-17-reuse-options/VERIFIERS.md) · [Main and test history](TEST-HEALTH.md) · [Shared procedure](VERIFICATION.md#one-procedure-for-any-repository)

When a check fails, [return only the affected step](LOOPS.md#one-bounded-correction). A formal counterexample is a useful next input. A proof that passes against the wrong statement needs an independent requirement review.

## Which tools to install

**None for the pilot.** Keep Bash, TypeScript and Rust. For a risky Rust function with a tractable domain, Kani is the first formal option in a separate development job. Reuse a reference model when the risk survives the direct checks. Treat the 13 candidates as questions to investigate. A ticket does not commit its owner to a proof language. [Agent tools and published benchmarks](../../../2026-12-17-reuse-options/PROOF-TOOLS.md) show useful proof assistance and no matched evidence of faster Aiur delivery.

## What changed after trying the tools

| Exercise | Finding | Decision |
| --- | --- | --- |
| [Lean model versus V0 Elixir](../../../2026-12-17-reuse-options/probes/LIFT.md) | On a real two-entry quarantine file, 14 of 125 synthetic histories reached a whole-ticket lift proposal while a sibling had failed. | Match the unit of evidence to the entire proposed change. Keep the reduced failing case. No actual lift occurred. |
| [TypeScript pause revisions](../../../2026-12-17-reuse-options/probes/TYPESCRIPT.md) | With `number`, TLA-ts passed faulty code. Explicit revisions exposed a stale resume. Node replay found 7 unsafe histories in 40. | Demand both a valid effect and a failing mutation. Keep the checker optional and review its license before integration. |
| [Agent Runner with TLC](../../../2026-12-17-reuse-options/probes/RUNNER.md) | Even an exact lookup can find no worker before the original request arrives. A resend can start two. | Require atomic deduplication at the effect for that retry or report uncertainty. Reproduce the race on the actual route. |
| [Work Claims from TLC to Postgres](../../../2026-12-17-reuse-options/probes/CLAIMS.md) | The counterexample overwrote a newer result. An ordinary subquery against a separate grant row still allowed all 20 stale writes on Postgres 16 and 19. | Recheck the generation on the row being changed or lock the grant through the same local transaction. Repeat on the selected destination. |
| [Lean and Kani](../../../2026-12-17-reuse-options/probes/FORMAL.md) | A weakened scoring rule and its rewritten specification passed together. The trusted comparison rejected them. A false Rust assertion and too small a loop bound shared the same exit status. | Separate editing the solution from approving the rule. Report failed, stale and unknown evidence distinctly. |
| [One impact rule](../../../2026-12-17-reuse-options/probes/IMPACT-CHECKS.md) | Direct tests and Kani both missed a fourth blocker outside a length-three domain. Both found the error at four. Lean's model quantified over all lengths. | Check just past a proposed limit. Keep the independent theorem only if that broader guarantee is needed. |
| [C with CBMC](../../../2026-12-17-reuse-options/probes/PORTABLE.md) | Both versions passed 4,050 examples. A symbolic check exposed an overflow that disappeared after restricting its inputs. | Preserve the approved scope and add a native regression at the full stack. |
| [Dafny to Node](../../../2026-12-17-reuse-options/probes/TRANSFER.md) | A proved transfer rule passed 4,051 independent JavaScript comparisons. The initial run lacked a required runtime package. | Offer verified-source generation selectively. Include packaging and host tests before claiming delivery. |

The [Cedar study](../../../2026-12-17-reuse-options/CEDAR.md) supplies the pattern. Keep the reference independent. Generate original inputs for both implementations. Count skipped cases. Preserve a minimal failing example. A model theorem, a finite check, observed agreement and an end-to-end result answer different questions.

## Which component and how

Start with [the pilot](../launch/PILOT.md). One primary component at a time. These are design recommendations at specific units. A dependency or proof artifact outside the listed scope requires a separate decision. Do not add another implementation by default.

1. **Preserve one attempt.** Apply the short lost-reply trace at Agent Runner #9063, then the actual consumer at #9064. Use the same pattern for Request #9117 and Message Delivery #9253 as the pilot reaches them. Race two authorized decision makers, then test delivery to a muted recipient. A provider acknowledgement never substitutes for the required effect.
2. **Protect main.** Bring the exact-artifact rule to the first Component Tests consumer #9340. When coordinating work, use Main Branch Health #9081 and PR Evidence #9098 to agree on one current-attempt rule. First replay a stale green, a green followed by a pending rerun, partial pages and two producers sharing a name. Reserve effort for one repair of shared failures. A queue rerun is no evidence that a flaky test is fixed.
3. **Test high-consequence rules as they arrive.** Review Policy #9113 can prove that editable associations cannot relax requirements. Spend Limits #9153 can prove conservation for a serialized reservation. Build Order #9212 can use the existing impact theorem after the scope amendment. Start with the actual package. Retain a separate theorem only when direct checks leave an important general claim open.
4. **Model the races.** Before distributed effects, apply the two-party pattern to Work Claims #9071, Ticket Handling #9093, Workflow Engine #9131 and Host Capacity #9166. Enumerate message loss, stale revisions, expiry and replay. Change one guard to force the bad execution. Replay the smallest trace against the real protected writer. Keep each model with its contract.
5. **Reuse Rust verification.** Extend the existing Kani harness at Fleet View #9208 if that implementation stays Rust. The two-owner V0 check does not cover explicit releases or unknown claims. If TypeScript is selected, preserve the same fixtures and compare against the independent rule instead.

These are 13 selected operations across 78 proposals. Five are candidates for a Lean model, seven for a finite TLA+ check and one for direct bounded Rust verification. All 78 start with direct tests, including real environment and human checks. For the other 65 there is no additional formal proposal. Main Branch Health consumes the same rerun examples as PR Evidence. It needs no additional proof engine or package dependency.

## Stop false greens and growing test debt

**Amendment to Component Tests and PR Evidence.** [Component Tests](../components/BO-77.md#interfaces) currently receives observation IDs but no authoritative ordering between attempts. Two observations for the same case and package that disagree cannot be resolved by arrival order. Keep the conflict visible. Require the trusted producer's run and attempt identity before treating one as superseded. [PR Evidence](../components/BO-10.md#interfaces) owns that comparison on PRs. Outside a PR use the project's equivalent native receipt, or leave the requirement unverified. A newer success can satisfy the current attempt and still leave a flake to diagnose.

- **Before editing** record the nearest existing test and a specific wrong outcome it misses. Extend that case before creating a suite. For a new check, demonstrate its failure on a bad behavior or controlled mutation. Reject copied implementation logic, assertions about incidental formatting, unbounded polling and sleeps standing in for readiness. Test real clocks, browsers, filesystems and services only where those boundaries matter.
- **At review** compare the required test selection before and after the change. Account for removed, renamed, skipped, weakened and newly isolated cases. The project owns changes to requirements. Pin selected cases, specification, checker, input, artifact, environment and revision. Never count an empty selection as a pass. Reuse existing CI output rather than a polling service.
- **At integration** inspect the exact candidate and current base. A missing runner or browser is an infrastructure failure. A reproducible interaction between changes goes to [bisection](BISECT.md). Preserve the first failing trace before a bounded retry. Merge candidates based on a superseded tip need fresh evidence. Stop affected landings on unresolved required failures while unrelated analysis continues.
- **During recovery** identify one owner and one repair per shared failure. Expired or ownerless exclusions go to review. Require an explicit, revocable exception for reduced coverage. Account for all affected cases, including new wildcard matches, before lifting any exclusion. [The snapshot](TEST-HEALTH.md) found 17 ExUnit exclusions selecting 26 locations across 13 closed tickets. The snapshot shows review debt. Estimating a trend needs repeated observations.

## How a project uses the factory

Use the existing [skill hierarchy](SKILLS.md) to select a check. The project owns its definition of correctness, fixtures and command. The native verifier produces an artifact. Component Tests compares the exact release through its public interface. PR Evidence validates provenance. Review Policy decides which obligations matter. Merge Queue rechecks the candidate. Analytics and Optimize compare cost and results. No mandatory daemon, new ticket state, additional framework or change to supported runtime languages.

**Example brief for the project owner**

> Moving items must preserve the total, reject overflow and allow an exact fill. Freeze those requirements and a one-item counterexample. Compare the smallest existing test against an independently checked implementation. Exercise the emitted package with large quantities and invalid input. Keep the receipt and reproduce any disagreement after a clean install. Do not extend the proof claim to storage or retries.

For a stable deterministic decision choose direct verification of the deployed function where possible. If the host lacks a suitable verifier, compare a separately proved model with the package, or generate code from a verified source when the runtime and maintenance cost are justified. For stateful protocols replay finite counterexamples against real boundaries. For presentation changes use direct UI tests and judgment.

## Decide whether to keep it

First record comparable changes under ordinary tests. Trial one additional check in advisory mode. Run both paths on the same recorded regressions and unknown inputs with the same fixed budget. Include setup, maintenance after a real change, generated code, failed runs and agent review. No paid trial has been started.

| Signal | Definition and action |
| --- | --- |
| Delivery | Compare request to verified artifact and merge, including retries, human minutes, wait, tokens and cost. Keep abandoned work visible. |
| Main health | Union overlapping red intervals on observed current tips, count unknown time separately, and measure time to verified recovery and distance from last verified tip. Separate infrastructure from product failures. |
| Test debt | Count distinct failing-then-passing cases on identical inputs per 1,000 comparable case runs. Track first failures, exclusions added, lifted, expired and ownerless, selected test locations and age. Do not reset history on rename. |
| Added protection | Compare material defects missed by simpler checks, minimized regressions, false alarms, unknowns and checks weakened to make a result pass. Count actual comparisons separately from generated samples. |

Keep a formal check when it enforces an approved guarantee or finds a material missed defect within the agreed budget. Remove redundant checks when a cheaper method preserves the same guarantee. Neither a passing proof nor increased test count establishes faster delivery. Propose a separate Aiur package only after unrelated projects need the same deterministic operation and existing native evidence handling falls short.
