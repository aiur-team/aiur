# When does a coding task need a loop or a graph?

**V1 design review · 19 December 2026.** Start with one agent, one example and the fastest independent way to see the result. Give a failed check back to that agent when the failure suggests a useful change. Name dependencies when a result can arrive, fail, wait or survive independently. One person or agent can execute the entire graph.

[Field reports and experiments](../../../2026-12-17-reuse-options/LOOP-SOURCES.md) · [Karpathy's talk and code](../../../2026-12-17-reuse-options/KARPATHY.md) · [Popular tools and reuse terms](../../../2026-12-17-reuse-options/WORKFLOW-TOOLS.md) · [Local dependency tests](../../../2026-12-17-reuse-options/probes/GRAPHS.md)

## What changed

The prompt specifies the goal. A **loop** adds an observation that can change the next action. A **graph** makes results and prerequisites explicit. A graph node can contain an entire loop. A model-driven workflow can contain cycles. Keep Aiur's hard ticket and stage dependencies acyclic so an incomplete prerequisite always has an explanation. A returned edit creates a new attempt within its step.

This is a choice of structure, with overlapping history. ReAct, iterative refinement and graph research all predate today's coding harnesses. Karpathy's YC talk emphasizes fast verification and adjustable autonomy. LLM Council shows independent answers followed by synthesis. His later autoresearch fixes an evaluator and repeats an experiment. We could not verify the three-part phrase as his. Anthropic's accounts include a model upgrade that let them **remove** coordination.

| Choose | Concrete case | Smallest way to disprove the choice |
| --- | --- | --- |
| Direct delegation | Reproduce one test failure inside one native session. Keep the result and command. | Disconnect the caller. If the session cannot be recovered by identity, solve that problem in Runner. Splitting the task cannot recover it. |
| Bounded feedback | A transfer of exactly three coins should fill the pouch. It currently rejects the transfer. Hand back this failing example once. | Return the same failure on the same output. If the next turn adds no information, stop. If success alternates on identical inputs, isolate the nondeterminism. |
| Explicit dependencies | A rule and a display fixture can be checked independently. A final browser test needs both. | Measure the serial path. If isolation, context and joining cost more than the overlap saves, run serially. Retain the dependency only where recovery or correctness needs it. |
| Durable continuation | A second machine must resume after a creator's review or a lost worker. | Restart from the native receipt. If it already recovers current evidence and waits safely, delegate the whole step to that host. |

Do not confuse a skill link, a knowledge reference, a ticket edge and a workflow transition. Only a declared prerequisite constrains structural order. A current permission, claim, budget, host grant or user hold can still prevent work. A skill never creates one of those grants.

## When independent branches start to overlap

At intake and before the first edit, show related planned results, active owners and delivered code. Repeat at a material scope change. [The integration example](HANDOFFS.md) shows how to discover a missing result after work starts, finish a separate check, save the waiting step and recover on another machine. A listener can accelerate that decision. A lost event must not strand it.

## What V0 taught us

[Replay the reducer](workflow-probe.mts) with `node docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/workflow-probe.mts`.

- Retain V0's rejection of hard cycles and superseded completions. In the replay, returning one branch twelve times preserved its completed sibling and held the downstream step.
- The same output and feedback left the branch ready for round **13**. A ten-round history cap only trimmed context. Proposed change to [#9131](../components/BO-19.md#v1-19-b) below.
- One definition revision yielded three effective review plans. Store the selected graph, reviewer requirements, omitted stages and artifact scope alongside the definition. Changing just the reviewer can invalidate approval while leaving an unrelated build usable.

## Use a dependency when it removes a responsibility

**No new public component.** Reconsider three implementation boundaries. A package can delegate its entire internal execution path. Retain its narrow Aiur-facing contract and status translation. Do not implement both paths for completeness. The [direct and reuse estimates](../../../2026-12-17-reuse-options/REPORT.md) cover first use. They do not price a new hosted deployment or promise savings from these alternatives.

| Existing owner | Recommended use | What can disappear | What must still be checked |
| --- | --- | --- | --- |
| [Agent Runner](../components/BO-01.md) | A native coding harness owns its tool loop. For a bare API, try Vercel AI SDK to share tool schemas across providers, or OpenAI Agents SDK for an existing Agents application. Keep each adapter optional. | Custom model/tool iteration, response assembly and compatible provider routing inside that session. | Delivery of required instructions, cancellation, exact session lookup and effect bounds. Two model steps executed four tools in **both** SDKs. An exhausted step limit and a completed answer need distinct observations. |
| [Build Order](../components/BO-40.md) | Start with a direct walk for waves. The [paired runs](../../../2026-12-17-reuse-options/probes/GRAPHS.md#cost-of-nine-planning-waves) found a small warm advantage and overlapping startup times. Try Graphology for interactive edits or graphlib for strongly connected sets. | Library-owned topological analysis and cycle detection where that shrinks the code. | Verify declared hard endpoints, order ties and actual witness edges. Impact uses [current eligible tickets](IMPACT.md#one-stateless-calculation). The plan alone has no admission rights. |
| [Workflow Engine](../components/BO-19.md) on one machine | Keep the small TypeScript reducer for a fixed flow. Try XState if the transition table becomes the source of missed states. A fixed sequence of existing checks can stay in Bash or CI. | Handwritten nested state handling where the library's transition and snapshot model covers it. | A restored XState actor skipped the entry action. The fixture supplied both the guard and storage. Test upgraded snapshots and missing receipts separately. |
| Workflow Engine in a host with Postgres | **First durable candidate — DBOS** for a known sequence. Let its history, steps and recovery own continuation. Use the host's existing Temporal workflows instead if it already operates them and meets the same contract. | Custom step persistence, retry timers, process recovery and an independent recovery queue for that deployment. | One owner of a step's next attempt. Recovery after process death still re-entered a DBOS step with exception retries disabled. Test two hosts, upgrades and export before use. |
| Workflow Engine for dynamic agent branches | **LangGraph with a persistent saver** when routing, joins and interruptible human review are needed together. If an embedded product already owns its graph, accept its receipts at the boundary. | A second implementation of that graph, checkpoint writer and human wait scheduler. | Both branches survived a restart. Code preceding the interrupt ran twice. Key Request creation and validate the response. Never treat a framework resume value as an authorized Aiur Command. |

A single project can use a local graph library and a durable workflow backend. They answer different questions. On a given run choose **one** authoritative history. Persist its reference and the evidence Aiur needs to check the outcome. Any dashboard projection is disposable. Reconcile the original writer before switching backends. Never replay a live history into a second worker as a migration strategy.

**Where code can move.** A tested dependency that provides continuation can absorb the corresponding storage and recovery implementation behind BO-19. BO-18 owns trigger occurrence identity. BO-30 and BO-28 still own cross-work selection and host admission. A durable task queue may deliver an already authorized attempt, but must not independently select more tickets. Share a private ordering function between BO-40 and BO-19 only after the same edge semantics and two concrete callers exist. Avoid a new package solely to share a sort.

### When another worker picks up the run

[Three local replays](../../../2026-12-17-reuse-options/probes/GRAPHS.md#when-two-workers-see-the-same-work) with two processes per engine show why the owner matters.

| Decision | What the dependency already did | Additional check at the Aiur boundary |
| --- | --- | --- |
| Start the same fixed workflow twice | DBOS used one execution. Under its default policy, a caller asking for revision 2 received revision 1's result. | On collision, compare recorded inputs with the authorized intent before accepting any handle or result. Test rejection and an unavailable status. |
| Resume an interrupted branch | With the open-source LangGraph Postgres saver, overlapping continuations both reached the send. A busy Postgres session lock excluded one until the lock connection was lost. | Use existing host admission where available. One receiver key collapsed repeated effects after session loss. [An older owner](../../../2026-12-17-reuse-options/probes/CLAIMS.md) attempting a different effect still needs a current grant at the write. |

Apply these checks to the selected route. Keep a standalone agent free of database setup. Neither adopting a backend nor using a lock requires a second ticket state machine.

### One SDK can serve several components

- **Vercel AI SDK.** [Agent Runner](../components/BO-01.md) can own the only installed adapter and the only call to the model. Pass usage observations through an optional output. [Usage Ledger](../components/BO-22.md) accepts plain evidence from that run. Import neither the SDK nor a second client into the ledger. One total and two per-step rows for the same call must reconcile to the total once. A separately billed child has its own identity.
- **OpenAI Agents SDK.** The optional [Executor](../components/BO-78.md) may request a scoped handoff in a session that already offers one. Runner observes the original session. No second provider session, independent spend allowance or claim follows from the handoff. A different ticket needs its own admission. Do not load the SDK to use the Executor skill.
- **A different use of that SDK.** [Voice Conversation](../components/BO-75.md) can independently select its Realtime adapter for interruptions. It needs no coding session. Keep the turn ID, draft revision and confirmation separate. Stopping audio grants no Command. Test the chosen SDK version for this route separately from the tool-loop fixture.
- **Removal test.** Drop the optional adapters from the install. A native run, replay of recorded usage, native voice and the Executor's guidance must still work. Only opening a new route specific to a missing adapter can fail. A dashboard reading a recorded result has no reason to open a provider connection.

## One bounded correction

Use these checks inside the existing operation. No extra ticket state, review ceremony or standing worker. Apply the constraints to the smallest authority that can enforce them.

1. **Before work** pin the goal, acceptance example, relevant inputs, permitted effects, responsible caller and stop conditions. Choose a direct command where possible. For a shared workflow pin effective choices and dependency outputs too. Apply the project limits across all branches and retries.
2. **Before each effect** check current authority and remaining allowance. Distinguish a logical operation from its transport attempt. Use an operation key scoped to the project, target, revision and intended effect. Reusing the key with different input must conflict. Renewed transport IDs never create new permission.
3. **On failure** preserve the first failing input, evaluator version, expected and observed outcome. A retry requires a confirmed eligible failure, a specific change or new observation, and remaining budget. A changed timestamp, prompt wording or worker alone does not count as progress. Do not replace a failed test with a weaker one.
4. **At a return** bind the check to the artifact, inputs and scope it actually consumed. Repeat the affected step and invalidate its dependent evidence. Preserve independent siblings. Recheck the final integrated revision even if all fixtures passed. A stale receipt stays historical.
5. **Stop** on the same failure and unchanged evidence, cancellation, elapsed limit or exhausted allowance. Materially changing inputs still cannot reset the overall budget. For a flaky result retain both observations and hand off diagnosis. For ambiguity query the original operation. A read that currently finds nothing can race an in-flight submit.
6. **On resume** reload the original history and fresh authority. A key enforced atomically at the receiver can make a retransmission safe. For a receiver with neither a key nor conclusive lookup, retain uncertainty without sending. Require transactional protection for [claimed writes](COORDINATION.md). Unknown is neither success nor a confirmed failure. It spends no retry and cannot free a potentially consumed reservation.

A limit of **one initial attempt and one repair** is a small experiment, never a global default. Apply elapsed, spend, tool, concurrency and token limits actually required by the caller. A missing optional metric stays unknown. If a required limit is impossible to enforce on a route, choose another route or decline that operation. Do not infer price from turns.

### Human review is scoped

An agent opens a **Request**. A user or authorized Executor responds with a **Command**. Suspend only the dependent step for a reserved decision. An allowed reversible default can proceed under [project preferences](REQUEST.md#the-smallest-decision). A late change after delivery becomes a separately scoped follow-up. Never use repeated approval behavior to silently expand permission.

Example for OGM — a mock and its test fixture are ready. A reviewer asks for a different mock. Keep the independent fixture only if its inputs still match. Invalidate the prototype and implementation evidence that consumed the earlier mock. If two required Requests exist, accepting one twice cannot satisfy both. A Command also cannot clear an independent pause, blocker or superseding change. [Review fixture](reviews/14-26.md#v1-19-d)

## Where the guidance belongs

| Trigger | Existing skill or component | Output and stopping point |
| --- | --- | --- |
| One uncertain requirement | [/aiur-research-spike](SKILLS.md#aiur-research-spike) and [/aiur-build-order proof](SKILLS.md#aiur-build-order-proof) | One disputed assumption, evidence and the cheapest counterexample. For a formal candidate, freeze the independent statement and choose [the smallest check](ASSURANCE.md). |
| Independently useful results | [/aiur-build-order split](SKILLS.md#aiur-build-order-split) | Name each result, its consumer and shared edit conflicts. If only one result survives, use one agent. |
| Repeated handoff or a real wait | [/aiur-workflow](SKILLS.md#aiur-workflow) and [distill](SKILLS.md#aiur-workflow-distill) | Capture the observed inputs, completion evidence, return and stop rule. Prefer an existing host. Avoid promoting one successful chat into a reusable workflow. |
| Check can accept the wrong answer | [/aiur-component-test scenarios](SKILLS.md#aiur-component-test-scenarios) and [verify](SKILLS.md#aiur-component-test-verify) | Break an example deliberately in a disposable fixture. A proof stays scoped to its statement. Compare the deployed consumer independently. |
| Recurring waste | [Analytics](../components/BO-33.md), [/aiur-meta-improve](SKILLS.md#aiur-meta-improve) and [Optimize](OPTIMIZE.md) | Compare saved windows and propose one reversible change via Request. Keep a no-change control. Never auto-apply a rule because a single trial improved. |

Use a link when sharing judgment. Use a versioned package call when a consumer needs an actual operation or receipt. A missing optional skill must not block a normal direct fix. The [21 focused examples](workflow-choices.json) are folded into the appropriate issue briefs, including provider usage, spend, CI and the optional Executor. They do not expand filed paths or introduce a new mandatory suite.

## Apply this in the software Aiur builds

**Application with an existing test runner.** For the [game transfer example](../../../2026-12-17-reuse-options/probes/TRANSFER.md), preserve the total, allow an exact fill and reject overflow without changing either side. One branch checks the arithmetic. Another displays a supplied result. Only the combined browser run can verify a real transfer after reload. Keep the arithmetic proof or property test in the project. Its app need not depend on an orchestration engine.

**Project with an actual long-running workflow.** A creator's preview can wait across machines. Use OGM's own project policy for which approvals matter, and let its host recover the same preview by operation key. Exercise approval of an outdated mock, restart after creating the preview and duplicate notification. If the existing host passes, leave the graph there. If a new engine wins, keep the public product interfaces and remove the competing recovery path.

**On Aiur itself.** A broken main needs the exact first failing job, one reproducer and one repair owner. Identify shared causes before distributing work. A new green subset cannot release a different failure. [Main Branch Health](TEST-HEALTH.md) supplies the baseline. [Evidence](../components/BO-10.md), [review policy](../components/BO-14.md) and [landing](QUEUE.md) keep their existing authorities. A tool, agent or workflow declaring success cannot override the required checks.

## Adoption order and exit

1. Keep the [supervised Runner pilot](../launch/PILOT.md). Test one native session and a disconnect before choosing a bare-API SDK. Use only the necessary dependency operation in its own Aiur package. No new prerequisite for the pilot.
2. With Request and Message Delivery, exercise one creator handoff. A manual sequence is the control. Only a demonstrated repeated wait or recovery failure justifies bringing BO-19 forward.
3. When Build Order is active, compare projection plus library against the direct walk including invalid input and explanation costs. For a coordinated workflow compare a single host-appropriate backend against the reducer through two simultaneous recoveries, stale approvals and a changed definition. Do not trial multiple new services by default.
4. In the [existing benchmark](../../BENCHMARK.md) add a separate, paired comparison of direct, bounded repair and graph execution. Use a simple fix and a genuinely separable task, identical starting snapshots, independent graders and a shared total allowance. Include failed runs and carry setup, elapsed time to verified delivery, tokens, manual minutes, stalled time, rework and infrastructure cost. Require a repeatable benefit or a demonstrated failure the smaller path cannot handle. Remove structure after upgrades if the advantage disappears.

No paid runs or production integrations are implied. The current experiments test semantics on one machine. The effect on delivery time, the cost of continuing through real upgrades and the best backend for each host remain open.
