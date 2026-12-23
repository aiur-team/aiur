# From a prompt to a verified change

These are proposed V1 behaviors. A walkthrough is a design check. It cannot activate an issue, spend a budget, publish a review, run an experiment or authorize a merge. The [scenarios](journeys.json) supply the responsive overview. The [component rules](../integration/GROUPS.md) and linked tickets remain authoritative.

## Full factory

> Use Aiur to build a space combat game.

| Step | What happens in the game project |
| --- | --- |
| [0. Set up the factory](PLANNING.md#set-up-the-project) | The creator asks an agent to set up Aiur with default settings. `/aiur-init` previews changes and preserves existing choices. |
| [1. Clarify](PLANNING.md#clarify-the-game) | The executor listens, then asks about the experience, devices and first playable goal. Intake carries the answers into research. |
| [2. Research and plan](PLANNING.md#research-in-parallel) | Research in parallel, reconcile findings and draft scoped tickets with roles and complexity. File approved work. Build the dependency graph, preview priorities and save authorized changes. None of these steps starts a worker. |
| [3. Review usage](DISPATCH.md#before-marking-work-ready) | An executor can check allowances and quotes, change authorized priorities or nominate suitable work for public contributions. Defaults need no intervention. |
| [4. Start the workers](DISPATCH.md#automatic-pickup) | A trusted readiness change wakes the listener. Reconcile, check overlap, [match each job to one eligible local or hosted worker](../integration/DESTINATIONS.md#allocate-ready-work) and resolve each route in code. Bind ticket and PR watches at claim time. [Share permitted GitHub reads](DISPATCH.md#parallel-starts) across workers. Recheck admission, reserve once and deliver role skills in a private checkout. A worker may [delegate within its limits](DELEGATION.md#local-delegation). |
| [5. Design](PLANNING.md#from-mock-to-playable-hud) | The creator chooses a mock, tries two interactive versions and approves one for implementation. Each Request names the version and the next step. |
| [6. Coordinate](PROGRESS.md#wait-for-a-commit) | The blocked worker asks for a missing interface and continues independent work. The other worker prioritizes the change. A commit wakes the waiting worker between turns. Check the new revision before resuming dependent work. |
| [7. Follow](PROGRESS.md#follow-the-build) | The creator follows the queue, chats, checks usage and gateways, and answers Requests. The factory records estimates, streams authorized updates and groups related outages. |
| [8. Review and merge](REVIEW-CYCLE.md#start-on-readiness) | Readiness proposes a review. The host checks permission and resources before launch. A published finding can wake the writer. Recheck replies, fixes, tests and independent approvals. Apply merge policy and confirm the landed commit. |
| [9. Verify after merge](POST-MERGE.md#verify-after-merge) | Follow CI on main. A confirmed regression can start one authorized repair. A separate product check needs approval and evidence that the intended build is live. |
| [10. Improve](../integration/EXPERIMENTS.md#factory-delivery) | [Optimize](../integration/OPTIMIZE.md#record-and-diagnose) uses Analytics records to investigate slow starts. Experiments plans a checkout comparison. With separate approval, the host runs the pairs. Report the difference and missing cases. [Updates](../../../../spec/updates.md) examines a new messaging route independently. |

A stage is an illustration of one run. Optional tools can be absent. A skipped integration, a negative result and an unknown result must remain distinguishable. The high-level factory animation is a shorter explanation of the same design.

## Partial

> Fix the ship drifting when I let go of the controls.

Reproduce the drift by switching tabs before releasing a steering key. Reuse the existing ticket. If a fix is underway, give that worker the case. Otherwise test the patch in isolation and show the owner the keyboard and touch results for the current revision. A small patch still needs review and approval.

## Simple

> Why is this ticket blocked?

Read the ticket, saved run and upstream revision with the viewer’s grant. In this example, Flight passed its movement test with sample input and still needs a verified Controls update. If the branch cannot be checked, give the age of the last report and say what remains unknown. No new task, worker, watch or write.

## Check the handoff

Use the [factory reference](FACTORY-REFERENCE.md) for the calls, proposed skills and evidence behind each step. Choose one [role](ROLES.md) and follow only the relevant skill links. Once the feature is built, [compare the implementation](FACTORY-REFERENCE.md#compare-an-implementation) with the reviewed design. Record differences and missing evidence separately.

Use `node docs/v1.mts` with `planning`, `routing`, `progress`, `cycle`, `scope` or `study`. Each affected implementation brief and its owner’s component rule contain the same example. Existing holds, allowed paths, release labels and prerequisite edges stay unchanged. The [four-way study](../../benchmark/ABCD.md) remains opt-in.
