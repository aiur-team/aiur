# When should the factory ask for a proof?

**19 December 2026 · Proposed practice for Aiur and projects using it.** Give the existing planning, testing and review steps one shared procedure. Keep the statement in the project that owns the behavior. No new component, ticket state, default dependency or universal merge check. The [research replays][replay] run independently of Aiur.

**The main finding.** An agent can change both a rule and the definition of correctness, then supply a valid proof. We reproduced this with paused tickets. Freeze the intended behavior separately from the proposed change. Keep the checker independent of the agent's success message.

[Rollout and evidence](ASSURANCE.md) · [78 candidate operations](METHODS.md) · [Cedar source audit](../../../2026-12-17-reuse-options/CEDAR.md) · [Language choices](../../../2026-12-17-reuse-options/VERIFIERS.md) · [Flaky tests and main](TEST-HEALTH.md)

## Choose by the question

| Question | Smallest useful check | What the result covers |
| --- | --- | --- |
| Does an agent still get the right answer after reconnecting? | [Runner disconnect exercise](../launch/PROVIDER.md#smallest-discriminating-exercise) with an independent reader | Observed provider behavior. A theorem alone cannot establish which worker actually started. |
| Which worker can still publish after a transfer? | [TLA+ and TLC, followed by a storage replay](../../../2026-12-17-reuse-options/probes/CLAIMS.md) | All interleavings of the declared finite model. Replay the short failing order against the chosen destination to check the assumed atomic step. |
| Could a delayed resume clear a newer pause? | [TypeScript replay](../../../2026-12-17-reuse-options/probes/TYPESCRIPT.md) with explicit revisions and a deliberately weak guard | The histories tested and, for a completed finite check, the stated model. Repeat against the shared writer. |
| Does this rule hold for any number of tickets? | [Lean 4][lean] theorem over a small executable reference model | All inputs in the mathematical statement. Compare the model with the package separately. |
| Can any supported integer value break this Rust function? | [Kani][kani] harness calling the real function with symbolic inputs | All permitted values for that harness, subject to its assumptions, types, loop coverage and tool support. |
| Can guarantees about the source reach machine code? | [Rattle and AnTT][rattle] research | For supported proved programs, the backend connects its intermediate representation to a modeled x86-64 Linux executable. [Current limitations][limits] rule it out for the pilot. |
| Is the preview understandable, or does a CLI resolve the expected workspace? | Human review or a direct consumer test | The actual user-facing outcome. Stop here if it answers the question. |

Lean is both a programming language and a proof assistant. In Anthropic's design **AnTT** fills the proof-assistant role. Rattle is the systems language whose functions carry contracts. Kani lets a Rust owner keep one implementation. Choose a tool only when it addresses a specific risk.

## Two experiments that change the workflow

### Build Order with Lean

For [one authorized snapshot](IMPACT.md#one-stateless-calculation), each row represents one distinct dependent. It has an eligibility flag and a list of unmet milestones. Define the reference answer by removing every occurrence of the selected milestone and checking readiness again. The candidate gives one credit only to an eligible ticket with a nonempty list containing just that milestone, even if repeated.

[Lean proved][model] for any finite list of these rows and any target that **ready after = ready before + total credits**. This includes duplicates within a row, other blockers, holds and already-ready work. The caller still has to supply one row per dependent, correct key identities and complete, current permissions. An incomplete snapshot remains unavailable.

Two incorrect changes, counting duplicate edges and dropping eligibility from the candidate, left proof obligations unsolved. Dropping eligibility from **both** the candidate and reference made the theorem provable again. [Lake's comparator][comparator] rejected that solution against the frozen challenge. [Six kernel checks passed on the original][accepted]. [The altered version failed statement comparison][drift]. The same researcher prepared both sides of this exercise. A project's independent reviewer still has to validate the original meaning.

For a future TypeScript implementation, follow [Cedar's example][cedar]. Run both the reference and packed component against the same generated cases. Include a held ticket with its last prerequisite, a repeated edge, a second blocker and changed scope. Preserve the smallest disagreement as a regression. The [earlier plan replay](IMPACT.md#replay-on-the-real-plan) covers 557 target comparisons. Neither experiment proves a future package.

### Fleet View with Kani

The [harness][harness] calls [V0 Rust][rust] directly. With exactly two reports for different fixed owners, Kani checked every pair of unsigned 64-bit generations in both orders. The newer owner wins. A tie returns no owner. This says nothing about parsing, releases, missing inputs or three machines. [The earlier replay][prior] shows why a blank answer still needs a reason in V1.

A false assertion that there is always an owner produced a concrete tie. An intentionally insufficient loop bound also exited with status 1. Only the first disproved a property. The second left the result unknown. A factory that reads only exit status would send an agent to fix correct code.

## One procedure for any repository

Use the [shared counterexample rule][rule] when an incorrect decision has material consequences and examples leave a meaningful gap. A project with an existing verifier invokes it directly. These are proposed uses of existing V1 responsibilities.

1. **Plan.** [Build Order](SKILLS.md#aiur-build-order-proof) asks for one checkable invariant, the smallest input that would violate it, a positive example, a cheaper alternative and a stop budget. Skip proof work for ordinary presentation, integration and one-off changes unless project policy already requires it.
2. **Freeze.** The project owner or an independent reviewer approves the property, admissible inputs, assumptions, scope and verifier from a trusted revision. Keep them outside the solver's write scope. For Kani this includes the harness, assumptions, stubs, assertions and bounds. For Lean include imported definitions, allowed axioms and the challenge. A changed requirement needs a visible review. Routine proof repairs can proceed independently.
3. **Check.** The project runs its pinned native tool in an isolated job without deployment credentials. Recheck affected changes to the requirement, implementation, relevant transitive dependencies, checker or policy. Keep required checks on the exact candidate. Reject stale evidence. For unreviewed Lean solutions use a clean, sandboxed [challenge comparison][comparator]. Include one deliberately incorrect case when introducing or materially changing the check.
4. **Connect to delivery.** [Component Tests](../components/BO-77.md) exercises the packed artifact and relevant live boundary. Compare reference and implementation on shared inputs where they differ. A failed comparison supplies a regression test. Keep model proof, bounded code verification, package comparison and live observation separately labeled.
5. **Report.** [PR Evidence Check](../components/BO-10.md#interfaces) binds each result to the repository, tested head, scope, trusted producer, attempt and artifact digest. Keep the property ID, trusted revision, tool version, actual target, assumptions, bounds and report in that artifact. A changed head or superseded attempt requires fresh evidence. A self-reported pass cannot close the gap.
6. **Decide.** [Review Policy](../components/BO-14.md) sets the requirement. [Merge Queue](../components/BO-11.md) consumes it. A counterexample goes to the responsible owner. A changed statement goes to review. A timeout, insufficient bound or unavailable checker gives unknown. Do not retry indefinitely, weaken assertions or silently downgrade a required check. Optional experiments never hold unrelated deliveries. Record any exception through existing project authority.

### A finite TypeScript check

1. Use the existing direct test first. For an unresolved protocol race, start with the seven examples in the [TypeScript study](../../../2026-12-17-reuse-options/probes/TYPESCRIPT.md). Official TLC remains the reference for our two existing TLA+ models.
2. Freeze the actual actions, parameter domains and effective flags. Include both sides of a disputed boundary. A TypeScript `number` annotation alone does not ensure that a checker tries revisions 4 and 5.
3. Require a witness for the permitted effect. Temporarily forbid that effect and check that the model can violate the prohibition. Then weaken the guard and require a violation of the original property. Check both traces independently.
4. If a required action was skipped, never reached or checked with a smaller domain, mark that claim unverified. Keep a passing direct test as separate evidence. Replay the failure on the actual package and storage or provider boundary.

TLA-ts remains an optional manual comparison subject to its [license and coverage limits](../../../2026-12-17-reuse-options/probes/TYPESCRIPT.md#package-and-trust-boundary). No project acquires a new required check. Use the same procedure with a repository’s own finite checker.

### Evidence across languages

**Keep the rule with the project.** Teach the agent to find an existing check in the repository's instructions, package tests and trusted CI. Project skills can explain domain assumptions and point to one reviewed example. Load the relevant tool instructions only for that job. A missing tool stays visible. Never install a solver or rewrite the feature by inference.

| Decision in an existing component | Minimum information |
| --- | --- |
| [Build Order](SKILLS.md#aiur-build-order-proof) | Name the behavior, a counterexample, the inputs it covers, the smallest adequate check and the cost limit. Ask what happens one step outside a proposed bound. |
| [Native capability detection](../components/BO-20.md) and [Agent Runner](../components/BO-01.md) | Use the authorized project's existing isolated command or CI job. Check tool version and target support. Preserve the run identity. Unavailable support cannot be represented as success. |
| [Component Tests](SKILLS.md#aiur-component-test-verify) | Use the native report. Record the claim, trusted harness and settings, checked revision, dependencies, artifact, attempt, checker, result and limits. Keep a proof, a finite check, a sampled test and a package observation separate. |
| [PR Evidence](../components/BO-10.md) and [Review Policy](../components/BO-14.md) | Match the approved claim and current candidate against a trusted producer. Different domain, exclusions, flags, harness or solver version require fresh evaluation. An optional unknown stays visible. A required one remains unsatisfied. |

These are review facts in the existing evidence, with a link to the original report. Start with one project-native job. No global proof format, new report database, universal parser or agent-supplied green flag. If a hosted system signs off only on a job, record that observed job outcome. Claim a particular property only when the trusted job binds it.

**One requirement, two projects.** Compare [Dafny and its Node consumer](../../../2026-12-17-reuse-options/probes/TRANSFER.md) with [C and CBMC](../../../2026-12-17-reuse-options/probes/PORTABLE.md). Each project checks a quantity transfer using its own representation and runtime. In C, both versions passed 4,050 small examples. The full-domain check exposed a narrowed sum that let a full stack accept one more item. A restricted harness hid it. Preserve the failing native test. Never transfer a green result between those programs.

**When the feature belongs to Aiur.** Start in the selected implementation language. [Kani and direct tests](../../../2026-12-17-reuse-options/probes/IMPACT-CHECKS.md) both exposed the fourth blocker only when we included it. Use Kani on actual Rust first when symbolic coverage matters. Lean can quantify over arbitrary lists in an independent model. TLC can explore the order of events. Reuse either study selectively. [Agent support](../../../2026-12-17-reuse-options/PROOF-TOOLS.md) alone does not justify maintaining a parallel implementation.

### A downstream example

A game editor wants a retry of the same purchase to award one item. Its project owns that rule. A small model can check the transition on repeated receipt IDs. The built game must still handle two concurrent requests, a crash between award and acknowledgement and replay from another machine. Verify the write at the authoritative store. For a menu color change in that same game, use visual review. Neither task needs a game-specific rule in Aiur.

## When to invest more

Start advisory on one existing high-consequence rule. Compare against direct tests on the same revisions and the same seeded mistakes, including time spent writing and maintaining the specification. Track distinct confirmed defects missed by simpler checks, false alarms, unknowns, human review, agent retries, tokens, cost and time to verified delivery. Count unfinished work. The synthetic controls demonstrate detection. Production defect rates and savings remain unknown.

Promote only selected obligations with repeatable coverage, acceptable cost and an owner. Reconsider a standalone Aiur package if two independent projects repeatedly need the same deterministic operation that native tools and BO-10 cannot supply. A candidate would validate an existing report against a pinned requirement offline. Require a clean standalone consumer and measured benefit before filing work. A new prover, daemon or parallel evidence store would duplicate existing responsibilities.

[replay]: ../../../2026-12-17-reuse-options/probes/FORMAL.md
[model]: ../../../2026-12-17-reuse-options/probes/TicketImpact.lean
[harness]: ../../../2026-12-17-reuse-options/probes/fleet_owner.rs
[accepted]: ../../../2026-12-17-reuse-options/probes/impact-accepted.json
[drift]: ../../../2026-12-17-reuse-options/probes/impact-weakened.json
[prior]: ../../../2026-12-17-reuse-options/RATTLE.md#fleet-view-was-the-deciding-case
[rust]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/gateway/reconcile_policy.rs#L55-L66
[rule]: ../../studies/skills.md#rule-counterexample
[lean]: https://github.com/leanprover/reference-manual/blob/092ba3bdf2ebae459cff7df7be6fce1a8b5e5078/Manual/ValidatingProofs.lean#L30-L46
[comparator]: https://github.com/leanprover/lean4/blob/v4.37.1/src/lake/Lake/CLI/Help.lean#L417-L449
[cedar]: https://github.com/cedar-policy/cedar-spec/blob/b182068fb59ab06789b565e177156b7abceeafce/README.md#L1-L14
[kani]: https://github.com/model-checking/kani/blob/kani-0.68.0/docs/src/tutorial-nondeterministic-variables.md#L1-L7
[rattle]: https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/README.md#L18-L40
[limits]: https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/README.md#L68-L90
