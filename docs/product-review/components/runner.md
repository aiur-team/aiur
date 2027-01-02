# Runner

**Product design approved January 2, 2027. Engineering acceptance remains open.** See [the new owner handoff](../2027-01-02-v1-research-handoff.md) and [live recovery #9064](https://github.com/aiur-team/aiur/issues/9064). Recover the original accepted turn, output and exit after losing a reply. Do not restart an uncertain attempt to discover if it ran. The discussion below is historical.

Product preferences for the researcher to assess across Aiur — lean functional where practical, especially in Rust and TypeScript. Minimize redundant state. Preserve what the responsible layer needs for fast recovery. Avoid duplicating ticket and worker lifecycles. Prefer GitHub for shared progress across gateways. Unknown start blocks replacement even after expiry under BO-09 V1-09-D. No new takeover policy agreed. A change of login must not create another claim. Reviewer accepts limited loss of unpublished edits. Favor frequent pushes to the ticket branch over synchronizing unfinished work across machines.

## Takeaways

- Reviewer wants continuous improvement of the product and how the factory works. Assess missed intent even in apparently successful runs. A dedicated reviewer is one option.

- Users should be free to give mixed feedback. Keep unrelated work with the right owner, retain the useful context and avoid duplicate tickets and notifications.

- Known steps should receive mandatory role instructions automatically. Detecting an unplanned change of domain is separate. At c2f6c95 milestone pushes and remaining-time guidance are now present in the code role and Runner cloud fixture respectively.

- Direct work can become invisible if interrupted. Consider when to attach it to an existing ticket or propose one. No blanket requirement.

- Reviewer direction — design every component for formal verification and support other projects. Running formal checks may remain optional. V1 identifies optional formal candidates for 20 of 78 owners. A model check does not certify the shipped code.

- Reviewer asks for a clear reason for each language boundary. Multiple languages are acceptable when responsibilities justify them.

- BO-01 proposes TypeScript first. The [reuse comparison](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-17-reuse-options/guide/01-13.md#bo-01) leaves process supervision open to Rust.

- Reviewer values deadline awareness and recovery without rushed output or repeated starts. An estimate can be wrong. Keep quality criteria intact. No extension policy selected.

- Standalone capability discovery should send no prompt and launch no worker. Already covered in the proposed BO-20 design.

- Minor naming feedback on `/aiur-agent-run run`. No rename selected.

- Frequent pushes are a reviewer preference. No corresponding V1 cadence rule found. Consider lightweight guidance before enforcement.

- Agent Runner owns one bounded attempt and its history. Capability Routing is separate guidance for checking a session and selecting an authorized path. A direct supported session needs no bridge.
- Proposed success case — disconnect while an agent reproduces a failing test. Reconnect with the original key, see missed progress, retrieve the report and check it independently. Count one launch.
- Recovery case — if the launch reply disappears, look up the attempt before retrying. If still uncertain, show that uncertainty. Preserve the payer and deadline. A clean exit alone cannot prove delivery.
- Reviewer found “Check which tools are available” ambiguous. Suggested wording for review — “Check what this agent session can do.” No approval. Next explore retry identity.
- Executor guidance cannot authorize launches. Open — what delegation needs approval?
- The prompt can come from an app or agent. Executor is optional. Open — should follow-ups target the same session by default? No disagreement recorded.

<a name="review-01"></a>

## 2026-12-21 · Opening review

**Prompt.** What does the Runner card promise, and when would it improve on simply asking an agent directly?

**Answer.** The card groups two tools. BO-01 binds limits and tracks progress, answer and exit. BO-20 checks individual operations such as reply and reconnect and can recommend an approved alternative for missing functionality. A lost acknowledgment leaves delivery unknown. Changing routes immediately risks duplicate work. My recommendation is to start with the native session and test whether recovery adds value before adding another channel.

**Evidence and limits.** The card says “Reconnect without starting over.” The V1 guides qualify this by session capability. Both preview endpoints returned 401, so the live rendering is unverified. The seven issues are open. #9061 only reserves an attempt. #9063 and #9064 describe recovery checks. #9136 covers lost message receipts. These are plans, with no live trial or user feedback yet.

**Sources and possible change targets.** See [Runner index](../README.md#runner) for exact spec, study and issue links. At [V1 e5686e9](https://github.com/aiur-team/aiur/tree/e5686e9b2338ff719ac57e93a58d077e51192de7), under `docs/research/2026-12-15-aiur-v1-component-review/` see `studies/round-1-run.md` and within `implementation/` see `launch/CLOUD.md`, `components/BO-01.md` (#9061–#9064), `components/BO-20.md` (#9134–#9136), `guides/01-13.json` and `guides/14-26.json`. Card source on main is `website/public/directory.json` → Runner. Routes are `/#component/group-runner`, `/docs/?group=runner#component-detail`, `/docs/components/group-runner` and `/docs/components/capability-routing`. No changes requested to those sources.

<a name="review-02"></a>

## 2026-12-21 · Reading the prompt arrow

**Question.** Before discussing pain points, the reviewer wanted to test two readings of the diagram. Can a custom chat app start an agent, and can a lead agent delegate several tickets through Runner?

**Answer.** Both are callers. A direct run needs no ticket. For coordinated work, each authorized child has a separate attempt with permission checked again at launch. BO-01 (#9061, #9062, #9064) covers binding and delegation. The arrow represents a task request. A chat message may instead be a follow-up if the session permits it (BO-20 #9134–#9135 and CLOUD.md). Proposed check — one agent handling three independent tickets can track three attempts and reconnect to just one.

**Clarification.** The reviewer asked whether “coordinator” named another component. That was shorthand for the lead agent. The reviewer’s original term matches [Executor](../README.md#executor), a separate optional tool for planning, delegation and supervision (implementation/components/BO-78.md and integration/GROUPS.md under the review root above). An existing lead can call Runner directly. No new component or decision. Open question for the diagram — what should a second message do?

<a name="review-03"></a>

## 2026-12-21 · Executor handoff

**Question.** The skill-led label prompted a closer look at where planning ends and execution begins. How would the lead agent send work to Runner?

**Answer.** The Executor diagram labels the lead “Coordinator.” The proposed /aiur-executor briefing gives an existing agent the goal, allowed projects, limits and stopping conditions. It picks a next action and explains why. The coordinate example is a recommendation. Work Claims (BO-03) resolves competing ownership, Ticket Handling (BO-09) determines resumable steps and Request (BO-15) handles decisions. When Runner is selected, it checks the current grant and binds the authorized child to one attempt. No dedicated Executor-to-Runner API is specified.

**Evidence and alternative.** [Executor sources](../README.md#executor), implementation/components/BO-78.md, implementation/guides/66-78.json and studies/round-2-work.md at the revision above. Main directory card executor-fallback mentions a small recovery helper. Open #9344–#9346 specify a skill, reconnect guidance and an example. Reuse owner records without adding a persistent supervisor. Runner #9061–#9063 cover the attempt side.

**Proposed check.** Two independent tickets can proceed. If the lead closes and returns after losing one launch reply, inspect the original records before acting. No duplicate worker. This is a design example only. No user decision yet on autonomous delegation.

<a name="review-04"></a>

## 2026-12-21 · From the card to the code

**Prompt and feedback.** The reviewer found it hard to tell what Runner owns. The first feature sounded like the Skills directory. Before testing failure cases, they asked about Aiur’s programming style, then which responsibilities belong to skills and which to code.

**Design answer.** V1.md and DESIGN.md at the review root above favor independently installable packages. Each operation’s owner handles validation, state changes and errors. No project-wide OO or functional rule was found. Named operations leave internal structure open. Prefer small functions here unless a class solves a specific lifetime problem. This is advice only.

**Skill boundary.** Per implementation/integration/SKILLS.md, /aiur (BO-42, Skills card /#component/group-discovery) finds a guide. /aiur-tools route checks whether this session can do the requested operation for this destination, including whether a reply is possible. BO-20 #9134–#9136 describe guidance and examples, with permission checks enforced by the destination. /aiur-agent-run run guides one launch or recovery. The caller chooses the task and role. The provider runs the agent loop.

**Code boundary.** In the proposed components/group-runner/src/ package, attempt.ts → reserveAttempt (#9061) binds one intent to a key with zero launches. session.ts → openSession (#9062) binds the session, instructions and tool limits before the first turn. recovery.ts → recoverAttempt (#9063) reads missed events and separates answer, output and exit. The run operation ties these together. examples/delegate.mts (#9064) demonstrates use from another process. These are plans, with no class hierarchy specified.

**Candidate check and open point.** A guide can be installed while a particular session cannot reply. Show the missing capability before relying on a reply. Suggested copy above targets the main Runner group feature and corresponding docs. No change requested to Skills. How should a caller identify a deliberate second run of the same prompt?

<a name="review-05"></a>

## 2026-12-21 · Ticket progress and fleet stalls

**Trigger.** Before exploring attempt reservation, the reviewer asked how Runner relates to ticket progress. In their V0 experience, coupled worker and ticket states accumulated exceptions until the fleet repeatedly stopped. This is reported experience. The exact failure mechanism remains open.

**Feedback.** The earlier suggestion to prefer functions now has a broader rationale and explicit reviewer support. Keep state minimal where practical across Aiur. This is a preference, without a blanket ban on classes or durable records.

**V1 proposal.** Under implementation/components/, BO-03.md (#9069) gives scoped ownership. BO-01.md (#9061–#9063) retains attempt identity and outcomes. BO-09.md (#9092–#9095) derives Open, Active or Done and the next action from current evidence, showing holds and blockers separately. A standalone run needs no ticket. See [Tickets](README.md#tickets) and Runner guides and cards. Consider reflecting this preference in DESIGN.md and V1.md during primary review.

**Recommendation and proposed acceptance.** Keep decide.ts deterministic given the same evidence, revision and time. Isolate writes in operations such as closeIfCurrent. If a worker opens a PR then vanishes, rediscover that PR and request review once. Keep the ticket Active pending review. If launch status remains unknown, hold duplicate work for that scope while independent tickets proceed. Avoid a mirrored worker state on every ticket. Which V0 condition caused unrelated work to stop?

<a name="review-06"></a>

## 2026-12-21 · Where progress lives

**Correction and motivation.** The reviewer clarified the V0 lesson. Minimizing state alone misses the goal. Prefer GitHub for shared work and ticket history while recognizing that each workspace can have unpublished changes or a stale checkout. Detect and recover quickly from worker failure, gateway loss and duplicate effort. No recovery time target chosen.

**Answer.** GitHub can establish the shared issue, PR and published revision. It cannot reveal unsent edits or prove that a disconnected process stopped. Work Claims controls publication authority. Runner tracks the attempt. Gateway checks the original remote operation. Preserve uncertain workspace contents. This refines the earlier functional preference. Storing recovery evidence is valuable.

**Proposed example.** Disconnect after a PR opens. Locate it and continue review without another launch. If no shared result is visible, inspect the original attempt and receipt, flag uncertainty promptly and keep unrelated work moving. On authorized transfer, reject stale publication from the returning worker and preserve its unique changes. Measure detection time, time to safe progress and duplicate work separately. Unresolved tradeoff — automatic takeover after claim expiry can repeat local effort. Waiting can delay recovery.

**Related targets.** Runner BO-01 #9061/#9063 and Ticket Handling BO-09 #9093. Under implementation/components/ see BO-07.md #9085, BO-03.md #9069/#9071, BO-26.md #9158 and BO-38.md #9203/#9205. Cross-reference [Tickets](README.md#tickets), [Workspaces](README.md#workspaces) and [Gateway](README.md#gateway) cards and guides. These are proposed checks. No sign-off.

<a name="review-07"></a>

## 2026-12-21 · Multi-gateway work without a central coordinator

**Reason for the preference.** The reviewer wants multiple machines to cooperate by reading shared ticket state and work progress from GitHub. Requiring a central agent or a second synchronized ticket database would undermine that benefit. This did not answer the earlier timeout question.

**Answer and evidence.** For GitHub-backed projects, derive the next action from issue history and linked work. BO-07 #9085 covers independent GitHub reads and BO-09 #9092–#9093 covers the decision. A shared read leaves a race between two callers. BO-03 #9069 requires a single atomic winner before coordinated launch (BO-01 #9061). BO-03 #9071 separately protects publication where supported. A label alone cannot guarantee either. GitHub support for all protected operations remains unverified. No requirement to remove other tracker adapters.

**Acceptance proposal.** Start a fresh gateway with no first-machine cache. It should identify an existing PR and pending review. Race both machines for an unclaimed ticket and observe only one authorized start. Open question for the Runner and Tickets guides — what evidence of progress should reach GitHub before a PR exists?

<a name="review-08"></a>

## 2026-12-21 · How to interpret this review

**Clarification.** Discussion of GitHub, functional design and recovery raised a risk that examples could be read as instructions to redesign V1. The reviewer is offering a product perspective and delegates technical choices to the researcher.

**Response.** Added guidance to the shared handoff for every component. Assess the existing proposal first. Preserve a design that meets the goal. For Runner, consider whether a second gateway can resume safely without duplicating work. The researcher can choose how to demonstrate this and which records are necessary. Earlier references to BO-01, BO-03, BO-07, BO-09, BO-26 and BO-38 identify places to check, without implying defects or required edits. No additional acceptance requirement, implementation approval or sign-off.

<a name="review-09"></a>

## 2026-12-21 · Attempt identity across gateways and provider profiles

**Question.** In the attempt walkthrough, the reviewer asked how soon a different gateway can resume work after losing contact with several workers, and whether switching agents or Claude profiles preserves ticket workspace progress.

**Evidence.** At the cited V1 revision, implementation/integration/COORDINATION.md separates liveness from ownership. No universal timeout found. Work Claims BO-03 #9070 requires authorized handback or expiry and a fresh grant for a successor. #9071 protects publication. Neither silence nor a new claim proves a previous launch stopped. Check Gateway BO-38 #9205 and Runner BO-01 #9061/#9063 for the original outcome before repeating work. Independent tickets can continue.

**Account boundary.** The shared work key survives a login change. Recheck account, permissions and payer. The parked BO-79 annex under BO-24 (Models card and guide, implementation/additions/login-profiles/RESEARCH.md and CONTRACT.md, launch/CLOUD.md) proposes a separate verified chat with approved context if native continuation fails. Keep the source open pending explicit closure. This does not synchronize files or guarantee cross-account session continuity.

**Proposed acceptance.** Switch profiles locally with one authorized writer and verify the checkout and edits survive. On another machine recover a shared checkpoint, report missing local progress and preserve the old checkout when it returns (BO-26 #9158). Do not claim recovery of inaccessible unpushed files. Open — how much progress can be lost before handoff is unacceptable? No implementation choice or sign-off.

<a name="review-10"></a>

## 2026-12-21 · Disconnected gateway still publishing

**Question only.** Gateway A delegates three tickets to B. A loses contact with B while GitHub continues to show progress. Does A have to remember to avoid sending the same work to C? The reviewer explicitly asked for the current design, without advocating any change.

**Answer.** V1 specifies programmatic checks for coordinated launches. Each ticket is reconciled separately using shared ownership, attempt confirmation and matching work such as a PR. B's silence cannot authorize C. Recent pushes can help establish existing work but are neither automatic lease renewals nor proof of present worker health. BO-03 #9070 requires the current holder to renew. Correcting the earlier timeout shorthand, a successor may obtain a claim without permission to repeat an unresolved launch. BO-09 V1-09-D #9095 explicitly blocks replacement even after lease expiry if start is unknown. A confirmed start stays Active in that test. BO-09 #9093 reconciles existing effects and BO-01 #9061/#9063 covers reservation and lookup.

**Evidence limits.** At V1 e5686e9, implementation/integration/COORDINATION.md and HANDOFFS.md describe shared reads. REPLAY.md reports synthetic offline trials with confirmed starts and unknown liveness, plus a withheld retry with a missing receipt. No live three-gateway GitHub test established. No rule found that arbitrary pushes extend ownership. Runner and Tickets scope unchanged. No preference or sign-off inferred.

<a name="review-11"></a>

## 2026-12-21 · Recovery point for a replacement worker

**Decision and rationale.** After reviewing the disconnected gateway case, the reviewer judged cross-machine transfer of unfinished local work too complex for its benefit. Agents should push progress frequently to their working branches. Some rework since the last successful push is acceptable after a prolonged outage. This resolves the earlier question about unpublished edits and supersedes the suggestion to investigate a separate workspace checkpoint mechanism.

**Acceptance example.** B pushes a ticket branch, makes another local edit and disappears. Once takeover is authorized, C checks the ticket and PR, verifies the latest published revision and continues there. C may redo the missing edit without waiting for B’s disk. B’s return must not overwrite newer work. No permission to delete local files or bypass ownership checks.

**Open for researcher.** Check existing coverage before changing anything. No fixed push cadence, loss budget or timeout selected. Elapsed time alone does not resolve an unknown start under BO-09 #9095. Assess how prolonged uncertainty is resolved safely. See implementation/components/BO-01.md #9061/#9063, BO-03.md #9070/#9071, BO-09.md #9093/#9095 and BO-26.md #9158, corresponding Runner, Tickets and Workspaces cards and guides. No component sign-off.

<a name="review-12"></a>

## 2026-12-21 · Does V1 already encourage frequent pushes?

**Question.** Given the decision to accept some lost edits, the reviewer asked whether skills, instructions or code already promote frequent commits and remote pushes. They suggested enforcement might be excessive.

**Finding.** Searched V1 e5686e9 including AGENTS.md, V1.md, implementation/integration/SKILLS.md and HANDOFFS.md, plus open issues for frequent pushes and commit or push cadence. No explicit recurring instruction, timer or enforcement found. HANDOFFS.md treats a new push as a reason to reassess. BO-26 #9158 protects uncertain local work from cleanup. Neither makes local commits recoverable elsewhere.

**Recommendation awaiting feedback.** Consider one instruction in the existing worker briefing delivered under BO-01 #9062. When authorized, commit and push coherent progress to the working branch at useful milestones and before a planned pause or handoff. Confirm the remote revision or report what remains local. Avoid a timer or separate service unless experience shows a need. No interval, enforcement or new skill approved. Runner and Workspaces guides remain unchanged.

<a name="review-13"></a>

## 2026-12-21 · Repeated verb in the proposed skill

**Feedback.** Reading BO-01 just below the planned providers, the reviewer found the repeated “run” awkward. Minor naming concern only.

**Explanation.** In implementation/integration/SKILLS.md the family /aiur-agent-run covers run, sandbox, workspace and prewarm (implementation/components/BO-01.md, BO-13.md, BO-26.md and BO-27.md). The group-runner entry in main website/public/directory.json lists the skill and trial action separately. The V1 guide does not document an implicit run action. Consider /aiur-agent run for clarity while retaining explicit action selection. This is a suggestion only. Check the Runner card and /docs/components/group-runner if revised. No ticket change or sign-off.

<a name="review-14"></a>

## 2026-12-21 · Check access before running anything

**Question.** BO-01’s tool and time limits made discovery look coupled to execution. Can an existing agent determine whether it may call Claude Code without starting a second worker?

**Answer.** Yes by design. BO-20 #9134–#9135 (/aiur-tools route, proposed references/session-probes.md) uses native session listings and current grants to assess a particular operation. The provider adapter translates provider-specific capabilities and calls. BO-01 #9061–#9062 binds the actual attempt and enforces its limits. Discovery grants no authority. A listed provider alone cannot establish usable access.

**Acceptance example.** Ask whether the current session can launch Claude Code in a given workspace. Inspect without sending a prompt or starting an agent. Report missing evidence if access cannot be established. No live test. See Runner card, /docs/components/capability-routing and /docs/components/group-runner. Existing design appears aligned. No change or sign-off.

<a name="review-15"></a>

## 2026-12-21 · Run deadline

**Question.** What does the time limit cover? It bounds one attempt, including disconnected time. A reconnect after eight minutes of a ten-minute run leaves two minutes. A cancellation request alone cannot prove the worker stopped.

**Follow-up.** Who sets it? BO-01 and implementation/guides/01-13.json show runner.timeout_seconds as a project setting. The caller passes deadlineMs to run and Runner binds it at launch (#9061). The example of 600 seconds is illustrative. No particular administrator role or unrestricted override is established here. See #9063 for recovery and the Runner guide. No policy decision.

<a name="review-16"></a>

## 2026-12-21 · Can the worker pace itself?

**Question.** Does the agent see its own deadline so it can plan its effort?

**Answer.** DECISIONS.md and BO-01 #9061 put the deadline in the run contract. BO-01 #9062 covers instructions delivered before the first turn. No explicit guarantee found that the model receives a deadline or remaining time. Minimum reasoning effort is a separate setting. No provider test performed.

**Suggestion only.** Include time available in the initial briefing and refresh it on resume. Example for the Runner guide — a worker returning eight minutes into a ten-minute attempt sees two minutes remaining and can prioritize saving progress. No requirement approved.

<a name="review-17"></a>

## 2026-12-21 · When the work exceeds the estimate

**Trigger and feedback.** The reviewer endorsed giving workers time context. A lead might choose a model, effort and short deadline before discovering hidden complexity. Pressure to meet the estimate could encourage incomplete work. In the reviewer’s V0 experience repeated timeouts and lost progress stretched ticket completion and stalled the fleet. They value automatic recovery as a fallback and want to avoid complex timeout management.

**Evidence.** BO-01 #9061 binds a deadline at launch. Reconnection under #9063 preserves it. No explicit way to extend a healthy run was found. BO-01 #9062 could carry time context. Under integration/COORDINATION.md a stale observation alone cannot authorize another launch. Expiry of a run budget does not establish loss of contact or ticket failure.

**Research question.** Can the existing Runner design handle a healthy overrun without reducing quality or repeating work? Compare a worker that discovers a larger change while making verified progress with a worker that goes silent. Keep original acceptance criteria. Surface the mismatch and retain published progress. For silence, reconcile the original attempt before any retry (BO-09 #9093/#9095). Check elapsed time to verified delivery and repeated effort. Consider a warning before a hard stop if needed. No extension, new timer, or automatic retry policy chosen. See BO-01, BO-78 and the Runner guide at /docs/components/group-runner. No sign-off.

<a name="review-18"></a>

## 2026-12-21 · Why TypeScript for a code-led Runner?

**Question.** The reviewer expected CLI integration might require Bash and wondered whether Rust would be faster. This was a request for rationale, without a language preference for this component.

**Answer.** The 5/5 rating applies to enforcing attempt identity, limits, ordered events, cancellation and recovery. Agent judgment still shapes the task. Node can launch a CLI directly with arguments and read its streams, or use the selected SDK or HTTP adapter. Bash is unnecessary for that path. TypeScript fits the standalone Node consumer and typed provider events. Much elapsed time may be spent waiting on the worker. No comparative end-to-end Runner performance result established here.

**Evidence and decision test.** BO-01 #9061–#9064, implementation/sources/01-13.json, studies/shell/selection.md and docs/research/2026-12-17-reuse-options/guide/01-13.md#bo-01 clarify the shorter design label. The proposal allows a prebuilt Rust supervisor if a provider path cannot reliably manage processes. Disconnect during cancellation and verify whether a child remains alive. A gap warrants comparing options. No new build requirement or sign-off.

<a name="review-19"></a>

## 2026-12-21 · Cost of a second implementation language

**Concern.** BO-01’s fallback wording suggested the team might build Runner twice if the TypeScript approach encounters problems.

**Clarification.** BO-01 Design, implementation/requirements.md and the reuse comparison describe an optional precompiled helper for process supervision. Runner would retain one public contract and attempt history. Prebuilding avoids asking Node users to compile Rust. The team would still own cross-platform builds, testing and the interface between processes. No specific helper has been selected.

**Recommendation.** Before committing to both languages, test disconnection and cancellation early against #9063 and #9064. Compare direct CLI supervision from Node if an SDK hides child exit. Only consider another binary for a reproduced gap that warrants the maintenance cost. No redesign or decision requested.

<a name="review-20"></a>

## 2026-12-21 · What would justify a second backend language?

**Clarification.** The concern is architectural fit. The reviewer sees a natural split between UI and backend work. Two languages within one backend deserve an equally clear explanation. This refines the prior maintenance concern and leaves language selection to the researcher.

**Answer and evidence.** No demonstrated requirement for two backend languages appears in BO-01. A provider CLI can exit while a child process keeps writing. Runner #9063 needs reliable cancellation evidence, while BO-13 Agent Sandbox owns whole-process-tree enforcement and cleanup (see [Sandbox](README.md#sandbox)). That failure could justify a separate supervising process. It does not establish that Node cannot perform the job.

**Recommendation.** Start with one backend language. Before adding Rust, identify the failed guarantee, reproduce it, compare native and Node options with the proposed helper and establish whether the fix belongs to Sandbox or Runner. No second backend approved or prohibited. No change to specs or sign-off.

<a name="review-21"></a>

## 2026-12-21 · Where formal verification went

**Concern.** The reviewer recalled research into making every component amenable to formal verification and allowing the factory to produce verifiable software in other repositories. The BO-01 design summary made this hard to find. They asked whether that direction survived the language choices.

**Evidence.** [BO-01 line 201](https://github.com/aiur-team/aiur/blob/e5686e9b2338ff719ac57e93a58d077e51192de7/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-01.md#L201) under V1-01-C (#9063) offers an optional TLA+ check with TLC. The [offline Runner study](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-17-reuse-options/probes/RUNNER.md) found that retrying an empty lookup can double-launch a delayed request. Lookup alone preserved at most one start across 15 reachable states. This bounded model excludes cancellation, time and failover. No proof of TypeScript or live providers follows.

**Coverage and gap.** V1.md points to implementation/integration/METHODS.md (20 conditional candidates, 58 direct checks only) and VERIFICATION.md. The proposed /aiur-component-test formal skill covers Aiur and other projects. See docs/research/2026-12-17-reuse-options/VERIFIERS.md and probes/FORMAL.md, TYPESCRIPT.md and RUNNER.md. The evidence supports reusable verification work. It does not establish a universal implementation-level verifiability requirement. Check Runner and Tests cards and guides for discoverability.

**Open.** Distinguish designing a checkable rule for each component from requiring a proof on every build. Researcher to check alignment with earlier intent. No universal mandate or language change inferred.

<a name="review-22"></a>

## 2026-12-21 · Interim research checkpoint

**Follow-up.** Asked whether every component should be designed for formal verification even when running the checks stays optional. The reviewer endorsed that direction and requested an interim handoff so research can proceed during the Runner discussion.

**Result.** The earlier open intent question is resolved. How to meet that goal remains open to the researcher. The 78 method selections do not by themselves measure design readiness. Compare the promised rule, its model and the implementation evidence using Runner recovery as a concrete case. Preserve earlier work where it fits. No toolchain mandated, no implementation authorized and no Runner sign-off.

<a name="review-23"></a>

## 2026-12-21 · V1-01-A reservation and direct use

**Question.** Does an attempt require a GitHub ticket and where does a second gateway look? At V1 c2f6c95, BO-01 #9061 reserves an intent before provider choice or workspace setup. For coordinated work the reservation is linked to the work, ownership generation and child. implementation/integration/COORDINATION.md proposes extending the GitHub-backed ownership record with a small shared journal readable after host loss. The issue body and comments are not designated as that store. Backend selection and real cross-host validation remain open.

**Follow-up.** Direct use means an app or agent can ask Runner to reproduce a failure without ticket admission. The local reservation still supports retries. Reserving the same key and intent twice yields one attempt and zero launches until run is called. Reconnecting can read that attempt without sending another prompt. It confers no authority to publish for a shared ticket. No sign-off or architecture change requested.

<a name="review-24"></a>

## 2026-12-21 · Keeping ad hoc work visible

**Experience.** The reviewer has seen unticketed work duplicated, forgotten or left unfinished after priorities change. They want continuity without a ticket or state update for every edit.

**Existing design.** V1 c2f6c95 implementation/integration/HANDOFFS.md links Intake (BO-08 #9088) to Fleet observations (BO-39 #9207–#9208) and shared claims. The coordinated caller checks related outcomes before filing and at pickup. Runner (BO-01 #9062) presents that context before editing. Tickets (BO-07, BO-03 #9069 and BO-09 #9093) provides shared tracking, ownership and recovery. Fleet can show participating workers before a PR exists. Standalone Runner accepts a supplied brief and has no required tracker lookup. Missing coverage cannot prove nobody else is working.

**Recommendation only.** When an investigation becomes a promised fix or needs another session, reuse an existing ticket or propose one through Intake. Example — a worker finds a bug, gets interrupted and another agent can find the diagnosis and next step without repeating the investigation. Check Runner, Intake, Fleet and Tickets guides for this transition. No universal ticket requirement or sign-off.

<a name="review-25"></a>

## 2026-12-21 · A quick fix grows through feedback

**Question.** How should an agent recognize when to use Intake? Does Runner create a work identity that later becomes a GitHub ticket, and can another gateway safely find that relationship?

**Current design.** At V1 c2f6c95, BO-01 #9061 reserves a specific intent. A changed intent conflicts on the same key. Direct records are local under integration/COORDINATION.md. BO-08 #9088–#9091 supports comparing outcomes and proposing updates or new issues. No automatic conversion of a direct attempt to shared ownership was established.

**Recommendation, pending feedback.** Use skill guidance to prompt Intake when feedback creates a separate deliverable or unfinished work needs to survive the session. Require the shared link and valid claim before coordinated dispatch. With authorization, extend the matching GitHub issue or create one. Use its stable repository and issue identity for shared work. Preserve the original attempt reference, a safe summary, pushed revision if available and next step. One ticket can have multiple attempts. Keep the ownership record separate from human-facing progress (BO-07 #9085, BO-03 #9069, BO-09 #9093). No second global ID service suggested.

**Recovery test.** Lose the reply after linking. A second gateway should rediscover the link and current owner before any repeat. If confirmation is unavailable, show the handoff as pending. A local-only attempt will not be visible before the shared write. No policy approved. Affected guides are Runner, Intake and Tickets.

<a name="review-26"></a>

## 2026-12-21 · Who remembers to invoke Intake?

**Follow-up.** The reviewer asked whether creating a ticket when work expands still depends on agent memory. Yes for recognizing scope growth in a standalone conversation. BO-08 #9088 describes skill judgment. The proposed validateProposal in #9089 checks freshness once an edit is proposed. It does not monitor direct conversations.

**Alternative.** Keep judgment about scope in guidance. At an explicit handoff, the caller could prompt for an existing ticket or offer Intake when the link is missing. Check before delegating, without filing on every follow-up. This would catch a missed transition at handoff only. No new requirement or sign-off.

<a name="review-27"></a>

## 2026-12-21 · Cost of enforcement

**Feedback.** In response to the suggested ticket prompt, the reviewer cautioned that every extra check can slow agents and add complexity.

**Implication.** Treat the prompt as an unapproved alternative. Start by assessing existing guidance. Weigh missed handoffs and duplicated work against interruptions and time to delivery before adding any check to BO-01 or BO-08. Existing ownership protections remain separate. No mandatory ticket gate requested.

<a name="review-28"></a>

## 2026-12-21 · Role-based pickup and changing scope

**Question and experience.** An agent can cross into another specialty without finding its guidance. The reviewer expects five planned tickets to receive the relevant skills automatically at pickup and asks how this interacts with growing ad hoc work.

**Proposed design.** [AGENT-ROLES.md](https://github.com/aiur-team/aiur/blob/c2f6c95267adfc35f343a9dba9c778ec408c95ac/docs/research/2026-12-15-aiur-v1-component-review/AGENT-ROLES.md) describes known project mappings and role IDs on epics, tracks or steps. BO-40 #9211 preserves explicit, inherited and suggested roles. BO-41 supplies content. BO-01 #9062 checks tools and confirms required instructions reached the receiving session before the first turn. Optional guides remain available on demand. A role grants no permissions. No mandatory GitHub label or verified live integration implied.

**Overlap.** BO-08 #9088 compares outcomes and owners. Role resolution answers which guidance applies even if the same ticket continues. Suggested case — when a UI task expands to audio, resolve the new step’s required guide before editing audio. Use Intake if a separate deliverable or overlap emerges. No automatic detector for arbitrary conversation changes established. Consider existing step changes first to avoid extra gates. Relevant cards and guides are Priorities, Runner, Skills and Intake.

**Revision update.** At c2f6c95 implementation/launch/ROLES.md now explicitly directs authorized milestone pushes and flags unpublished work. The BO-01 cloud fixture calls for remaining time at entry and resume. These qualify the earlier findings at e5686e9. No sign-off.

<a name="review-29"></a>

## 2026-12-21 · Unrelated feedback during screenshot review

**Experience and desired outcome.** A screenshot for one UI change can expose an unrelated issue elsewhere. The user wants to respond naturally in conversation or in the Request response without sorting feedback by ticket. Keep the original agent focused on its assigned outcome. Earlier role discussion applies when the same job needs another skill. A separate outcome may belong to a different worker entirely.

**Design coverage.** At V1 c2f6c95 Request BO-15 #9117 records an authorized decision for the exact revision. Intake BO-08 #9088–#9091 compares intended outcomes, proposing an extension or new work. BO-07 applies authorized tracker edits. BO-50 #9253–#9254 distinguishes a queued message from confirmed consumption. Runner BO-01 #9062 provides scoped context. See Request, Chat, Intake, Tickets, Listeners and Runner guides. These pieces do not demonstrate end-to-end routing of mixed feedback.

**Proposed example.** While reviewing a menu fix, the user also spots a broken save indicator. Keep the menu decision scoped to its Request. Find the active save ticket, attach relevant context within permissions and notify its current worker once via the available channel. If offline, preserve the update for pickup without implying it was read. Repeating that observation in chat should produce no duplicate. If no match exists and coverage is sufficient, propose or file one ticket under existing authority. No new approval flow or automatic filing policy inferred.

<a name="review-30"></a>

## 2026-12-21 · Detecting missed intent in successful runs

**Problem.** The lead agent spends its attention on assignment, capacity and blocked workers. A fleet can look healthy while agents miss review feedback, apply the wrong guidance or deliver something that diverges from the project vision. The reviewer wants a continuing way to improve both the product being built and the factory process. They floated a background reviewer, potentially delegated by Executor, without selecting an architecture.

**V1 coverage.** At c2f6c95 [OPTIMIZE.md](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/OPTIMIZE.md) describes Analytics BO-33 #9187, Triggers BO-18 and an independent read-only Workflow checkpoint BO-19 #9132. It ranks recurring delays and intervention costs. The plan includes proposing a change through Request and checking the next window. BO-51 #9255 restricts session access. This does not establish regular semantic review against approved product intent.

**Recommendation to evaluate.** Reuse the checkpoint to give a separate, time-limited reviewer a small sample of completed runs, including apparently successful ones. Compare versioned project goals, ticket criteria and Aiur rules with delivered artifacts, receipts and only authorized relevant conversation excerpts. Distinguish missing evidence from a confirmed miss. Report the expected behavior, observed outcome and evidence. Route a missed product need through Intake and recurring process gaps through the existing improvement workflow. Recheck whether the issue recurs after an approved change. Avoid loading an always-on Executor or sending raw discussions into public records.

**Acceptance example.** A menu fix ships quickly but an unrelated save issue raised during review disappears. Detect the omitted follow-up, check for an existing owner, and evaluate whether later mixed reviews preserve both outcomes without duplicate work. Compare missed cases, false alarms, cost and interruptions. See Workflows, Analytics, History, Optimize, Intake and Executor guides. No background activity, new component or transcript access approved.

<a name="review-31"></a>

## 2026-12-21 · When to spend tokens investigating

**Refinement.** The reviewer suggested sampling to contain cost and looking for signals of possible deviations before commissioning deeper research. No sampling rate or spend limit selected.

**Suggested test.** At the existing BO-19 #9132 checkpoint, use inexpensive records first. For example, a handoff marked sent with no matching receipt can warrant a closer look. Sample a small share of otherwise successful runs as well, because an entirely dropped request may produce no event. Only investigate a plausible mismatch using the relevant approved evidence. Check alternative explanations such as delayed delivery, changed scope or limited visibility before escalating. Track confirmed misses per review, false alarms and token cost. See BO-33 #9187, BO-50 #9253 and BO-51 #9255. No automatic escalation approved.

<a name="review-32"></a>

## 2026-12-21 · Cross-component handoff

**Feedback.** The reviewer supported the three-part improvement proposal and requested that findings be organized around the relevant product areas even when a discussion starts elsewhere. The handoff now groups findings by responsibility and links back to this chronology. Continue this structure through future reviews. No component sign-off.

<a name="review-33"></a>

## 2026-12-21 · Reading the reservation checks

**Question.** What do K, intent A, zero launches and the subscription example mean in BO-01 V1-01-A (#9061)?

**Answer.** K identifies one request across retries. A describes the agreed job, including a required subscription route when specified. Two callers reserving the same request get one attempt ID. Reservation starts no worker. Reusing K to switch to a separately billed API conflicts. At launch, Runner fixes the prepared inputs such as revision and limits. A retry cannot substitute a different payload. The check protects both duplicate prevention and billing intent. It is a proposed fixture, not a live provider result. No change requested.

<a name="review-34"></a>

## 2026-12-21 · Spend grants before launch

**Question.** In the two-caller race in BO-01 #9061, what permission is Runner checking?

**Answer.** Spend Limits BO-25 #9152–#9155 checks applicable ceilings and reserves units for a specific attempt, account and provider. Runner binds the reservation reference before launch. Two gateways cannot reserve the same final credit. When stop and measured usage are confirmed, settle once and release the unused amount. A reservation is not a charge.

**Example.** Under launch/CLOUD.md#subscription-only, a plan may permit extra paid credits. When only included usage is allowed and overage protection is unclear, hold unattended dispatch and explain why. No silent switch to another payer. Proposed behavior only. No budget decision or sign-off.

<a name="review-35"></a>

## 2026-12-21 · Does the worker know its budget?

**Follow-up.** The reviewer asked whether a worker can use the grant to plan its effort. In V1 c2f6c95 implementation/launch/ROLES.md instructs the lead to give each helper a spend limit and the code role to check remaining allowance. DELEGATION.md includes review in the cost bound. BO-01 #9061 binds the grant. BO-01 #9062 checks mandatory instructions without explicitly specifying a separate spend receipt or live balance. Unlike the time rule in CLOUD.md, no universal budget refresh guarantee was identified. The spend ceiling and configured minimum reasoning effort are separate. No policy change.

<a name="review-36"></a>

## 2026-12-21 · Context and process overhead

**Feedback.** The reviewer identified unnecessary context and repeated process inside agent conversations as a natural target for self-improvement.

**Evidence and recommendation.** BO-42 #9220/#9222 already considers unnecessary guide loads, tokens read and correct first choices. Extend the earlier sampling proposal under Workflows BO-19 #9132 and integration/OPTIMIZE.md to look for repeated instructions, redundant status checks and irrelevant skill content. Example — compare equivalent tasks with one relevant guide versus repeatedly loading the catalog. Include the cost of analysis and retries. Preserve required instructions and verify equivalent outcomes before suggesting a change. No automated pruning authorized.
