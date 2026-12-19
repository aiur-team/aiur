# Two offline verification experiments

[When to use these checks](../../2026-12-15-aiur-v1-component-review/implementation/integration/VERIFICATION.md) · Linux x86-64 · 19 December 2026

Use a disposable directory for each experiment. Start each section at the Aiur checkout root. These are research fixtures. They add no tools to Aiur or its consumers. Review trusted inputs before running any project code.

## Lean 4 and a frozen ticket rule

Use the [official Lean 4.37.1 toolchain](https://github.com/leanprover/lean4/releases/tag/v4.37.1), commit `6be762c4573d467cf3159beda61a8e74cc269a36`. The release archive used here was `lean-4.37.1-linux.tar.zst` with SHA-256 `dd354d8f12414de3ca9c53290c70c38f4272bd6d6c9b659da24fd3438873bea1`. No Mathlib or project dependencies. Inspect [the model](TicketImpact.lean) before running the direct check.

```sh
lean -DwarningAsError=true docs/research/2026-12-17-reuse-options/probes/TicketImpact.lean
```

The kernel accepted `Impact.exact_gain` with `propext`, `Classical.choice` and `Quot.sound`. We also built the module and replayed it with `lake env leanchecker TicketImpact`. Changing only the credit rule to ignore eligibility or to award the length of the unmet list left unsolved goals. The smallest witnesses are an ineligible row with [1] and an eligible row with [1, 1] for target 1. A proof failure alone does not establish a counterexample.

### Can a passing proof drift?

Use [Lake comparator][lake] in an unprivileged clean Linux environment with working bubblewrap. Run the block twice in fresh shells from the root. Set `variant=original` for the first run and `variant=weakened` for the second. This exercise freezes a known, reviewed copy of the statement **before** the mutation. In real use, obtain the trusted challenge, allowed axioms, build configuration and dependency versions from the reviewer-controlled base. Never construct the challenge from an untrusted solution.

```bash
set -eu
variant=original
base="$PWD/docs/research/2026-12-17-reuse-options/probes/TicketImpact.lean"
echo "3e3eb47de6c1597470b709805e579941309596b53261336d1ec45ed9e201e182  $base" | sha256sum -c -
work=$(mktemp -d)
cd "$work"
printf '%s\n' "$work"
cat > lakefile.toml <<'TOML'
name = "ImpactReview"
[[lean_lib]]
name = "TicketImpact"
[[lean_lib]]
name = "Challenge"
TOML
cat > comparator.json <<'JSON'
{"challenge_module":"Challenge","solution_module":"TicketImpact","theorem_names":["Impact.exact_gain"],"permitted_axioms":["propext","Classical.choice","Quot.sound"]}
JSON
sed -n '1,19p;35,37p;38s/$/ sorry/p' "$base" > Challenge.lean
echo 'end Impact' >> Challenge.lean
cp "$base" TicketImpact.lean
if [ "$variant" = weakened ]; then
  sed 's/if r.eligible \&\&/if true \&\&/g' "$base" > TicketImpact.lean
fi
lean -DwarningAsError=true TicketImpact.lean
lake update
test ! -e .lake
lake comparator --json --paranoid > result.json
```

The challenge deliberately leaves the proof blank with `sorry`. The solution must supply the proof. Never allow `sorryAx` in a solution. Inspect `result.json` even on a nonzero exit.

| Candidate | Direct Lean | Sandboxed comparison |
| --- | --- | --- |
| Approved rule | Accepted | [Accepted](impact-accepted.json). Statement, permitted axioms and all six bundled kernel checks succeeded. |
| Eligibility removed on both sides | Accepted with the same axioms | [Rejected](impact-weakened.json). Definition mismatch at `Impact.credit`. Kernel replays were skipped. |

The second theorem still relates the edited definitions correctly. Both would allow a paused ticket to receive credit. The comparison catches a changed requirement, without judging whether the original was right. If the product intentionally changes, review the new statement separately. If an optimization needs to change the implementation, keep only the observable requirement fixed and let the solver supply a [definition hole][config] with its proof of equivalence.

On this cloud host, direct sandbox startup initially failed at user mapping and then at a missing `/run/user`. These runs were inconclusive. The successful replays used an additional isolated Debian filesystem with empty `/run/user` and `/var`, read-only system utilities and Lean, only the fresh working directory writable on the host, no network and Lake's own sandbox enabled. No host configuration change. Keep the report's sandbox flag, actual stage results and judgement together. A failed setup can also report `sandboxed: true`.

## Kani and the actual Rust function

We used [Kani 0.68.0][kani], CBMC 6.11.0 and its rustc 1.100.0-nightly `8925ea358` on Linux x86-64. A standard [installation][install] exposes `kani`. Our isolated release used the equivalent `kani-driver` entry. The [harness](fleet_owner.rs) imports [the original source][rust] with `include!` so it checks the actual private function without editing the file. Use a clean checkout. The source blob for this run was `07feb05fae203664281380161d5ff42740eb98dc`.

```bash
export AIUR_ROOT="$PWD"
git hash-object src/lib/aiur/gateway/reconcile_policy.rs
scratch=$(mktemp -d)
cp docs/research/2026-12-17-reuse-options/probes/fleet_owner.rs "$scratch/"
cd "$scratch"
kani-driver --harness two_claims fleet_owner.rs
```

In that same scratch directory run these negative controls separately. Both intentionally exit 1. Do not add the entire file as a required green check.

```bash
kani-driver --harness false_always_has_owner -Z concrete-playback --concrete-playback print fleet_owner.rs
```

```bash
sed 's/kani::unwind(4)/kani::unwind(1)/g' fleet_owner.rs > limited.rs
kani-driver --harness two_claims limited.rs
```

| Run | Result | Interpretation |
| --- | --- | --- |
| Two fixed owners, [symbolic generations][any], loop bound 4 | 0 of 266 checks failed. One unreachable formatting guard. | For all 2¹²⁸ pairs of generation values the newer owner wins, a tie gives no owner, and reversing the two reports preserves the answer. This is symbolic reasoning. The check count includes internal guards. |
| Always return an owner | One failed assertion. [Concrete playback][play] printed both generations as 18446744073709551615. | A real counterexample to the deliberately false assertion. The function behaved as intended. |
| Same positive harness, [bound][bound] reduced to 1 | Two failed unwinding assertions, 265 undetermined checks. | Insufficient coverage. No product defect established. Keep unwind checks enabled. |

Kani warned about unsupported caller-location and foreign calls in panic paths. No unsupported-operation check failed in the positive run. Review reachable warnings before relying on a result. No assumption restricts the two generation values. Host names, report count, presence of claims and other fields are fixed. String parsing, missing reports, releases, selection of the progress row, admission and actual cross-machine writes are outside this claim.

[lake]: https://github.com/leanprover/lean4/blob/v4.37.1/src/lake/Lake/CLI/Help.lean#L417-L449
[config]: https://github.com/leanprover/lean4/blob/v4.37.1/src/lake/Lake/CLI/Help.lean#L473-L498
[kani]: https://github.com/model-checking/kani/releases/tag/kani-0.68.0
[install]: https://github.com/model-checking/kani/blob/kani-0.68.0/docs/src/install-guide.md#L22-L42
[any]: https://github.com/model-checking/kani/blob/kani-0.68.0/docs/src/tutorial-nondeterministic-variables.md#L1-L7
[play]: https://github.com/model-checking/kani/blob/kani-0.68.0/docs/src/reference/experimental/concrete-playback.md#L1-L19
[bound]: https://github.com/model-checking/kani/blob/kani-0.68.0/docs/src/reference/attributes.md#L110-L124
[rust]: https://github.com/aiur-team/aiur/blob/ecc9561475f82a4756f7a7d099552ffd4edd63ad/src/lib/aiur/gateway/reconcile_policy.rs#L55-L66
