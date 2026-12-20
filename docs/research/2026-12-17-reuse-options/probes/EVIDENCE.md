# Can a proof satisfy a different requirement?

**Component Tests, 20 December 2026.** A finite model of two players passes. A live multiplayer check is missing. The two results must be distinguishable even when a single CI job uploaded both reports. Likewise, changing the domain from revisions 4 and 5 to just 4 must leave the original obligation unanswered.

[EvidenceScope.lean](EvidenceScope.lean) models **only the last match**. Its input is an already validated list of current, trusted, unambiguous successes. Each identity stands for a complete value with lossless equality. Revisions and subjects, operations and environments, evidence kinds, approved plans and producers are independent dimensions. A plan includes checker, harness, admitted inputs, assumptions and bounds.

## Result

| Statement accepted by Lean | Why it matters |
| --- | --- |
| `exact` | A field-by-field search succeeds exactly when the complete requirement occurs in the list. |
| `unrelated` | Appending any number of successes for different requirements leaves this answer unchanged. |
| `accepts` | Supplying this exact success satisfies the case. A classifier that rejects all evidence fails this condition. |

All three reported only `propext`. Deleting either the plan or kind comparison from the candidate caused a failure and a concrete counterexample. The independent membership statement and examples were held fixed. Source identities and names in the model are illustrative.

## Replay

Use [Lean 4.37.1](FORMAL.md#lean-4-and-a-frozen-ticket-rule) on the approved sources. From the repository root on Linux, run the following in a disposable shell.

```bash
set -eu
cd docs/research/2026-12-17-reuse-options/probes
lean -DwarningAsError=true EvidenceScope.lean
out=$(mktemp -d)
for field in plan kind; do
  sed "s/decide (got.$field = need.$field)/true/" EvidenceScope.lean > "$out/Weak.lean"
  if lean -DwarningAsError=true "$out/Weak.lean" > "$out/$field.log" 2>&1; then exit 1; fi
  grep -F 'is false' "$out/$field.log"
done
```

## Outside the statement

The checker cannot establish producer identity, freshness, precedence, source-to-artifact provenance, collision-free encoding or the meaning of a report from a string. That work stays with [the trusted job and its reviewer](../../2026-12-15-aiur-v1-component-review/implementation/integration/VERIFICATION.md#evidence-across-languages). A later pending rerun removes the older success from the eligible input. Resolve conflicts before projecting successes. Retain original failures.

The [TypeScript proposal](../../2026-12-15-aiur-v1-component-review/implementation/components/BO-77.md#interfaces) still needs independent consumer tests for observation conflicts, timeouts, stale runs and the complete result partition. The Lean result proves no deployed implementation.
