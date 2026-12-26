# Reviewing a change with Verify

**26 December 2026** · [Decision](../../spec/verify.md) · [Scope of the implementation](https://github.com/aiur-team/aiur/issues/9544) · [Specification work](https://github.com/aiur-team/aiur/issues/9553)

A reviewer needs to answer three questions. What could this change break? Which behavior did the checker actually examine? What still depends on trust?

## What other tools show

These are observations from published manuals, examples and screenshots. No live services, project uploads or product benchmarks were used.

| Tool | What the reader sees | Decision for Aiur |
| --- | --- | --- |
| [Lean Blueprint](https://teorth.github.io/pfr/blueprint/dep_graph_document.html) and its [authoring conventions](https://github.com/PatrickMassot/leanblueprint) | Dependencies between statements. The status of a statement and of its proof can differ. | Label a written specification separately from the evidence for it. Identify links supplied by a person. Never report them as solver output. |
| [Lean InfoView](https://github.com/leanprover/vscode-lean4/blob/master/vscode-lean4/manual/manual.md#infoview) and [axioms](https://lean-lang.org/doc/reference/latest/Axioms/#print-axioms) | The selected goal, its assumptions and messages can stay pinned while the reader inspects another goal. An axiom report can expose an unfinished proof. | Keep the rule visible while stepping through evidence. Disclose unproved assumptions. A placeholder cannot count as a finished argument. |
| [Dafny](https://dafny.org/blog/2023/10/27/proof-dependencies/) | [A green run with warnings](https://dafny.org/blog/assets/images/proof-dependencies/vacuous-vscode.png) for contradictory assumptions. An unrelated specification can also leave real behavior unconstrained. | A positive witness and a broken variant must exercise the intended rule. Leave warnings visible on a green native run. |
| [TLC traces](https://tla.msr-inria.inria.fr/tlatoolbox/doc/model/executing-tlc.html#error-view) and [statistics](https://tla.msr-inria.inria.fr/tlatoolbox/doc/model/results-page.html#statistics) | Nested values change along a trace. A transition generating no states can expose an overly strict model. | Explain the first relevant change in state. Show the action, values before and after, and the violated rule. Keep unreachable required actions visible. |
| [Alloy 6](https://alloytools.org/alloy6.html#extended-visualizer) · [visualizer](https://alloytools.org/image/visualizer6.png) | Adjacent states, a trace strip and alternate continuations from a shared prefix. Scope and time horizon constrain the result. | Reuse a shared starting point. Separate the actual run from a deliberately broken alternative. Mark loops only where the report supplies a loop. |
| [Kani 0.68 results](https://github.com/model-checking/kani/blob/kani-0.68.0/docs/src/verification-results.md#verification-summary) · [playback limits](https://github.com/model-checking/kani/blob/kani-0.68.0/docs/src/reference/experimental/concrete-playback.md#limitations) | The example has zero failed checks, 41 unreachable checks and zero of one coverage goals satisfied. Playback depends on the failure, version and flags. | Count required witnesses separately. Preserve tool version, inputs and bounds. Reading an example never means it was replayed against the product. |
| [Certora reports](https://docs.certora.com/en/latest/docs/prover/dashboard/report.html) | The call trace can expose unexpected storage changes. An abstraction of an external call can explain an apparent fault. | Identify the model boundary. Show whether the same input failed against real code. A model counterexample needs investigation. |
| [GitHub Checks](https://docs.github.com/en/rest/checks/runs#create-a-check-run) and [Codecov](https://docs.codecov.com/docs/pull-request-comments) | A summary tied to a commit can link to details and annotate affected lines. Patch coverage draws attention to changes. | Start with the changed obligations. Link to code at the exact revision. Preserve the existing result when someone only opens a report. |

## How to use it in review

The [25 December comparisons](../2026-12-25-component-proofs/README.md) found a real trap. A result for the right bytes could still be from the wrong producer. Another trap is deciding the evidence matches **before** finding the latest attempt.

| Example for one PR head | What to display |
| --- | --- |
| Trusted attempt 1 exercises four permission combinations | Bounded check · 4 of 4 · the tested operation and artifact |
| Attempt 2 starts in that job | Waiting · attempt 1 remains historical |
| Attempt 2 checks only two combinations | Unverified · required domain shrank from 4 to 2 |
| A different producer reports four passes | No change to the authorized job |
| A new complete attempt restores the domain and rejects the broken variant | Bounded check · show which assumption changed and where the count came from |

This is an illustrative trace. A proposal to shrink a domain needs review, even if a new check would be green under it. Keep prior evidence tied to the prior revision. A missing comparison is unknown. Show a source diff only when both revisions, scopes and access grants are known.

### Display order

1. **PR summary** — Changed rule, result, evidence kind, revision, useful count with unit, and most important limit. Flag a lost witness, new assumption or smaller domain before a link to details. A theorem about a model and a check of a package deserve different rows.
2. **Focused diagram** — One decision, its inputs and the relevant outcomes. Give an actual fault priority. Label a negative control as an intentional change. Keep the selected state stable. On a phone, stack the same information in reading order. Use Aiur's existing Archify conventions for authored diagrams. Preserve text and keyboard access.
3. **Inspect** — Show what changed, who supplied the observation and what remains outside the check. Offer a trusted source location and a replay recipe only where available. Distinguish an authored explanation from a recorded trace. Keep raw logs and secrets out of the projection.
4. **Whole project** — Start from the affected rules. Expand neighbors on demand. Summing state counts from unrelated tools or publishing a percent of “proved code” would misrepresent the evidence.

The [Verify boundary](../../spec/verify.md) owns the projection. PR Check chooses the current evidence. Review Policy and Merge Queue retain their decisions. No new GitHub write, check requirement, dependency, background agent or hosted upload follows from this study.
