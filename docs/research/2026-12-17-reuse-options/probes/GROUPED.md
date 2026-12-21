# Does one delivery unblock two steps or two tickets?

**Build Order research, 20 December 2026.** A combat task needs animation for both movement and hit effects. Finishing the animation frees two steps on one ticket. Give it one credit. If a third step can already run, give it zero. A ticket with another way to make progress has not become newly runnable.

The [single-step theorem](TicketImpact.lean) handles repeated edges and independent holds on a step. [GroupedImpact.lean](GroupedImpact.lean) uses it to prove the following statement for any finite list of grouped tickets, any number of steps and any one milestone.

> Count tickets with at least one eligible step whose prerequisites are satisfied. Satisfy only the chosen milestone, even if repeated. The new count equals the old count plus one per previously unready ticket with any eligible step released by that milestone.

This checks two descriptions against one another. The reference removes matching prerequisites from every step and recounts. The candidate checks whether a ticket already has work and whether **any** step would be released. It never sums credits from siblings. See the [planned TypeScript contract](../../2026-12-15-aiur-v1-component-review/implementation/integration/IMPACT.md#when-a-ticket-has-several-steps).

| Steps on the same ticket | Deliver 4 | Mistake this catches |
| --- | ---: | --- |
| [4, 4] and [4] | 1 | Count each step or edge |
| [] and [4] | 0 | Ignore an already-ready sibling |
| [4] and [5] | 1 | Flatten alternatives into one list |
| [4, 5] and no other step | 0 | Ignore an additional blocker |
| Held [4] and eligible [5] | 0 | Drop an independent hold |

## Replay

Use the [pinned Lean 4.37.1 toolchain](FORMAL.md#lean-4-and-a-frozen-ticket-rule) on Linux. From the repository root, put temporary objects outside the checkout. No solver is required by Aiur.

```bash
set -eu
node docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/wait-orders.mjs
cd docs/research/2026-12-17-reuse-options/probes
export LEAN_PATH="$(mktemp -d)"
lean -DwarningAsError=true -o "$LEAN_PATH/TicketImpact.olean" TicketImpact.lean
lean -DwarningAsError=true GroupedImpact.lean
sed 's/!ticket.any runnable \&\& //' GroupedImpact.lean > "$LEAN_PATH/Weakened.lean"
if lean -DwarningAsError=true "$LEAN_PATH/Weakened.lean" > "$LEAN_PATH/rejection" 2>&1; then exit 1; fi
grep -F 'is false' "$LEAN_PATH/rejection"
```

Lean accepted `Impact.Grouped.exact_gain` and all five examples. It reported `propext`, `Classical.choice` and `Quot.sound`. Dropping the existing-work check broke the theorem and Lean refuted the second example. The independent JavaScript fixture passed 98 comparisons over two steps and two targets.

**Limit.** This result assumes distinct tickets grouped correctly, lossless target identity, fixed eligibility and complete authorized facts. It proves no property of a scheduler, the structural wave calculation, a future package or a partially observed plan. Compare the packed implementation with independent before/after counts only after the proposed impact operation has scope. Refuse incomplete snapshots before counting.
