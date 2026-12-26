# Formal verification in Aiur V1

**Updated 26 December 2026.** [Verify](../../../../spec/verify.md) owns the optional [`/aiur-verify` skill](https://github.com/aiur-team/aiur/blob/v1/components/verify/SKILL.md), tools and proof view. This supersedes the 20 December proposal to keep the procedure in Component Tests. [Tests](../components/BO-77.md#interfaces) still matches evidence to required cases. Each project keeps its rule, fixtures, pinned checker and policy. No automatic download, service or blanket merge gate.

**Start here** with `node docs/v1.mts verification`. For one component read [its row](METHODS.md) or use `node docs/v1.mts 9066` with the issue number. For the procedure alone run `node docs/v1.mts formal`. The rows describe conditions for extra work. They make no claim that a V1 package has been verified.

1. **Does a real example settle the question?** Try one permitted action and one refusal or recovery. Keep the simpler check when sufficient. Honor existing project requirements.
2. **What remains unknown?** Name the rule and the smallest way to break it. Have a trusted owner fix the statement, inputs and budget independently of the implementation. Choose one method below.
3. **Can the check fail for the intended reason?** Show a valid effect and a known wrong case. Check assumptions, unsupported behavior, vacuous success and exactly which states or inputs were covered.
4. **Does the result reach users?** Replay the counterexample against the shipped interface. Keep the native report and the package result separate. A failing case can enter [one bounded repair](LOOPS.md#one-bounded-correction). An unchanged failure, lost authority or exhausted budget stops that step.

## Which tools to install

**None for the pilot.** Keep TypeScript, Rust and Bash. An optional checker belongs in a development or CI job. The user's install stays independent of the checker. Keep the [full language comparison](../../../2026-12-17-reuse-options/VERIFIERS.md) for a decision that actually needs it.

| Question left after direct checks | First choice | Limit and next decision |
| --- | --- | --- |
| Can an ordering of events break a protocol? | Replay in TypeScript. If the order space remains uncertain use TLA+ and official TLC on a finite instance. | Pin actors, revisions, actions, bounds and fairness. A reachable success does not establish eventual progress. Keep TLA-ts out of the default path pending coverage and license review. |
| Does a rule hold for any finite input size? | Prove a small independent Lean 4 reference and compare it to the package on the same original inputs. | The theorem covers the approved definitions. Validate grouping, decoding and the implementation separately. |
| Can one integer or control path break **actual Rust**? | Kani on the function, with symbolic inputs, checked loop bounds and concrete playback. | Start with sequential code. Consider Verus for an important invariant outside affordable bounds. Keep Aeneas or Creusot for projects already using compatible toolchains. |
| Will a local command or a user interaction work? | [Bash and native host checks](../../../2026-12-17-reuse-options/VERIFIERS.md#bash-and-native-commands), browser, device or provider tests. | A model cannot certify which pane opened, a voice confirmation or the quality of agent output. Check the surrounding protocol at its owner. |
| Does another repository already have a checker? | Run its authorized, pinned job. See [project options](../../../2026-12-17-reuse-options/VERIFIERS.md#projects-built-with-aiur). | Accept only what that tool established. Keep the project language. A candidate generated module also needs a clean consumer. |

**What we borrow.** [Cedar](../../../2026-12-17-reuse-options/CEDAR.md) separates formal specification, implementation and differential tests. Start both decoders from the original bytes. Count rejects, skips and disagreements. Investigate the adapter before blaming the product. Keep previous failures in the fast regression set. No Cedar policy dependency.

[Rattle and AnTT](../../../2026-12-17-reuse-options/RATTLE.md) separate intermediate goals from final verification. Their research status, target restrictions and external-call boundary make them unsuitable for V1 production. [Agent proof tools](../../../2026-12-17-reuse-options/PROOF-TOOLS.md) can help with a remaining goal. Benchmark scores for mathematics or completing existing proofs establish no Aiur delivery gain. [Quint and related protocols](../../../2026-12-17-reuse-options/VERIFIERS.md#distributed-and-concurrent-decisions) illustrate choosing a method per property. Use a project's existing model when appropriate. Avoid maintaining two versions for tool preference.

## What changed after trying the tools

| Exercise | Finding | Decision |
| --- | --- | --- |
| [Durable workflow recovery](../../../2026-12-17-reuse-options/probes/GRAPHS.md#durable-workflow-recovery) | Both engines could repeat an unfinished effect. Reusing a DBOS ID could return an earlier revision. | Bind keys to input. Check ownership at the receiver even when the workflow supplies retries and checkpoints. |
| [Grouped ticket impact](../../../2026-12-17-reuse-options/probes/GROUPED.md) | Two steps waiting for one milestone give one credit. A runnable sibling gives zero. Lean accepted the grouped theorem. | Compare the TypeScript score against an independent recount. Missing grouping makes the score unavailable. |
| [Shared counter](../../../2026-12-17-reuse-options/probes/ATTRIBUTION.md) | A worker acting independently and a child acting for the caller gave identical shared counts and caller-only counts. | Check who initiated the operation. Isolate the resource or include delegated effects. A theorem about totals cannot recover missing attribution. |
| [Evidence matching](../../../2026-12-17-reuse-options/probes/EVIDENCE.md) | Lean accepted exact matching and rejected two variants that ignored plan or evidence kind. | Check producer, order and scope before projecting successes. No match can authenticate its own inputs. |
| [GitHub Access with TLC](../../../2026-12-17-reuse-options/probes/CACHE.md) | The guarded model exhausted 10 states. Forgetting the edit or accepting an old reply revived stale data. | Retain the pending edit across restart and check the generation at installation. Measure real traffic and expiry separately. |
| [Lean model versus V0 Elixir](../../../2026-12-17-reuse-options/probes/LIFT.md) | On a real two-entry quarantine file, 14 of 125 synthetic histories reached a whole-ticket lift proposal while a sibling had failed. | Match the unit of evidence to the entire proposed change. Keep the reduced failing case. No actual lift occurred. |
| [TypeScript pause revisions](../../../2026-12-17-reuse-options/probes/TYPESCRIPT.md) | With `number`, TLA-ts passed faulty code. Explicit revisions exposed a stale resume. Node replay found 7 unsafe histories in 40. | Demand both a valid effect and a failing mutation. Keep the checker optional and review its license before integration. |
| [Agent Runner with TLC](../../../2026-12-17-reuse-options/probes/RUNNER.md) | Even an exact lookup can find no worker before the original request arrives. A resend can start two. | Require atomic deduplication at the effect for that retry or report uncertainty. Reproduce the race on the actual route. |
| [Claim expiry and partition](../../../2026-12-17-reuse-options/probes/LEASE.md) | Even with generation 4 unchanged, using caller time or cached authority allowed a late or disconnected write. The guarded model exhausted 19 states. | Check expiry with the authority’s time at the effect. Test lock wait and access loss separately from a lost reply. |
| [Work Claims from TLC to Postgres](../../../2026-12-17-reuse-options/probes/CLAIMS.md) | The counterexample overwrote a newer result. An ordinary subquery against a separate grant row still allowed all 20 stale writes on Postgres 16 and 19. | Recheck the generation on the row being changed or lock the grant through the same local transaction. Repeat on the selected destination. |
| [Lean and Kani](../../../2026-12-17-reuse-options/probes/FORMAL.md) | A weakened scoring rule and its rewritten specification passed together. The trusted comparison rejected them. A false Rust assertion and too small a loop bound shared the same exit status. | Separate editing the solution from approving the rule. Report failed, stale and unknown evidence distinctly. |
| [One impact rule](../../../2026-12-17-reuse-options/probes/IMPACT-CHECKS.md) | Direct tests and Kani both missed a fourth blocker outside a length-three domain. Both found the error at four. Lean's model quantified over all lengths. | Check just past a proposed limit. Keep the independent theorem only if that broader guarantee is needed. |
| [C with CBMC](../../../2026-12-17-reuse-options/probes/PORTABLE.md) | Both versions passed 4,050 examples. A symbolic check exposed an overflow that disappeared after restricting its inputs. | Preserve the approved scope and add a native regression at the full stack. |
| [Dafny to Node](../../../2026-12-17-reuse-options/probes/TRANSFER.md) | A proved transfer rule passed 4,051 independent JavaScript comparisons. The initial run lacked a required runtime package. | Offer verified-source generation selectively. Include packaging and host tests before claiming delivery. |

These are **research results**. No result transfers across programs, unchecked adapters or changed assumptions. Preserve the exact subject in the [project evidence](VERIFICATION.md#evidence-across-languages).

**Earlier evidence.** [V0's reconciliation study](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/MPG-403.md#model-and-invariants) permuted 300 sampled change sets with duplicates. Reuse the ordering cases for Ticket Handling and Build Queue. The [lease notes](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/multi-gateway/notes/github-claims/lease-theory.md#L138-L157) were a sketch. Ownership transfer alone cannot settle expiry or loss of authority during a network partition.

## Which component and how

Start with [the pilot](../launch/PILOT.md). One primary component at a time. These are design recommendations at specific units. A dependency or proof artifact outside the listed scope requires a separate decision. Do not add another implementation by default.

1. **Preserve one attempt.** Apply the short lost-reply trace at Agent Runner #9063, then the actual consumer at #9064. Use the same pattern for Request #9117 and Message Delivery #9253 as the pilot reaches them. Race two authorized decision makers, then test delivery to a muted recipient. A provider acknowledgement never substitutes for the required effect.
2. **Protect main.** Bring the exact-artifact rule to the first Component Tests consumer #9340. When coordinating work, use Branch Health #9081 and PR Check #9098 to agree on one current-attempt rule. First replay a stale green, a green followed by a pending rerun, partial pages and two producers sharing a name. Reserve effort for one repair of shared failures. A queue rerun is no evidence that a flaky test is fixed.
3. **Test high-consequence rules as they arrive.** Review Policy #9113 can prove that editable associations cannot relax requirements. Spend Limits #9153 can prove conservation for a serialized reservation. Build Order #9212 can use the existing impact theorem after the scope amendment. Start with the actual package. Retain a separate theorem only when direct checks leave an important general claim open.
4. **Model the races.** Before distributed effects, apply the two-party pattern to Work Claims #9071, Ticket Handling #9093, Workflow Engine #9131 and Host Capacity #9166. Enumerate message loss, stale revisions, expiry and replay. Change one guard to force the bad execution. Replay the smallest trace against the real protected writer. Keep each model with its contract.
5. **Reuse Rust verification.** Extend the existing Kani harness at Fleet View #9208 if that implementation stays Rust. The two-owner V0 check does not cover explicit releases or unknown claims. If TypeScript is selected, preserve the same fixtures and compare against the independent rule instead.
6. **Extend only for a demonstrated gap.** A cache writer and a reconciliation cursor can each revive an old answer. Give GitHub Access and Repo Events independent tests. A later timer can duplicate an unresolved cleanup. A gateway can misdirect a retry. A publisher can lose authority before promotion. A buffered frame can outlive access. Use the [specific triggers](METHODS.md) before modeling any of these. For Scheduler check exact weighted ordering separately from dispatch and actual service.

**Reuse counterexamples across components.** Branch Health consumes PR Check's rerun cases. Sandbox supplies the last-helper-exit case to Host Capacity. Host Actions replays Work Claims' stale writer. Voice Conversation replays the Request revision case. Executor reuses Runner, Claims and Request cases. Each caller still tests its own effect. A shared example adds no build dependency.

## Stop false greens and growing test debt

[Component Tests](../components/BO-77.md#interfaces) must keep contradictory observations visible. [PR Check](../components/BO-10.md#interfaces) binds the producer and authoritative attempt order on a PR. Outside a PR use the project's equivalent native receipt. A newer success can satisfy a current requirement and still leave a flake to diagnose. An ambiguous ordering cannot close a requirement. See [the exact matching rules](VERIFICATION.md#evidence-across-languages).

- **Before editing** record the nearest existing test and a specific wrong outcome it misses. Extend that case before creating a suite. For a new check, demonstrate its failure on a bad behavior or controlled mutation. Reject copied implementation logic, assertions about incidental formatting, unbounded polling and sleeps standing in for readiness. Test real clocks, browsers, filesystems and services only where those boundaries matter.
- **At review** compare the required test selection before and after the change. Account for removed, renamed, skipped, weakened and newly isolated cases. The project owns changes to requirements. Pin selected cases, specification, checker, input, artifact, environment and revision. Never count an empty selection as a pass. Reuse existing CI output rather than a polling service.
- **At integration** inspect the exact candidate and current base. A missing runner or browser is an infrastructure failure. A reproducible interaction between changes goes to [bisection](BISECT.md). Preserve the first failing trace before a bounded retry. Merge candidates based on a superseded tip need fresh evidence. Stop affected landings on unresolved required failures while unrelated analysis continues.
- **During recovery** identify one owner and one repair per shared failure. Expired or ownerless exclusions go to review. Require an explicit, revocable exception for reduced coverage. Account for all affected cases, including new wildcard matches, before lifting any exclusion. [The snapshot](TEST-HEALTH.md) found 17 ExUnit exclusions selecting 26 locations across 13 closed tickets. The snapshot shows review debt. Estimating a trend needs repeated observations.

## How a project uses the factory

[Build Order](SKILLS.md#aiur-build-order-proof) scopes a disputed property. The [Verify skill](SKILLS.md#aiur-verify) can also be used directly from a project. Its own CI can supply the report without Runner, GitHub, an Executor or an Aiur service. [Review Policy](../components/BO-14.md) applies the project's requirements. [Merge Queue](../components/BO-11.md) needs current evidence on the actual candidate. [Analytics and Optimize](OPTIMIZE.md) can propose a change to the owner after measuring the impact. No automatic adoption.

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
