# Aiur V1 research handoff — readiness, recovery and the January 4 forecast

**For the Aiur research lead · December 30, 2026 · Target Monday, January 4, 2027 at 08:00 UTC**

**First assignment — tell the owner what will actually work by Monday.** Audit the remaining work, reconcile the tickets and return a dated forecast for each of the three milestones below. Start with the user experience. A short list of open tickets is useful only if it covers the work required to deliver that experience.

The owner wants maximum useful progress by Monday. The strongest demonstration would be a real ticket moving from pickup through a verified change, including interrupted communication and an automated review cycle, without a lead manually moving it between stages. Keep the existing Open Game Maker (OGM) dispatcher and writer in charge while testing replacements.

## 1. Deliver the readiness forecast first

[Original discussion guide](https://github.com/aiur-team/aiur/blob/92542918610cea651da3d95be3dd0def96254c2d/docs/research/2026-12-30-build-state/README.md) · [Live delivery plan #10291](https://github.com/aiur-team/aiur/issues/10291) · [V1 source inspected December 30](https://github.com/aiur-team/aiur/tree/5806feceee2a59b861beef677b4ce5193a242675) · [Original component map](https://github.com/aiur-team/aiur/blob/92542918610cea651da3d95be3dd0def96254c2d/docs/research/2026-12-30-build-state/COMPONENTS.md)

| Milestone | What earns credit | What the owner needs back |
| --- | --- | --- |
| 1. Individual components | A named operation works for its intended caller. Identify skill-only, code, hybrid, platform-specific and design-only entries. | For all 48 public groups, identify usable operations, missing pieces, tests, required host and follow-up tickets. |
| 2. Integrated workflows | Real packages pass state, permissions, evidence and failures across boundaries. Document every manual relay and simulated peer. | Map each transition to the caller and receiving code. Identify missing connections, retries, ownership checks and dependencies. |
| 3. End-to-end readiness | An intended user gets the promised outcome on the target environment. The factory survives disconnection, repetition and changed decisions. | Show the evidence for each journey, residual risk, host coverage and interventions. Separate OGM developer use, embedded creator use and production rollout. |

**State at handoff.** The original snapshot counted 261 completed tickets out of 285. Its 24 remaining items included 17 active checks, six deferred Phone and Watch issues and the held fleet exercise [#9343](https://github.com/aiur-team/aiur/issues/9343). The original 44 groups and four additional public groups have different denominators. Private packages, closed tickets and behaviors proven in the field are separate counts. Do not extrapolate a percentage of effort or a completion date from them.

**Live recheck, December 30.** All 17 active checks named in the snapshot were still open. [Intake #10232](https://github.com/aiur-team/aiur/issues/10232), outside that original graph, closed at 21:18 UTC. Its [consumer example](https://github.com/aiur-team/aiur/blob/e34d91b3d6a6124dc46bb639c32fbd0f61991998/components/group-intake/examples/outcomes.mts) and issue report cover four installed packages, SQLite records and pickup checks. That advances integration evidence. It leaves open how a real creator’s evolving request fares through delivery. Refresh statuses, comments, merged code and dependencies before forecasting.

### Research spike and ticket breakdown

1. Build one record per user-visible outcome. Include the trigger, responsible component, exact implementation link, connected consumer, latest revision, observed result, failure case, remaining gap and linked issue. Distinguish planned, implemented, exercised with simulated peers, supervised live and independently recovered. Mark unknowns explicitly.

2. Check closed parents and open follow-ups. Update existing tickets first where authorized. Create only uncovered work, with a single accountable owner, dependencies, affected files, pass and failure examples, evidence required and estimated effort. Split missing implementation from missing validation. If tracker writes are unavailable, return the proposed edits and ready-to-file tickets.

3. Estimate remaining engineering time separately from waiting for approval, a host, CI, review and retries. Use recent comparable work. Model dependencies and shared files or runners. A parallel worker cannot shorten a blocked serial step. Identify the highest-impact uncertainty and the cheapest check that resolves it.

4. Send the owner a first forecast as soon as this pass is complete. For each milestone state the scope likely by Monday, earliest credible, expected and conservative dates, confidence, staffing assumptions and what would change the forecast. Include unfinished work and the next update trigger. Reforecast after the live Runner result and the first independent host repeat.

**Current assessment, not a measured ETA.** The target is at risk. The December 30 Runner checkpoint slipped. I would plan around a supervised demonstrator and explicitly list which unattended behaviors remain unproven. The researcher should challenge that assessment. If no provider route is available, say which milestones can still advance and which date cannot be supported.

### Work that can proceed in parallel

- **Critical path.** [Runner #9064](https://github.com/aiur-team/aiur/issues/9064) → [project restart #9202](https://github.com/aiur-team/aiur/issues/9202) → [gateway replacement #9206](https://github.com/aiur-team/aiur/issues/9206) → [device pairing #9314](https://github.com/aiur-team/aiur/issues/9314) → [alerts #9317](https://github.com/aiur-team/aiur/issues/9317). Confirm whether this whole chain is necessary for each promised Monday outcome. Device evidence may matter to full release without blocking a smaller developer demonstration.

- **Other affected checks.** Ticket recovery [#9095](https://github.com/aiur-team/aiur/issues/9095), workflow [#9133](https://github.com/aiur-team/aiur/issues/9133), telemetry [#9179](https://github.com/aiur-team/aiur/issues/9179), listeners [#9254](https://github.com/aiur-team/aiur/issues/9254), snapshots [#9183](https://github.com/aiur-team/aiur/issues/9183), analytics [#9187](https://github.com/aiur-team/aiur/issues/9187), transcripts [#9258](https://github.com/aiur-team/aiur/issues/9258), Executor [#9346](https://github.com/aiur-team/aiur/issues/9346), Fleet [#9210](https://github.com/aiur-team/aiur/issues/9210), rollback [#9278](https://github.com/aiur-team/aiur/issues/9278), Dashboard [#9282](https://github.com/aiur-team/aiur/issues/9282) and preview [#9301](https://github.com/aiur-team/aiur/issues/9301). Prepare independent fixtures, compare packages and isolate missing integration before the live dependency clears. Credit the final checks only when their own prerequisites pass.

- **Capacity experiment to estimate.** Compare the current Codex lead plus one or two Claude sessions with a split where Claude on the NUC exercises the live route, the PC independently verifies recovery and cloud workers cover isolated audits or consumer tests. Estimate time saved after coordination, review, CI contention and provider limits. Verify whether this specific Codex environment can provision, observe and retire independent cloud sessions. Do not assume local subagents provide that ability.

- **Challenge this staffing idea.** Compare against adding no agents, shortening the critical test, reserving CI for fixes, preparing test data early and removing manual handoffs. Recommend the smallest change that materially improves Monday’s outcome. Identify the point at which extra parallelism makes delivery slower.

## 2. Core acceptance test — one ticket through recovery and review

The owner wants the following journey prioritized. Treat it as an acceptance proposal. No complete live run was established in this discussion. Use a bounded OGM task with a visible result, a named review criterion and a small independent verification check.

**First isolate Runner.** The owner suggests a Codex-to-Claude handoff using the OGM agent and existing Claude and Codex installations on the NUC. The [two-client report](https://github.com/aiur-team/aiur/issues/9064#issuecomment-8220973837) used scripted provider replies. Before any live test, confirm the permitted identity and included subscription route, spending allowance, tool scope, hard stop, target-host isolation and absence of paid fallback. The proposal itself grants no authority to run a trial.

Deliberately lose the launch reply after acceptance. From a fresh authorized client, retrieve the same provider turn, verify the promised artifact and confirm termination. Record provider submissions, actual starts, attempts, output and stop evidence separately. Expect one worker and one verified result. If acceptance cannot be determined, preserve uncertainty and prevent a second launch. Test cancellation and late completion separately. A local receipt or a clean exit cannot by itself prove provider behavior.

**Then test the complete path.** Capture the revision, event, responsible operation, acknowledgement and user-visible result at each step. Count any human intervention that the design claims to automate.

1. **Intent and order.** Give one request that grows into three outcomes. Intake identifies them, checks related work and records each obligation. Build Order and the queue preserve priorities, dependencies and overlapping write scope. Two workers may prepare independent work. Only the authorized owner edits the contested scope.

2. **Before the first turn.** Refresh the approved base and verify its revision. Prepare the worktree, branch, access and sandbox. Restore only matching warm inputs into a private workspace. Test a stale cache and an interrupted setup. Resolve the project’s instructions, Aiur role, model, version, effort, tools, mandatory guides, other owners and relevant subscriptions. Deliver the current ticket and acceptance criteria. Record evidence of receipt. Missing mandatory access should stop the affected step before model work.

3. **Execution.** Observe milestones, budget and remaining time. Confirm the worker can receive relevant upstream changes and contact another owner. Persist progress on the authorized branch at useful milestones. A worker discovering unexpected complexity should surface the mismatch and preserve quality rather than rush to meet an estimate.

4. **PR and review.** Opening the PR should trigger the configured independent reviewer once. Give it the exact head, review role and applicable review skills, including Compound Engineering review where configured. The coding agent can sleep. Review comments wake the correct writer. After a fix or response, wake the reviewer against the new head. Do not depend on a model remembering a courtesy reply.

5. **Fault injection.** Drop a webhook, replay it twice, restart a listener, change the PR head during review and interrupt the writer after its fix. Reconcile against durable PR and ticket evidence. Verify no duplicate reviewer, lost blocker, stale approval, orphan wait or permanent dependence on Executor. Record what wakes a sleeping agent, who retries and when uncertainty requires a person.

6. **Finish.** Validate the approved integration candidate and confirm the actual target commit. Where the promise is user-visible, verify the serving build, audience and behavior. A merge alone does not show a playable result. Keep an unrelated request alive across closure. Repeat from another host before claiming cross-machine recovery.

**Evidence to compare.** The [pre-turn audit](https://github.com/aiur-team/aiur/blob/5806feceee2a59b861beef677b4ce5193a242675/docs/research/2026-12-27-v0-outcomes/maintainers.md) documents missing branch behavior and later corrections. The [scheduler example](https://github.com/aiur-team/aiur/blob/5806feceee2a59b861beef677b4ce5193a242675/components/group-scheduler/examples/README.md) exercises preparations with local fixtures and a supervised handoff. [Workspace prewarming](https://github.com/aiur-team/aiur/blob/5806feceee2a59b861beef677b4ce5193a242675/components/workspace-prewarming/examples/README.md) demonstrates private reuse in a disposable repository. The [qualified Sandbox result](https://github.com/aiur-team/aiur/issues/9112#issuecomment-8202818589) covers one Linux host. None alone establishes automatic startup on the NUC.

## 3. Product direction from the ten discussion questions

These are the owner’s priorities. Implementation suggestions and tests below remain open to challenge. The researcher should preserve existing behavior that meets the goal and identify the smallest change where evidence shows a gap.

### 1 · Preserve intent when work grows

Let users speak freely. An unrelated issue spotted in a screenshot should reach the right owner without derailing the original ticket. Compare desired outcomes, reuse an existing ticket where appropriate and retain a reference to the original context. Automated checks can establish that words were accounted for. They cannot establish that the agent understood them correctly.

**Proposed safety net.** Have Meta Improve compare approved conversation excerpts, tickets and delivered behavior. Use inexpensive signals, sample apparently successful runs and investigate credible mismatches. Where clarification would change the outcome, surface it through Request. Count false alarms and token cost. Recheck [repeat faults #10236](https://github.com/aiur-team/aiur/issues/10236), [outstanding promises #10238](https://github.com/aiur-team/aiur/issues/10238) and [independent checks #10239](https://github.com/aiur-team/aiur/issues/10239).

### 2 · Executor is optional

Executor is a convenient user entry point for intent, delegation, reprioritization and additional context. It can temporarily identify gaps while V1 matures. Once intent and priorities are known, the factory should advance eligible work independently. Workers should raise Requests directly. Meta Improve can inspect broader trends.

**Acceptance case.** Close Executor after dispatch. Leave one task paused for a user decision, let another proceed and submit the answer directly from the user. Verify the right work resumes once. A silent gateway cannot prove a worker stopped. Confirm ownership and reconcile prior effects before reassignment. See [Executor #9346](https://github.com/aiur-team/aiur/issues/9346) and [deferred work #10233](https://github.com/aiur-team/aiur/issues/10233).

### 3 · Prepare the worker and automate both sides of review

Use the end-to-end test above as the organizing scenario. A role label supplies context and does not confer permission. Re-evaluate the role when the work crosses into a new domain. Check the project’s prompt, tools and mandatory guides at the actual receiving session. Show when guidance was delivered and whether it affected the outcome.

**Gap to resolve.** Assign one owner for each trigger, acknowledgement and recovery rule. Prove that a missed message cannot silently strand a ticket. See [Runner session code](https://github.com/aiur-team/aiur/blob/5806feceee2a59b861beef677b4ce5193a242675/components/group-runner/src/session.ts), [event subscriptions](https://github.com/aiur-team/aiur/blob/5806feceee2a59b861beef677b4ce5193a242675/components/event-journal/subscriptions.ts) and [listener recovery](https://github.com/aiur-team/aiur/issues/9254).

### 4 · Let users control delegation cost

The owner wants configurable defaults and room for an agent to respond to new complexity. Start low-effort work on a proportionate route. A cheap native helper is appropriate only when it meets the task’s needs for input, observability, messaging, isolation and recovery. An agent may suggest a heavier route when it discovers more work.

**Recommendation.** Allow escalation within explicit project, capability and spending limits. Ask before crossing them. Record why the selected [model and effort](https://github.com/aiur-team/aiur/blob/5806feceee2a59b861beef677b4ce5193a242675/components/group-providers/choose.ts) changed. Do not silently switch accounts or payment sources. The user has not chosen a universal cost threshold.

### 5 · Keep progress, questions, review and approval distinct

**Progress.** The owner wants a configurable percentage and a short step description, with screenshots visible in the conversation and reusable in OGM by ticket and agent. [Runner](https://github.com/aiur-team/aiur/blob/5806feceee2a59b861beef677b4ce5193a242675/components/group-runner/src/session.ts) can request progress on an existing turn and [record estimates or milestones](https://github.com/aiur-team/aiur/blob/5806feceee2a59b861beef677b4ce5193a242675/components/group-runner/src/progress.ts). That leaves a gap if a user expects a wall-clock ping during a long silent step. Show last observation and unknown progress honestly. Decide whether additional polling justifies its cost.

**Requests.** Provide a concise summary, optional detail, recommendation, alternatives and helpful visuals. Use one decision record across chat, the wrapper and the Dashboard inbox. Support thumbs up, thumbs down, notes, no selection and requests for revision. A user must be able to reject every option without approving a default. [Review contracts](https://github.com/aiur-team/aiur/blob/5806feceee2a59b861beef677b4ce5193a242675/components/request/examples/REVIEWS.md) exist. [OGM evidence](https://github.com/aiur-team/aiur/blob/92542918610cea651da3d95be3dd0def96254c2d/docs/research/2026-12-30-build-state/OGM.md) describes 132 synthetic responses. Exercise the actual UI, lost receipt, duplicate submission and changed options in [#10295](https://github.com/aiur-team/aiur/issues/10295). Check [Dashboard #9906](https://github.com/aiur-team/aiur/issues/9906) and [ticket details #10296](https://github.com/aiur-team/aiur/issues/10296) separately.

**Personalization and authority.** Allow different interruption preferences by person, project and area. Feedback can suggest a preference. Seek an explicit standing instruction before treating it as authority. [Wait handling](https://github.com/aiur-team/aiur/blob/5806feceee2a59b861beef677b4ce5193a242675/components/request/request-service/waits.ts) and [#10237](https://github.com/aiur-team/aiur/issues/10237) cover delegated answers and limits. Confirm that a configured Executor can observe eligible Requests and resolve only permitted ones. Protected approvals, spending and image selections remain with the authorized user. Silence never grants permission.

**Late answers.** When the configured policy permits a low-risk, reversible default, continue and keep the Request visible. Block only the affected step for a consequential decision. Apply a changed answer to current work if possible. After merge, preserve the original completion and create or reuse one linked correction. Give its agent the decision revision, relevant prior context, delivered revision and new acceptance check. [Request policy](https://github.com/aiur-team/aiur/blob/5806feceee2a59b861beef677b4ce5193a242675/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/REQUEST.md) and [Intake code](https://github.com/aiur-team/aiur/blob/5806feceee2a59b861beef677b4ce5193a242675/components/group-intake/src/submit.ts) cover part of this. Test a reply racing the merge and a second reply after a lost acknowledgement. Confirm the next worker actually receives the context.

### 6 · Balance new starts against delivery capacity

The owner favors a configurable default that helps finish work when CI or merging is saturated. OGM has experienced repeated branch updates while main advances. Reuse the [landing research](https://github.com/aiur-team/aiur/blob/5806feceee2a59b861beef677b4ce5193a242675/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/LANDING.md) and [queue guidance](https://github.com/aiur-team/aiur/blob/5806feceee2a59b861beef677b4ce5193a242675/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/QUEUE.md). Verify the active path for each repository before tuning it. A configured workflow trigger alone cannot establish which queue is active.

When the queue grows, reduce new starts on that target. Use available gateways for safe local checks, repair or assembling compatible reviewed changes. Protect independent projects. Measure whether this reduces CI waiting, repeated checks and branch churn. Local results cannot bypass required hosted checks. Compare [queue priority and idle work #10235](https://github.com/aiur-team/aiur/issues/10235) with actual landing pressure.

### 7 · Measure productivity and quality together

The owner expects automation to help but wants evidence. Establish a baseline now. Pair comparable OGM changes with and without a read-only Aiur recommendation. Record the original plan, whether the recommendation changed it, manual relays, retries, total tokens and spend through review, idle time despite capacity, CI consumption, rework and elapsed time to verified delivery. Report time to merge and time to playable delivery separately. Include failed, blocked and abandoned work.

Once the pipeline is credible, run qualitative reviews of maintainability, clarity, reuse and user experience. Compare concrete changes with the same rubric and record disagreements. Include unnecessary instructions, redundant process and the review cost itself. Avoid claiming improvement from one successful demonstration.

### 8 · Put reliable transitions in code

Use skills for interpretation, prioritization and ambiguous tradeoffs. Use code for durable ownership, permissions, idempotent effects, deadlines and repeatable transitions. The owner supports reviewing the seams between components first. For each handoff ask what still happens if a model forgets an instruction. Prefer evidence from the destination over conversational assurances. Add an enforcement step only when it prevents a material failure at reasonable cost.

### 9 · Make Verify understandable and keep a small proof baseline

**Owner direction.** Start by improving the Verify page. Use the homepage’s diagram library to show an assertion, its assumptions, the relevant states, the path a checker ruled out and the source operation it covers. Label unit tests, bounded model checks, general mathematical theorems, implementation comparisons and live observations separately. Link each result to the revision and disclose its limits.

[The evidence guide](https://github.com/aiur-team/aiur/blob/92542918610cea651da3d95be3dd0def96254c2d/docs/research/2026-12-30-build-state/EVIDENCE.md) reports 838 named checks across 84 models and 3,957 component tests. Fourteen comparisons exercised 3,524 inputs across six groups in the selected sample. These counts cannot establish proof of all implementations. A previous duplicate-attempt rule changed, leaving 3,660 historical verdicts unverified against the revised behavior. Show stale evidence prominently.

**Scope question for the researcher.** The owner wants one or two meaningful high-level proofs per component as a foundation, with deeper coverage potentially deferred. Identify what already satisfies that intent, clarify whether the unit is a public group or an individual tool and estimate maintenance effort separately. Compare keeping a small stable core now with expanding after integration. Include proof changes per spec revision, build cost, defects found and evidence that Lean models still match actual behavior. A useful first example is preserving one accepted attempt when a launch reply is lost.

### 10 · Make OGM the first reference implementation

**Stage A — use Aiur while developing OGM.** Start with the closest-to-ready components outside the product. Have the OGM lead use reviewed, pinned operations on real work and record whether decisions improve. Eight real development tickets provided coordination evidence. A 119-step plan replay used real rows. Neither proves acceleration or unattended delivery.

**Stage B — embed proven operations.** Follow [the OGM adoption study](https://github.com/aiur-team/aiur/blob/92542918610cea651da3d95be3dd0def96254c2d/docs/research/2026-12-30-build-state/OGM.md). Begin with Build Order, ticket detail and task views. Move to decisions and chat after evidence supports them. Compare old and new reads on the same authorized inputs. Keep one writer and an explicit rollback path. Replace temporary OGM code once a reversible trial establishes equivalent behavior, access revocation and recovery. OGM owns creator scope, game rules, assets, playability and presentation.

**Package boundary.** Pin the smallest reviewed import. Test installation size, modules actually loaded, emitted JavaScript, deferred chunks and host latency separately. The three-module Build Order result is specific to that comparison. The [proposed Aiur wrapper](https://github.com/aiur-team/aiur/issues/9422) is not an installed production umbrella. Avoid imposing unrelated services or proof toolchains on an embedded reader.

## 4. What to return to the owner

- **Monday outlook.** State what a user can do now, what they are likely to do on January 4 and what remains supervised. Give each milestone its own forecast, confidence, dependencies and next evidence date. Explain any gap between ticket completion and real use.

- **Reconciled backlog.** Link updated and new tickets, distinguish covered work from unresolved scope and identify every manual handoff on the core journey. Include an explicit list of evidence missing for each completion claim.

- **Acceleration recommendation.** State whether the proposed NUC, PC and cloud split beats the present staffing. Include the best alternative with no new agents, cost, capacity constraints and the expected effect on the critical path.

- **Decisions needed.** Identify the smallest outstanding authorization for the live trial, what requires user judgment and what can proceed under existing permissions. Include the Verify investment recommendation and OGM adoption order.

This brief records product direction and requests research. It does not grant credentials, spending authority, deployment approval, permission to change the OGM writer or sign-off on any component. The owner will forward it to the research lead.
