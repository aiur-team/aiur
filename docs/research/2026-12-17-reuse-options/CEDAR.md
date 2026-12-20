# How Cedar checks its Rust implementation against Lean

**Source audit · 19 December 2026.** I traced one authorization decision through [Cedar's model][spec], [Rust implementation][rust], test generators, comparators and public pull request workflows. I also checked two merged fixes. This is a static review. It establishes what the checks cover. I did not run Cedar's suite, inspect private release gates or measure its defect rate.

**Recommendation for Aiur.** Borrow the separation of specification, proof, implementation comparison and regression replay. Start with [Build Order's ticket impact rule][impact]. Keep Cedar itself out of the dependency graph unless a project independently needs its authorization language.

## What is proved and what is tested

1. **Specify the observable answer.** Cedar's [executable Lean definition][spec] allows a request when at least one permit matches and no forbid matches. It also reports determining and erroring policy IDs. The model proves [forbid precedence][forbid], [default denial][deny] and [independence from policy order and duplication][order] for equivalent policy collections.
2. **Keep the production code independent.** [Rust][rust] evaluates policies, tracks partial results and produces a concrete response. A proof about the Lean function leaves the Rust translation, data conversions and executable to check.
3. **Generate related inputs.** In one [attribute-based test family][gen], a schema drives a hierarchy, a policy and eight requests. The generator sets maximum depth and width to three. Both [type-directed][typed] and [undirected][plain] targets exist. These bounds limit the inputs sampled by this generator.
4. **Define agreement precisely.** The [authorization comparison][compare] runs the Rust authorizer and the Lean adapter on the same request, policy set and entities. The [adapter][mode] selects erroring policy IDs for comparison. Exact error prose can differ. If Lean reports an unknown extension function, this path returns the Rust result without asserting agreement. [Issue #175][unknown] explains the parser versus evaluator difference.
5. **Count exclusions.** The [validation fuzz path][val] explicitly requests agreement on both valid and invalid cases. It discounts a Rust-only action diagnostic and skips some rejected template cases because of a [known modeling difference][template]. An agent reading only the adapter's declared preference would miss the call-site override. A green run gives no evidence of equivalence for skipped cases.

## How those checks reach a pull request

| Surface | Evidence in the reviewed revisions | Lesson for Aiur |
| --- | --- | --- |
| Proof coverage | The [spec workflow][proofci] builds proofs. Its [lint driver][lint] checks that proof files are recursively imported. | Detect accidentally disconnected obligations. Also check that the intended statement and allowed assumptions stayed fixed. |
| New input exploration | [Spec PRs][enable] enable a [short fuzz run][runfuzz]. The [driver][smoke] asks for eight runs per declared target, checks reported completions and limits the suite to 900 seconds. [Rust's downstream caller][down] leaves this [optional step][optional] off by default. | Confirm which job actually ran. Count actual comparisons independently of fuzzer executions. Keep longer campaigns separate. |
| Stable replay | [Corpus generation][corpus] minimizes redundant seeds. [Rust's corpus test][ignore] is ignored by default due to runtime. A [dedicated integration workflow][run] unpacks the corpus and explicitly runs ignored tests. [Lean's integration job][leanrun] consumes the same corpus format. | A slow test can move to an explicit check with an owner and evidence. Track coverage on the actual candidate and record resolved revisions for the package, model and corpus. |
| Expected results | The [type-directed export][dump] rewrites the policy ID for replay and recomputes saved responses with the Rust authorizer. | A recorded result catches future changes. Its origin matters. Require independent review before treating a changed output as intended. |

## Two real failures worth repeating in miniature

- [Cedar #713][fix] changed the Lean-side Protobuf decoding of decimal, datetime and duration after differential testing. A mismatch can be in the adapter. Preserve the serialized input and inspect each decoded value before assigning a production fix.
- [Cedar #854][transform] corrected tests that sent Rust-transformed policies to Lean, which then transformed them again. Both implementations now start from the original policies on those paths. A shared preprocessor can conceal the very mistake the comparison is meant to detect.

## Smallest transfer to Aiur and its customers

Give both readers the **original input**. For Build Order, include an eligible dependent with duplicate edges to A, a second dependent waiting on A and B, and a paused dependent waiting on A. Delivering A frees one ticket. Removing only the pause makes it two. Preserve project, generation, milestone and eligibility through each decoder. A restricted or partial snapshot must remain unavailable. The [current theorem][model] begins after validation. Test malformed keys, missing coverage and duplicate dependent rows at the reader boundary separately.

For a downstream editor, replay a saved command twice through the shipping package. The specification can require a single visible revision. A second client reading after a crash exercises the real store. An isolated theorem cannot demonstrate that recovery.

Use a small fixed corpus on affected changes, including previous failures. Run exploratory generation under a separate budget. Save the failing bytes, seed, tool versions, first outcome and minimized reproducer. Re-run identical input before calling a failure flaky. Report generated, rejected, skipped, compared and disagreeing cases separately. Fail a required comparison with zero coverage of its required cases. Route results through [existing project evidence][process]. No additional service is needed.

[impact]: ../2026-12-15-aiur-v1-component-review/implementation/integration/IMPACT.md#one-stateless-calculation
[model]: probes/TicketImpact.lean
[process]: ../2026-12-15-aiur-v1-component-review/implementation/integration/VERIFICATION.md#one-procedure-for-any-repository
[unknown]: https://github.com/cedar-policy/cedar-spec/issues/175
[template]: https://github.com/cedar-policy/cedar-spec/issues/945
[fix]: https://github.com/cedar-policy/cedar-spec/pull/713/files
[transform]: https://github.com/cedar-policy/cedar-spec/pull/854
[spec]: https://github.com/cedar-policy/cedar-spec/blob/b182068fb59ab06789b565e177156b7abceeafce/cedar-lean/Cedar/Spec/Authorizer.lean#L29-L62
[rust]: https://github.com/cedar-policy/cedar/blob/37a8eb46fb16d68e232997d693855960e0c42e1b/cedar-policy-core/src/authorizer.rs#L72-L162
[forbid]: https://github.com/cedar-policy/cedar-spec/blob/b182068fb59ab06789b565e177156b7abceeafce/cedar-lean/Cedar/Thm/Authorization.lean#L66-L77
[deny]: https://github.com/cedar-policy/cedar-spec/blob/b182068fb59ab06789b565e177156b7abceeafce/cedar-lean/Cedar/Thm/Authorization.lean#L93-L103
[order]: https://github.com/cedar-policy/cedar-spec/blob/b182068fb59ab06789b565e177156b7abceeafce/cedar-lean/Cedar/Thm/Authorization.lean#L154-L166
[gen]: https://github.com/cedar-policy/cedar-spec/blob/b182068fb59ab06789b565e177156b7abceeafce/cedar-drt/fuzz/src/abac.rs#L33-L85
[typed]: https://github.com/cedar-policy/cedar-spec/blob/b182068fb59ab06789b565e177156b7abceeafce/cedar-drt/fuzz/fuzz_targets/abac-type-directed.rs#L33-L56
[plain]: https://github.com/cedar-policy/cedar-spec/blob/b182068fb59ab06789b565e177156b7abceeafce/cedar-drt/fuzz/fuzz_targets/abac.rs#L34-L52
[compare]: https://github.com/cedar-policy/cedar-spec/blob/b182068fb59ab06789b565e177156b7abceeafce/cedar-drt/src/tests.rs#L73-L143
[mode]: https://github.com/cedar-policy/cedar-spec/blob/b182068fb59ab06789b565e177156b7abceeafce/cedar-lean-ffi/src/lean_ffi/test_implementation.rs#L185-L193
[val]: https://github.com/cedar-policy/cedar-spec/blob/b182068fb59ab06789b565e177156b7abceeafce/cedar-drt/src/tests.rs#L145-L248
[proofci]: https://github.com/cedar-policy/cedar-spec/blob/b182068fb59ab06789b565e177156b7abceeafce/.github/workflows/ci.yml#L49-L60
[lint]: https://github.com/cedar-policy/cedar-spec/blob/b182068fb59ab06789b565e177156b7abceeafce/cedar-lean/lakefile.lean#L65-L102
[enable]: https://github.com/cedar-policy/cedar-spec/blob/b182068fb59ab06789b565e177156b7abceeafce/.github/workflows/ci.yml#L95-L102
[smoke]: https://github.com/cedar-policy/cedar-spec/blob/b182068fb59ab06789b565e177156b7abceeafce/cedar-drt/smoke_fuzz.py#L11-L75
[down]: https://github.com/cedar-policy/cedar/blob/37a8eb46fb16d68e232997d693855960e0c42e1b/.github/workflows/build_downstream_deps.yml#L23-L28
[optional]: https://github.com/cedar-policy/cedar-spec/blob/b182068fb59ab06789b565e177156b7abceeafce/.github/workflows/build_and_test_drt_reusable.yml#L3-L9
[runfuzz]: https://github.com/cedar-policy/cedar-spec/blob/b182068fb59ab06789b565e177156b7abceeafce/.github/workflows/build_and_test_drt_reusable.yml#L115-L129
[corpus]: https://github.com/cedar-policy/cedar-spec/blob/b182068fb59ab06789b565e177156b7abceeafce/cedar-drt/create_corpus.sh#L25-L35
[ignore]: https://github.com/cedar-policy/cedar/blob/37a8eb46fb16d68e232997d693855960e0c42e1b/cedar-testing/tests/cedar-policy/corpus_tests.rs#L17-L43
[run]: https://github.com/cedar-policy/cedar/blob/37a8eb46fb16d68e232997d693855960e0c42e1b/.github/workflows/run_integration_tests_reusable.yml#L33-L76
[leanrun]: https://github.com/cedar-policy/cedar-spec/blob/b182068fb59ab06789b565e177156b7abceeafce/.github/workflows/run_integration_tests_reusable.yml#L48-L72
[dump]: https://github.com/cedar-policy/cedar-spec/blob/b182068fb59ab06789b565e177156b7abceeafce/cedar-drt/fuzz/fuzz_targets/abac-type-directed.rs#L58-L84
