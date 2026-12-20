# Does checking Rust remove the need for Lean?

**20 December 2026 · One Build Order rule, three checks.** Keep the planned TypeScript implementation for [ticket impact](../../2026-12-15-aiur-v1-component-review/implementation/integration/IMPACT.md). This experiment uses a synthetic Rust function for comparison. It adds no product dependency. Kani is a development verifier with its own compiler and CBMC. A downstream consumer need not install it.

## Which tickets become ready?

For one otherwise eligible ticket, deliver target 0. The ticket was waiting on `[0,0,0,1]`. It still needs 1, so the credit is zero. Suppose an optimization inspects only the first three entries. It wrongly reports a credit of one. A list of length three cannot expose this mistake, even if every identifier can take every machine value.

The [Rust fixture](impact_compare.rs) computes readiness before delivery and after discarding all matching entries. It checks that the increase agrees with credit. We injected the same three-entry cutoff into the credit calculation of the [previous Lean model](TicketImpact.lean). Both reference observations inspect the full input.

| Independent question | Original | Deliberate cutoff |
| --- | --- | --- |
| Does a direct Rust test cover all equality patterns up to length four? | All 62 cases passed across both eligibility values. | Passed the first 30 cases through length three. Failed on a length-four row. |
| Does Kani cover all admitted `u64` identifiers for this row? | Zero of 101 checks failed with lengths 0–4. | Zero failed at 0–3. With 0–4, the assertion failed. Concrete playback showed three matches followed by a different ID. |
| Does Lean check the rule for arbitrary finite lists of rows and prerequisites in the model? | `Impact.exact_gain` checked. | The proof stopped at an unsolved goal. A separate decidable example **refuted** the changed claim at `[0,0,0,1]`. |

The ordinary test uses only 0 and 1 because this function only compares each ID with the target. That reduction would be inadequate for a function using arithmetic on IDs. The bounded Kani harness independently chooses the target, entries and eligibility, checks one row, assumes an array length limit and uses unwind 6. Kani's internal checks include unwinding. **All completed within that bound.** The deliberate miss is an input restriction, a different problem from an [insufficient unwind](FORMAL.md#kani-and-the-actual-rust-function). The run warned about test configuration, compiler features, caller location and foreign calls. One internal guard was unreachable. No unsupported operation failed.

Lean's statement also covers the sum across arbitrary rows. It assumes natural-number arithmetic, validated rows and a faithful representation of the input. It establishes nothing about a TypeScript decoder, overflow in fixed-width accumulators or the Rust binary. The deliberate cutoff tests the strength of each check. It was never a reported production bug.

## Adoption decision

- Keep the small direct cases in the implementation language, including the fourth blocker. On this mistake the ordinary test did as well as bounded checking at the same length.
- Use Kani for high-impact Rust decisions with a justified domain, especially fixed-width arithmetic or a small fixed number of reports. Freeze the harness and its assumptions separately. If a bound excludes valid production inputs, label that gap and test past it.
- Retain the existing Lean proof as optional independent evidence. Only invest in a new proof when an arbitrary-size guarantee changes a decision, a reviewer can maintain the statement and the actual package will be compared against it. No Lean toolchain on the product path.
- Temporal ordering is a separate question. A [late write](CLAIMS.md) can pass a local arithmetic check and still be wrong. Start with the incident trace. Use a finite protocol model only if ordering uncertainty remains.

These experiments compare coverage. They measure no difference in agent productivity, total cost or time to delivery.

## Replay

Use the pinned [tool versions and installation notes](FORMAL.md) in a disposable Linux directory. The Rust tests used the same Rust nightly as Kani 0.68.0. Substitute `kani` for the release's `kani-driver` when appropriate.

```bash
set -eu
p=docs/research/2026-12-17-reuse-options/probes
work=$(mktemp -d)
cp "$p/impact_compare.rs" "$p/TicketImpact.lean" "$work"
cd "$work"
rustc --edition=2021 --test impact_compare.rs -o direct
./direct
for h in full_four clipped_three; do
  kani-driver --harness "$h" impact_compare.rs > "$h.log" 2>&1
  grep -F '0 of 101 failed' "$h.log"
done
if kani-driver --harness clipped_four -Z concrete-playback --concrete-playback print \
  impact_compare.rs > clipped_four.log 2>&1; then exit 1; else test "$?" = 1; fi
grep -F 'Failed Checks: "wrong impact"' clipped_four.log
grep -F 'Concrete playback unit test' clipped_four.log
lean -DwarningAsError=true TicketImpact.lean
sed 's/r.unmet.all/(r.unmet.take 3).all/g' TicketImpact.lean > Clip.lean
if lean -DwarningAsError=true Clip.lean > clip.txt 2>&1; then exit 1; fi
grep -F 'unsolved goals' clip.txt
sed '/private theorem clears/,$d' Clip.lean > Witness.lean
cat >> Witness.lean <<'LEAN'
end Impact
example : Impact.ready (Impact.deliver 0 ⟨true, [0,0,0,1]⟩) ≠
    Impact.ready ⟨true, [0,0,0,1]⟩ + Impact.credit 0 ⟨true, [0,0,0,1]⟩ := by decide
LEAN
lean -DwarningAsError=true Witness.lean
```
