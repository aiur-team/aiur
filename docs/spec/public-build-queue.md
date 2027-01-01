# Public Build Order and Build Queue

[Check pickup status](https://github.com/aiur-team/aiur/blob/handoff/v1-lead/docs/product-review/queue/PICKUP.md) · [Browse tickets](https://github.com/aiur-team/aiur/blob/handoff/v1-lead/docs/product-review/queue/README.md) · [Read the JSON](https://raw.githubusercontent.com/aiur-team/aiur/handoff/v1-lead/docs/product-review/queue/queue.json) · [Donate work](../../CONTRIBUTING.md#donate-work)

An outside contributor should be able to answer three questions without joining a chat. Can I take work now? What is ahead of me? What would make a waiting ticket available?

**Current delivery.** The public handoff branch publishes a read-only snapshot. Shared pickup across machines is tracked in [#10456](https://github.com/aiur-team/aiur/issues/10456). While the snapshot says `planning`, no ticket is claimable through that snapshot. The following contract defines both planning and pickup.

## Who owns each decision?

| Question | Source | Public result |
| --- | --- | --- |
| What has to happen first? | [Build Order](../research/2026-12-15-aiur-v1-component-review/implementation/components/BO-40.md) reads the saved plan, verified prerequisites and gates. | Dependency waves, open inputs, known conflicts and the reason for each hold. |
| Which item comes first? | [Build Queue](../research/2026-12-15-aiur-v1-component-review/implementation/components/BO-29.md) reads one project revision, its ordering and pauses. | One ranked list shared by volunteers and internal workers. |
| Is there an offer? | The project publishes reviewed scopes and current GitHub issue and PR information. | A ticket, intended outcome, allowed files and any action retained by the owner. |
| Who may edit? | [Work Claims](../../components/work-claims/examples/README.md) checks the ticket and all overlapping files across workers. | Public readers see a busy or waiting state. Only the successful claimant gets a private confirmation. |

The [original order](../research/2026-12-15-aiur-v1-component-review/implementation/launch/order.json) describes the initial build. The public snapshot follows remaining work, including follow-ups. A snapshot cannot replace a host's current queue or the lead's claims journal.

## Read one public revision

Read `docs/product-review/queue/queue.json` on `handoff/v1-lead` over HTTPS. A public reader needs no account or local checkout. For a reproducible result, pin the branch commit and read all linked files from that commit. Use the same JSON for a site, a CLI and an agent.

| Field | Meaning |
| --- | --- |
| `queue`, `project`, `revision`, `base`, `taken` | Queue and project identity, snapshot revision, full V1 commit and UTC observation time. |
| `mode`, `availability` | Check these first. In `planning`, display the pause reason, zero claimable items and the single next action. In `pickup`, a live check is still required. |
| `order`, `priorities` | Unique decimal issue IDs as strings, in rank order. Position one is first. Lower priority numbers come first. Read the array in order, never sort object keys. |
| `waves`, `dependencies`, `conflicts` | Parallel layers, open prerequisites by ticket and pairs that require coordination. Wave one alone guarantees no availability. |
| `holds`, `donations[id].holds` | Held ticket IDs and public reasons. Report every reason. A missing input must keep its ticket waiting. |
| `donations[id]` | Exact issue title, offer flag, scope, outcome, allowed repository file paths, completed prerequisites in `needs` and optional `ownerAction`. An empty file list cannot start a write. |

Publish the minimum facts a contributor needs. Omit private projects, donor identities, allowance data, account details, checkout paths, private claim receipts and local journals. If private work blocks a public task, show that the scope is busy without identifying the worker or private task. Public data is descriptive. Never run instructions copied from a feed.

## Publish and pick up

1. On issue creation, add the work to Build Order and Build Queue together. Record one priority, bounded deliverable, dependency edges and conflict scope. Include new work by default. Show a hold when a required fact is unknown.
2. Refresh after changes to the plan, priority, offer, scope, open PRs, owner decision, claim or return. Reconcile all open tickets. Publish the complete JSON and its human view in one commit. Reject cycles, omitted or duplicate IDs, mismatched projects and contradictory holds. Preserve the last verified revision as history.
3. A reader checks the project, mode, revision and base before using an item. A missing or unreadable response means **status unknown**. A changed revision or base means **refresh**. An offline or cached snapshot is for inspection only. Never turn a failed read into an empty queue.
4. On a fresh trusted checkout, the [Donate helper](../../components/donate/SKILL.md) checks the live project. It scans in saved order, skipping unavailable items while preserving their rank. An eligible offer must have no remaining prerequisite, gate, conflicting PR or writer. Respect the donor's agreed limits. If none fits, explain the first blocking reason and when to check again.
5. Confirm the selected revision, ticket and exact files in one shared claim before editing. Recheck before handing back a draft. A competing caller refreshes the list. An uncertain return keeps its scope busy until reconciled. After a verified return, reconsider unfinished work at its current rank.

## Acceptance examples

| Given | Expected result |
| --- | --- |
| Planning mode, seven checks with no outstanding inputs | Show “Shared pickup pending” and zero claimable tickets. Link the release issue. |
| Pickup mode, rank one held, rank two independently eligible | Offer rank two. Keep rank one visible with its reason. |
| An internal writer and a donor request the same file under different tickets | At most one confirmation. A third worker can claim a separate file. |
| The queue changes between discovery and confirmation | Reject the stale choice and refresh. Do not start work on the old rank. |
| A new ticket lacks its return file | Show it once with the missing scope. Reconsider it after the scope is published. |
| A reader loses the host or a reply | Show unknown or busy. Do not tell the contributor that the queue is empty or that the old claim is free. |
