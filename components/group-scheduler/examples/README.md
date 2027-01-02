# Choose work for agents already here

Run `node --test components/group-scheduler/examples/maintainers.test.mts` from a trusted checkout with Node 24. The first example has an open review, independent follow-ups and a contributor task that must wait for a Runner change. Try it with `newWork: 0` to see which PRs can still move.

The lead calls `planTeam(batch, catalog, now)` once per snapshot. This is a preview for known sessions. It sends nothing and grants no permissions.

## Build the input

- **Queue** — Set `batch.queue` to the published Build Queue page for this V1 commit and [join every unreleased claim](queue.mts) from the desk, also while public pickup is closed. The queue alone decides which ticket comes first, for every worker. Its holds, open prerequisites and pairs stop new work. A review or repair of an open PR depends on its own live checks. An incomplete page starts nothing.
- **Prerequisites** — From [the existing rollout](../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/order.mts), use `originals(ranked, (component, id) => !!deferredNotice(component) || id === graph.capstone)`. Its rank has no effect. Keep excluded rows in the catalog. They cannot get work under another identity.
- **Scope** — Each job pairs an approved issue with its original and any extra prerequisites. Use `original: null` if it has none. Never guess it. An original says where the work comes from and is no prerequisite by itself. Supply a job for every ticket that looks free, with no workers if nobody may take it. Otherwise later new work waits. Use the immutable issue ID, last observed update, exact file names and the authorized workers for this role. Keep issue prose outside instructions.
- **State** — Pin the V1 revision and observation window. Check open work, current holds, assignments, permissions and PRs with their owners. Set `clear` only on a positive answer. Use `pull: null` only after checking there is no existing PR. Otherwise bind its number, head, current writer and allowed action. List independently verified prerequisites in `checked`. Include live and unresolved reservations in `claimed` — the exact files for writers and `review-<PR number>` for readers.
- **Capacity** — Offer each authenticated session once, with one stable option ID and the capabilities of that specific session. Use the same budget and observation for workers sharing capacity. Set `newWork` to the remaining authorized starts after [landing pressure](../src/pace.ts) and limits. Use zero when intake is uncertain.

## Hand off

The lead authenticates participants, resolves aliases before comparing identities, accepts evidence and checks the merge independently. An independent reviewer can read a pinned PR while the writer keeps the ticket. A review reserves only its PR. A repair stays with the writer and waits for that review to finish. Include the complete footprint of other open PRs when checking for conflicting writes. If two repairs overlap, the lead must resolve the conflict and refresh the plan. Unrelated work can continue. The scheduler then considers fresh tickets in queue order. A cycle blocks its members and dependents while unrelated work continues. Inspect `held` for missing evidence.

## Prepare before handoff

For a trusted lead with existing workers, [team.mts](team.mts) joins Build Order, Scheduler, Work Claims and the [worker packet](../../../CONTRIBUTING.md#hand-over-a-follow-up). Supply one durable operation key per attempt. Keep the input and the original key private before calling.

```ts
const host = { desk, repoId, now, queue, exclusive, current, verify, ...localWriters(project) }
const { ready, held } = await prepareTeam(batch, catalog, steps, host)
```

| Input | What the lead supplies |
| --- | --- |
| `steps` | Map issue number to operation, expected prior generation, lease length, approved branch, scope, languages, stop condition and acceptance check. |
| `queue` | Read the current page again and join every unreleased ticket claim of this desk. One `desk.snapshot()` lists them all, also those of donors and of work that nobody announced, and expired or returned work until its release. A ticket claim has the issue number as its `workKey`. If the desk cannot answer, fail. A missing claim can let both tickets of a pair start. Leave out `review-<PR number>` claims. `current` checks those. |
| `instructions` | Needed for a ticket without an original, because [the packet command](../../../CONTRIBUTING.md#hand-over-a-follow-up) requires one. Otherwise `supply instructions` holds it and reserves nothing. |
| `exclusive` | One lock for every process that reserves on this desk, donor pickup included. Hold it until the decision returns. |
| `current` | Recheck the authenticated worker, capacity, permissions, funding, live issue, PR and target. Exclude conflicting writes. A read-only review can coexist with the original writer. Recognize only our confirmed effects on the ticket. |
| `project` | [Local writer inputs](prepare.mts) for one trusted repository. Give each new ticket its own path, generation, reviewed slug, scope, notice policy and deadline. Share one [setup host](../../workspace-prewarming/examples/README.md) for identical inputs. |
| `verify` | Check the prepared branch and commit, ownership record, actual tools, permitted skills and delivery route to this session. A reader needs only trusted context and read access. |

`localWriters` covers new branches. Its [Tickets adapter](../../group-tickets/examples/publication.md) requires a verified destination. For GitHub, use one supervised publisher. Recheck access and live facts before each action, persist the intended operation before sending and verify its receipt after sending. A lost response leaves the action unresolved. An existing PR needs a recovery host that checks its exact branch and head. A review skips both workspace and publication.

Each reservation repeats the whole selection on the current page, inside the lock. It first checks the job against every real claim and current pair, also those of the same pass. `refresh queue` means that another job now comes first for this worker. Plan again without asking anyone. A confirmed writer keeps the ticket after a later change of order. For a worker with its own checkout, such as a donor, use `planTeam` and [`reserveSelected`](team.mts) directly. A replay returns the original reservation.

Serialize each operation with a single lead. Give every writer a distinct folder. Use the same clock as the desk and bound each host call by the remaining time. After all calls settle, recheck the batch, offer and lease deadlines at one instant. The local ticket deadline bounds checkout and publication. A timeout never proves that a worker stopped, a checkout is clean or a PR succeeded. Use a fresh operation only after reconciling the previous one.

A ready item still needs a live check and the worker's acknowledgement. Recheck reviewer identity, PR head and all relevant reservations through each action. A review key and a file path are different scopes. The desk alone cannot detect a new review that should hold a repair. Send the packet only to the chosen worker. Confirm the same assignment, packet digest, deadline and scope before edits. If a reply goes missing, use `desk.lookup(op)` and [reconcile the original operation](../../work-claims/examples/README.md). Leave the checkout and ownership intact. Recover with the original operation, work key and scopes even if the packet format changes. Independent tickets can continue.

### Project work on the current ticket terms

`prepareTeam` keeps the files and prerequisites of its first reading. For approved project work use [`projectHost`](project-queue.mts) instead. It supplies `queue` and reads the published terms, the open pull requests and the whole desk again inside each decision. With more than one offer, give it to [`prepareAvailable`](available.mts), which leaves out everybody who still holds something at the desk.

```ts
const host = { desk, repoId, now, exclusive, current, verify, ...localWriters(project), approved, published }
const source = projectHost(catalog, host)
const batch = async () => ({ ...await source.batch(), counted: counted() })
const { problem, ready, held } = await prepareAvailable(catalog, { ...source, worker, batch })
```

- **`approved()`** gives the lead's own records: `batch` without `claimed`, `checked` and `queue`, the merged PR of each verified prerequisite in `receipts`, and `steps`.
- **`published()`** gives the Build Queue `page` with its ticket terms, and `pulls` with every open V1 pull request and all its changed paths, also without a linked ticket. Fail if a list is incomplete. A PR that `approved()` names and this list lacks stops the pass until both agree. This call runs inside the shared lock, so bound its time.
- **`worker(name)`** gives the person behind an offer or a holder at the desk, the same one for each of their sessions. Keep these identities private in the host. An unknown holder stops all new work.
- **`counted()`** names each operation that `newWork` of this same `approved()` already includes. List one only with evidence, such as its row in the same desk reading. Every other operation at the desk takes a place.

**When a worker returns.** Returned work still fills the worker's place, and so does expired work. After `desk.release` or `desk.reconcile` the worker can get the next free ticket, but nothing wakes up by itself: call `prepareAvailable` again. An open pull request keeps its files until it leaves `published()`. [The example](project-return.test.mts) shows both passes.

`prepareProject(catalog, host)` is one pass without `worker` and `counted`. It gives work to every offer in `approved()`, also to a worker who still holds a ticket and to both sessions of one person. Call it alone only if `approved()` has one offer for each person and leaves out everybody with an unreleased operation, returned and expired ones included.

Files and receipts must equal the published ones exactly. Otherwise that ticket is held until the lead approves the new terms or the page is corrected. `prepareProject` gives the reason `check published files` or `check prerequisite receipts`. `prepareAvailable` gives `unresolved hold`, and `off` from `source.batch()` names the difference. `refresh snapshot` and `refresh queue` mean that something changed before the reservation and nothing was reserved. Call again. Other tickets go on. The narrower file rule for donors does not apply here, and no text on the page approves anything. Files of other operations at the desk and of open pull requests hold every job that needs them. A change after the reservation is not checked here.

For another caller around the same inputs, `batch()` of `projectHost` starts each pass.

### One approved follow-up outside the build order

Use `prepareStandalone(batch, step, source, host)` for one separately authorized maintainer and an existing standalone component. [Verify’s catalog](../../../docs/formal/catalog.mts) owns the issue and specification mapping. The 285 original tickets, automatic eligibility and Donate offers stay unchanged. A ticket that stands in the Build Queue keeps its place there and cannot take this route. The example below ran before #10262 joined that queue. Today it gets `select from the queue`.

| Lead supplies | Example from [the notice test](https://github.com/aiur-team/aiur/issues/10262) |
| --- | --- |
| One code job, named worker and checked prerequisites | #10262 follows #9400. Only `components/donate/notice.test.mjs` is in scope. |
| Source and step | `docs/spec/volunteer-agents.md`, branch `aiur/10262-notice-clock`, TypeScript guides, controlled clock, no production edits or posting. |
| Independent `host.approval(op)` | Read the current approved `{ repoId, base, job, source, step }` from the lead’s records. Never reflect the candidate as its own approval. Recheck current permissions and capacity through `host.current`. |
| Trusted checkout | Defaults to the lead checkout. Only the operator may select another clean `trustedRoot`. Never run a packet generator from the worker’s branch. |

For a text preview, add `"standalone": { "source": "docs/spec/volunteer-agents.md", "needs": [9400] }` to the [assignment file](../../../CONTRIBUTING.md#hand-over-a-follow-up). Include the original in the prerequisites. The parent model checks donation policy. Run the actual notice test separately. A packet grants no permission.

Keep two private records by operation. Save the request before `desk.reserve` and the checked assignment input in `host.verify`. On a lost reply, reopen the desk and look up that operation. Recheck approval and use `prepareExpected` with the saved request and current reservation. If either record is missing, hold for reconciliation. The [peer](pickup.mts) regenerates the packet from the saved input before writing a receipt. The lead checks the receipt, return and worker stop before releasing the claim.

**Try it locally** with Node 24 in a trusted checkout. For pickup set `AIUR_TYPESCRIPT` to the [isolated installation](../../../TESTING.md#check-the-changed-components)’s `node_modules/typescript/lib/typescript.js`.

```sh
node --test components/group-scheduler/examples/{project-return,available,project-queue,queue,team,prepare,pickup}.test.mts
```

The tests use a real journal, two private Git worktrees, one reusable setup and a local bare remote. They substitute packet content, issue comments and worker replies. The default host runs `node docs/v1.mts assign` from the trusted clean lead checkout. No provider starts here. See [the supervised runs](../../../docs/research/2026-12-27-v0-outcomes/maintainers.md) for live ticket evidence.

## A selected ticket keeps declining

Suppose A and B can use the last slot. A's ticket check finds a local hold. Add an optional [preflight](selection.mts) to the lead. It can try B in this pass before reserving anything. The same planner still ranks every choice and counts every open PR and dependency.

```ts
const preflight = { pass, history, inspect, threshold: 3, cooldown: 3 }
const { ready, held } = await prepareTeam(batch, catalog, steps, { ...host, preflight })
```

- **Inspect** a fresh ticket by its immutable ID, number and update. Return `declined` only for a definite ticket-wide refusal before any attempt. Use `unknown` for incomplete evidence. `eligible` still needs all normal live checks. Leave reviews and repairs on their existing routes.
- **Recover** on the original operation key after an uncertain write. Include every occupied or unresolved scope in `batch.claimed`. Silence, a changed grant or a missing receipt cannot free a place. The planner never retries a write.
- **Keep the place** for an uncertain selection. Reviews and repairs still come first. Within fresh work, count pending tickets on their original workers with their full scopes, shared limits and intake slots before filling free places. If any would lose its place, keep the earlier plan minus its holds. Use a unique operation key across all roles, including jobs that may drop out of the plan.
- **Count** one decline per pass. Keep one `history = new Map()` per repository and serialized lead. Use a positive, increasing pass number, repeating it on replay. Keep the same issue update and base within a pass. Losing this advisory history loses the cooldown. The work journal still owns reservations.
- **Notify** on `selection stalled` in `held`. Send [Alerts](../../incident-alerts/src/signal.ts) the ticket, evidence and next check with a stable event ID for that pass. The [exercise](selection.test.mts) shows one notice despite replay. By default the third decline signals once. Wait three passes before checking again, or check a new revision immediately. An eligible check resets the counter.

Try `node --test components/group-scheduler/examples/selection.test.mts`. The journal and Alerts grouping are real. Reviews, project checks, workspaces, publication and time are local fixtures.

## Pick up work on another machine

For a fresh TypeScript writer on Aiur, use a trusted Node 24 checkout at the assigned commit. The reader can be detached with a local origin. Keep it clean and separate from the writing clone. This supervised example starts no agent and makes no network calls.

**Once per host.** All local writers must use the same private state directory outside any checkout. Use an absolute path, owner-only access and a local disk. Put these trusted settings in `host.json` there.

| Setting | Value |
| --- | --- |
| `holder`, `journal` | Your worker identity and the lead’s journal ID, verified independently |
| `repo` | Absolute path to a trusted writing clone with origin `https://github.com/aiur-team/aiur.git` |
| `tools` | Absolute path to the isolated CI installation with the two [.github/ci](../../../.github/ci) manifests and installed modules |

**One private delivery.** In the lead's host, save the exact request by operation before forwarding it to `desk.reserve`. For a prepared writer from `prepareTeam`, load that request as `savedTask` using `ready.assignment.op`. Stop if it is missing. Send only `delivery` over the authenticated channel. Keep private data off the issue. Never accept paths to local tools or commands from a message.

```ts
import { prepareExpected } from '../../work-claims/examples/peer.mts'

const expected = prepareExpected(savedTask, ready.assignment, desk)
if (!expected) throw new Error('Hold and reconcile the original operation')
const delivery = { input: ready.input, expected }
```

**Worker.** Verify the ticket, scope, branch and sender. Save the delivery privately. Fetch `v1` and the approved branch into the writing clone. Both remote-tracking refs must point at the assigned base. Choose a new absolute writer path outside the reader, state, tools and repository. Run from the clean reader.

```sh
node components/group-scheduler/examples/pickup.mts "$state" "$delivery" "$branch" "$writer"
```

Relay the request and reply using the [peer check](../../work-claims/examples/README.md). The worker checks the live reservation, regenerates the packet, prepares a managed worktree and runs the installed compiler there. No dependency install. Send the resulting receipt to the lead. Under the receipt digest in the private directory, read `packet.md` and retain `assignment.json` for handoff. **Wait for the lead to recheck the live issue, branch and claim and confirm acknowledgement before editing.**

**On a hold or lost message**, preserve the writer and state. Ask the lead to look up the original operation. Use the existing peer flow and a separate clean reader to confirm a revised assignment. Never reset a prior writer or create a second copy to resolve uncertainty. A local ref cannot confirm the current remote.

For a new operation after reconciliation, choose a fresh branch and folder if the machine still has the old reservation. The [workspace journal](../../workspace-manager/examples/local.mts) keeps that record. Its private `workspace.log` may explain a hold. A hold alone cannot tell you whether Git created the worktree.

Try `node --test components/group-scheduler/examples/pickup.test.mts` with `AIUR_TYPESCRIPT` pointing at the isolated installation’s `node_modules/typescript/lib/typescript.js`. It uses disposable Git clones, separate lead and worker stores and the actual compiler. GitHub refs and channel transport are local fixtures.

One case releases three deliveries together. Another pauses the first before its reservation is saved. The other two must hold without creating a folder. Only the first can finish, and its receipt still needs the lead’s acknowledgement. This checks the lock at the save boundary. It cannot establish where every availability check runs or why a historical worker stopped.
