# Choose work for agents already here

Run `node --test components/group-scheduler/examples/maintainers.test.mts` from a trusted checkout with Node 24. The first example has an open review, independent follow-ups and a contributor task that must wait for a Runner change. Try it with `newWork: 0` to see which PRs can still move.

The lead calls `planTeam(batch, catalog, now)` once per snapshot. This is a preview for known sessions. It sends nothing and grants no permissions.

## Build the input

- **Order** — From [the existing rollout](../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/order.mts), use `originals(ranked, (component, id) => !!deferredNotice(component) || id === graph.capstone)`. Keep excluded rows in the catalog. They cannot get work under another identity.
- **Scope** — Each job pairs an approved issue with its original and any extra prerequisites. Use the immutable issue ID, last observed update, exact file names and the authorized workers for this role. Keep issue prose outside instructions.
- **State** — Pin the V1 revision and observation window. Check open work, current holds, assignments, permissions and PRs with their owners. Set `clear` only on a positive answer. Use `pull: null` only after checking there is no existing PR. Otherwise bind its number, head, current writer and allowed action. List independently verified prerequisites in `checked`. Include live and unresolved reservations in `claimed` — the exact files for writers and `review-<PR number>` for readers.
- **Capacity** — Offer each authenticated session once, with one stable option ID and the capabilities of that specific session. Use the same budget and observation for workers sharing capacity. Set `newWork` to the remaining authorized starts after [landing pressure](../src/pace.ts) and limits. Use zero when intake is uncertain.

## Hand off

The lead authenticates participants, resolves aliases before comparing identities, accepts evidence and checks the merge independently. An independent reviewer can read a pinned PR while the writer keeps the ticket. A review reserves only its PR. A repair stays with the writer and waits for that review to finish. Include the complete footprint of other open PRs when checking for conflicting writes. If two repairs overlap, the lead must resolve the conflict and refresh the plan. Unrelated work can continue. The scheduler then considers fresh tickets in the original order. A cycle blocks its members and dependents while unrelated work continues. Inspect `held` for missing evidence.

## Prepare before handoff

For a trusted lead with existing workers, [team.mts](team.mts) joins Build Order, Scheduler, Work Claims and the [worker packet](../../../CONTRIBUTORS.md#hand-over-a-follow-up). Supply one durable operation key per attempt. Keep the input and the original key private before calling.

```ts
const host = { desk, repoId, now, current, verify, ...localWriters(project) }
const { ready, held } = await prepareTeam(batch, catalog, steps, host)
```

| Input | What the lead supplies |
| --- | --- |
| `steps` | Map issue number to operation, expected prior generation, lease length, approved branch, scope, languages, stop condition and acceptance check. |
| `current` | Recheck the authenticated worker, capacity, permissions, funding, live issue, PR and target. Exclude conflicting writes. A read-only review can coexist with the original writer. Recognize only our confirmed effects on the ticket. |
| `project` | [Local writer inputs](prepare.mts) for one trusted repository. Give each new ticket its own path, generation, reviewed slug, scope, notice policy and deadline. Share one [setup host](../../workspace-prewarming/examples/README.md) for identical inputs. |
| `verify` | Check the prepared branch and commit, ownership record, actual tools, permitted skills and delivery route to this session. A reader needs only trusted context and read access. |

`localWriters` covers new branches. Its [Tickets adapter](../../group-tickets/examples/publication.md) requires a verified destination. For GitHub, use one supervised publisher. Recheck access and live facts before each action, persist the intended operation before sending and verify its receipt after sending. A lost response leaves the action unresolved. An existing PR needs a recovery host that checks its exact branch and head. A review skips both workspace and publication.

Serialize each operation with a single lead. Give every writer a distinct folder. Use the same clock as the desk and bound each host call by the remaining time. After all calls settle, recheck the batch, offer and lease deadlines at one instant. The local ticket deadline bounds checkout and publication. A timeout never proves that a worker stopped, a checkout is clean or a PR succeeded. Use a fresh operation only after reconciling the previous one.

A ready item still needs a live check and the worker's acknowledgement. Recheck reviewer identity, PR head and all relevant reservations through each action. A review key and a file path are different scopes. The desk alone cannot detect a new review that should hold a repair. Send the packet only to the chosen worker. Confirm the same assignment, packet digest, deadline and scope before edits. If a reply goes missing, use `desk.lookup(op)` and [reconcile the original operation](../../work-claims/examples/README.md). Leave the checkout and ownership intact. Recover with the original operation, work key and scopes even if the packet format changes. Independent tickets can continue.

**Try it locally** with Node 24 in a trusted checkout.

```sh
node --test components/group-scheduler/examples/{team,prepare}.test.mts
```

The tests use a real journal, two private Git worktrees, one reusable setup and a local bare remote. They substitute packet content, issue comments and worker replies. The default host runs `node docs/v1.mts assign` from the trusted clean lead checkout. No provider starts here. See [the supervised runs](../../../docs/research/2026-12-27-v0-outcomes/maintainers.md) for live ticket evidence.
