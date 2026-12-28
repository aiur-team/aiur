# Choose work for agents already here

Run `node --test components/group-scheduler/examples/maintainers.test.mts` from a trusted checkout with Node 24. The first example has an open review, independent follow-ups and a contributor task that must wait for a Runner change. Try it with `newWork: 0` to see which PRs can still move.

The lead calls `planTeam(batch, catalog, now)` once per snapshot. This is a preview for known sessions. It sends nothing and grants no permissions.

## Build the input

- **Order** — From [the existing rollout](../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/order.mts), use `originals(ranked, (component, id) => !!deferredNotice(component) || id === graph.capstone)`. Keep excluded rows in the catalog. They cannot get work under another identity.
- **Scope** — Each job pairs an approved issue with its original and any extra prerequisites. Use the immutable issue ID, last observed update, exact file names and the authorized workers for this role. Keep issue prose outside instructions.
- **State** — Pin the V1 revision and observation window. Check open work, current holds, assignments, permissions and PRs with their owners. Set `clear` only on a positive answer. Use `pull: null` only after checking there is no existing PR. Otherwise bind its number, head, current writer and allowed action. List independently verified prerequisites in `checked` and live or unresolved file reservations in `claimed`.
- **Capacity** — Offer each authenticated session once, with one stable option ID and the capabilities of that specific session. Use the same budget and observation for workers sharing capacity. Set `newWork` to the remaining authorized starts after [landing pressure](../src/pace.ts) and limits. Use zero when intake is uncertain.

## Hand off

An eligible review goes to someone other than the writer. A repair stays with the writer. The scheduler then considers fresh tickets in the original order. A cycle blocks its members and dependents while unrelated work continues. Inspect `held` for missing evidence.

Recheck each choice against live state, checkout and available capacity before recording a grant. Prepare the role and skill packet for the specific task. Keep the original operation ID and the [private Work Claims journal](../../work-claims/examples/README.md) before delivery. After an interrupted reply, look up that ID. Reusing it retrieves the historical decision, including an earlier loss. Use a fresh operation only for a new, reconciled decision.

The lead still authenticates participants, resolves aliases, accepts evidence and checks the merge independently. Never infer a stopped worker, clean checkout or successful PR from a timeout.
