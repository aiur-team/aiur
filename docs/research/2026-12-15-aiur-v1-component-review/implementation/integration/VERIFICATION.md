# Check one consequential rule

**[Verify](../../../../spec/verify.md)** · Use [`/aiur-verify`](SKILLS.md#aiur-verify) in Aiur or a project it builds. Start with the [decision guide](ASSURANCE.md), then follow [one procedure](#one-procedure-for-any-repository). The former `/aiur-component-test formal` points to the same procedure.

**Why freeze the requirement?** We [reproduced a valid proof of the wrong scoring rule][replay]. A change dropped eligibility from both the candidate and its definition of correctness. Keep the approved statement independent of the solution.

[78 component choices](METHODS.md) · [Languages and alternatives](../../../2026-12-17-reuse-options/VERIFIERS.md) · [Flaky tests and main](TEST-HEALTH.md)

## Design for verification

**Design every component so someone else can check its important decisions.** Start with a direct test. Formal verification stays optional unless the project already requires it. A reader should be able to ask what could go wrong, see the inputs that decide the answer and tell whether the actual effect matched it.

- **State the rule.** Pick one consequential promise. Describe a permitted outcome and the smallest violation. Keep subjective calls with the person or agent. For a design skill, for example, check which reviewed revision the agent used. Leave visual quality to a reviewer.
- **Expose the decision.** Separate the input and expected result from effects such as writing a file or starting a process. Name the premise the caller must establish. An existing example, transition or command transcript can do this. Avoid a second implementation, a new interface or a checker dependency just to express the rule.
- **Check the connection.** Replay the example at the actual boundary. If an assumption is false or the effect is unobservable, identify that gap. The [design rows](METHODS.md) give one starting point per owner. They measure neither implementation readiness nor proof coverage.

### Runner recovery

| Question | What we know |
| --- | --- |
| What must hold? | [Recovering one attempt](../components/BO-01.md#v1-01-c) must never start a second worker while the first submission might still arrive. An empty lookup can precede a delayed start. |
| What did the model check? | [TLC explored 15 states](../../../2026-12-17-reuse-options/probes/RUNNER.md) with lookup alone. It found at most one start. Retrying after an empty lookup allowed two starts. A separate 38-state model assumed the provider atomically deduplicated the same key. Neither model covers time, cancellation, failover or eventual progress. |
| What remains open? | [Exercise the selected adapter](../launch/PROVIDER.md#smallest-discriminating-exercise) with one lost reply and a clean second reader. Count actual starts. Recover the original result or report uncertainty. A finite protocol result leaves TypeScript, the provider and the [installed package](../components/BO-01.md#v1-01-d) unverified. |

For a different repository, apply the [same procedure](#one-procedure-for-any-repository) to its own rule. For example, the [inventory transfer](#a-downstream-example) separates a calculation over coins from a saved game. The project keeps its language, tools, evidence and approval policy.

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

For [one authorized snapshot](IMPACT.md#one-stateless-calculation), remove every occurrence of a selected milestone, then count newly runnable tickets. The [original theorem][model] covers one step per ticket. The [grouped theorem](../../../2026-12-17-reuse-options/probes/GROUPED.md) extends it to any finite number of alternative steps. Two newly runnable steps on one ticket earn one credit. An already-ready sibling makes the credit zero.

Both prove **ready after = ready before + total credits**. The caller still has to supply distinct tickets, correct milestone identities, complete coverage and current permissions. Reject an incomplete snapshot before counting.

Two incorrect changes, counting duplicate edges and dropping eligibility from the candidate, left proof obligations unsolved. Dropping eligibility from **both** the candidate and reference made the theorem provable again. [Lake's comparator][comparator] rejected that solution against the frozen challenge. [Six kernel checks passed on the original][accepted]. [The altered version failed statement comparison][drift]. The same researcher prepared both sides of this exercise. A project's independent reviewer still has to validate the original meaning.

For a future TypeScript implementation, follow [Cedar's example][cedar]. Run both the reference and packed component against the same generated cases. Include a held ticket with its last prerequisite, a repeated edge, a second blocker and changed scope. Preserve the smallest disagreement as a regression. The [earlier plan replay](IMPACT.md#replay-on-the-real-plan) covers 557 target comparisons. Neither experiment proves a future package.

### Fleet View with Kani

The [harness][harness] calls [V0 Rust][rust] directly. With exactly two reports for different fixed owners, Kani checked every pair of unsigned 64-bit generations in both orders. The newer owner wins. A tie returns no owner. This says nothing about parsing, releases, missing inputs or three machines. [The earlier replay][prior] shows why a blank answer still needs a reason in V1.

A false assertion that there is always an owner produced a concrete tie. An intentionally insufficient loop bound also exited with status 1. Only the first disproved a property. The second left the result unknown. A factory that reads only exit status would send an agent to fix correct code.

## One procedure for any repository

**Inputs** · One authorized outcome, the existing test or job, a trusted source for the requirement and a time limit. Read the [counterexample rule][rule] and just the relevant tool reference. Start with a direct example. If it settles the question and there is no stronger requirement, stop.

**Where it lives** · The [skill](https://github.com/aiur-team/aiur/blob/v1/components/verify/SKILL.md) lives in `components/verify/`. The directory points to this procedure. Any project can invoke it directly without an Aiur daemon, PR or agent runner. Keep its property, harness, fixtures and CI job in that repository beside the owner's tests. Trusted project instructions can identify the job. An untrusted branch cannot replace an approved target, install tools or grant permissions by editing a prompt or workflow.

1. **Plan.** [Build Order](SKILLS.md#aiur-build-order-proof) asks for one checkable invariant, the smallest input that would violate it, a positive example, a cheaper alternative and a stop budget. Skip proof work for ordinary presentation, integration and one-off changes unless project policy already requires it.
2. **Freeze.** The project owner or an independent reviewer approves the property, admissible inputs, assumptions, scope and verifier from a trusted revision. Keep them outside the solver's write scope. For Kani this includes the harness, assumptions, stubs, assertions and bounds. For Lean include imported definitions, allowed axioms and the challenge. A changed requirement needs a visible review. Routine proof repairs can proceed independently.
3. **Check.** The project runs its pinned native tool in an isolated job without deployment credentials. Recheck affected changes to the requirement, implementation, relevant transitive dependencies, checker or policy. Keep required checks on the exact candidate. Reject stale evidence. For unreviewed Lean solutions use a clean, sandboxed [challenge comparison][comparator]. Include one deliberately incorrect case when introducing or materially changing the check.
4. **Connect to delivery.** [Component Tests](../components/BO-77.md) exercises the packed artifact and relevant live boundary. Compare reference and implementation on shared inputs where they differ. A failed comparison supplies a regression test. Keep model proof, bounded code verification, package comparison and live observation separately labeled.
5. **Report.** [PR Check](../components/BO-10.md#interfaces) binds each result to the repository, tested head, scope, trusted producer, attempt and artifact digest. Keep the property ID, trusted revision, tool version, actual target, assumptions, bounds and report in that artifact. A changed head or superseded attempt requires fresh evidence. A self-reported pass cannot close the gap.
6. **Decide.** [Review Policy](../components/BO-14.md) sets the requirement. [Merge Queue](../components/BO-11.md) consumes it. A counterexample goes to the responsible owner. A changed statement goes to review. A timeout, insufficient bound or unavailable checker gives unknown. Do not retry indefinitely, weaken assertions or silently downgrade a required check. Optional experiments never hold unrelated deliveries. Record any exception through existing project authority.

**Return** · Give the claim, verdict, domain, original report reference and remaining package or live check. Return the shortest failing trace or unmet goal to the affected step. A timeout or open proof goal is inconclusive. Retain the first failure. Stop repeated attempts without new evidence or remaining budget.

### A finite TypeScript check

1. Use the existing direct test first. For an unresolved race, pick the nearest [protocol example](METHODS.md) and read the [TypeScript study](../../../2026-12-17-reuse-options/probes/TYPESCRIPT.md). Official TLC is the reference for the TLA+ models.
2. Freeze the actual actions, parameter domains and effective flags. Include both sides of a disputed boundary. A TypeScript `number` annotation alone does not ensure that a checker tries revisions 4 and 5.
3. Require a witness for the permitted effect. Temporarily forbid that effect and check that the model can violate the prohibition. Then weaken the guard and require a violation of the original property. Check both traces independently.
4. If a required action was skipped, never reached or checked with a smaller domain, mark that claim unverified. Keep a passing direct test as separate evidence. Replay the failure on the actual package and storage or provider boundary.

TLA-ts remains an optional manual comparison subject to its [license and coverage limits](../../../2026-12-17-reuse-options/probes/TYPESCRIPT.md#package-and-trust-boundary). No project acquires a new required check. Use the same procedure with a repository’s own finite checker.

### Evidence across languages

**One existing job is enough.** Read the project's trusted test result directly if that answers the question. Use [`tests.assess`](../components/BO-77.md#interfaces) only when combining evidence for a candidate. The reducer compares supplied evidence. It never installs a solver or trusts the worker's declaration of success.

| Responsibility | Minimum information |
| --- | --- |
| [Build Order](SKILLS.md#aiur-build-order-proof) | Name the behavior, a counterexample, the inputs it covers, the smallest adequate check and the cost limit. Ask what happens one step outside a proposed bound. |
| [Native capability detection](../components/BO-20.md) and [Agent Runner](../components/BO-01.md) | Use the authorized project's existing isolated command or CI job. Check tool version and target support. Preserve the run identity. Unavailable support cannot be represented as success. |
| [Component Tests](SKILLS.md#aiur-component-test-verify) | Use the native report. Record the claim, trusted harness and settings, checked revision, dependencies, artifact, attempt, checker, result and limits. Keep a proof, a finite check, a sampled test and a package observation separate. |
| [PR Check](../components/BO-10.md) and [Review Policy](../components/BO-14.md) | Match the approved claim and current candidate against a trusted producer. Different domain, exclusions, flags, harness or solver version require fresh evaluation. An optional unknown stays visible. A required one remains unsatisfied. |

### Match the approved check

Use native reports and existing case identities. A `checkRef` identifies the independently approved statement and effective checker settings. It resolves to immutable inputs through a trusted caller. No shared solver API, mandatory report format or new evidence store.

- **Case.** A `CaseId` identifies one operation, environment and evidence kind. For a formal requirement bind the approved `checkRef`. Pin subject, admissible inputs, exclusions, harness, dependencies, tool versions, flags, producer and bounds. Identify the actual model, source or binary. Record which delivery it accompanies without extending a statement about a model to the deployed code.
- **Observation.** Verify the effective plan, actual subject, revision, digest, producer, run, attempt, order and original report through a trusted native reader. A green upload job authenticates no property. A reference copied from a worker message carries no authority.
- **Attribution.** When workers share a resource, test one allowed independent effect and the same effect delegated by the action under test. Isolate the resource or use a [controlled trace](../../../2026-12-17-reuse-options/probes/ATTRIBUTION.md) through completion. A total alone leaves the cause unknown. Preserve a failed check even if its cause is unclear.
- **Coverage.** A `fixture` is a controlled example, `live` observes a required environment, `model` checks a finite instance, `bounded` checks code under limits and `theorem` proves the stated definitions under assumptions. Generated or differential samples stay examples. Liveness needs a separate property and assumptions.
- **Independence.** Compare a model or generated module to the packaged behavior separately. Check real storage, provider and user effects at their owners. One run may return several reports. Each satisfies only its own requirement.

| Observation | Required case |
| --- | --- |
| Trusted, complete, uncontested current success matching all inputs | Passed for that scope |
| Counterexample to the approved rule or failed required comparison | Failed. Preserve the trace even after repair. |
| Skip, timeout, wrong artifact, changed bound, missing target, insufficient unwinding, stale report or unresolved goal | Unverified. Name the gap. |
| Newer attempt pending or attempt order unknown | Unverified. Retain original failures and never pick a winner by arrival time. |
| Conflicting contents with one observation identity | Reject as `invalid_evidence` with no partial verdict. |

Partition required cases exactly once. No selected cases means no coverage claim. [PR Check](../components/BO-10.md#interfaces) selects current evidence on a PR. A standalone caller supplies equivalent producer and ordering facts. A required failure or unknown leaves only that requirement unmet. An advisory counterexample prompts review. A check cannot authorize publication.

The [matching theorem and two broken controls](../../../2026-12-17-reuse-options/probes/EVIDENCE.md) cover the last comparison after trust and freshness are established. Challenge the actual consumer with the same digest and a changed harness, a proof offered as a live result and a newer pending rerun. Restore the exact success as a positive control.

**One requirement, two projects.** Compare [Dafny and its Node consumer](../../../2026-12-17-reuse-options/probes/TRANSFER.md) with [C and CBMC](../../../2026-12-17-reuse-options/probes/PORTABLE.md). Each project checks a quantity transfer using its own representation and runtime. In C, both versions passed 4,050 small examples. The full-domain check exposed a narrowed sum that let a full stack accept one more item. A restricted harness hid it. Preserve the failing native test. Never transfer a green result between those programs.

**When the feature belongs to Aiur.** Start in the selected implementation language. [Kani and direct tests](../../../2026-12-17-reuse-options/probes/IMPACT-CHECKS.md) both exposed the fourth blocker only when we included it. Use Kani on actual Rust first when symbolic coverage matters. Lean can quantify over arbitrary lists in an independent model. TLC can explore the order of events. Reuse either study selectively. [Agent support](../../../2026-12-17-reuse-options/PROOF-TOOLS.md) alone does not justify maintaining a parallel implementation.

### A downstream example

A game project wants item transfers to conserve the total, accept an exact fill and reject overflow without changing either stack.

1. The game owns `tests/inventory/` and an existing `inventory-contract` CI job. Its contributor guide names the rule, supported widths and trusted command. These are example paths. There is no new Aiur config key.
2. Freeze the domain. Try a legal transfer and a full stack receiving one item. A C project can check its arithmetic with CBMC. A Dafny project can verify the source and independently test the generated module. Follow the project's path.
3. A report on inputs up to 10 cannot satisfy a 16-bit requirement. Keep it unverified. A concrete overflow violating the intended assertion is a failure. Preserve the input in the game's test suite.
4. Install the same build. Move three coins into a pouch with three slots left. Refuse four from the original state. Check simultaneous moves, save, reload and lost replies at the actual game store. A proof of arithmetic cannot establish one award after disconnect.

Apply the same procedure to Aiur's cache generation or impact count. Save a regression next to the affected package. The game's inventory policy remains with the game.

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
