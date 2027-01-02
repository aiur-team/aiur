# Aiur V1 · Owner decisions and engineering handoff

**January 2, 2027 UTC · For the Codex research lead**

[Voice brief][voice] · [Lead update][lead] · [Integration evidence][integration] · [Orchestration review][arch] · [Research plan][plan] · [Queue snapshot][queue] · [V1 source reviewed][v1]

## Start here

**Your first reply should begin with a short checklist of things only I need to do.** Separate immediate blockers from optional follow-ups. If nothing needs me, say so. For each action give the exact next step, why an agent cannot handle it, and any deadline. Keep agent assignments off that list.

**Your first work is to process this handoff through Aiur itself.** Research the requests, reconcile the implementation and tickets, then rebuild Build Order and Build Queue. Show where each request went. I want the factory to catch missed intent even when the individual implementation tickets all look complete.

**Monday, January 4 at 08:00 UTC is a progress snapshot.** Preserve the priorities below. Report what actually worked, what still required a person and what remains unknown. Do not select easier work to improve the demonstration.

**How to read this.** The priority order and decisions below are owner direction. The technical exercises are proposed ways to prove the outcomes. Preserve an existing design where it already meets the need. When an example or architecture needs to change, explain why and preserve the acceptance case.

### Priority order

| Order | What to do | Evidence to bring back |
| --- | --- | --- |
| 1 | Deep research and ticket reconciliation | One traceable disposition per outcome, current dependency graph and executable queue with reasons for each hold. |
| 2 | Make the external contributor path dependable | An internal Codex Cloud worker succeeds under ordinary outside-contributor constraints. Notify me when it is safe to invite the previous contributor back. |
| Parallel with 2 | Delegate live Runner qualification to other eligible agents | Named operator, tested revision, actual recovery result, cost report and independent repeat or a precise blocker. |
| 3 | Run Aiur’s own work through an autonomous single-machine factory | A ticket reaches review, repair and verified landing without a lead relaying messages. |
| 4 | Exercise Aiur and Open Game Maker (OGM) together, then add gateways | Shared services, project isolation and a visible game result on an identified build. |
| 5 | Complete V1 and verify V0 outcomes | Reconcile open acceptance checks, remove duplicate decision logic and expose remaining manual steps. |
| 6 | Improve performance, visibility and user experience | Measured preparation and merge improvements, scoped alerts, resource controls and reviewed dashboard designs. |

Research, design, independent checks and proofs of stable rules can use spare workers in parallel. Keep active assignments safe during replanning. Keep an owner and backup available for handoffs while the lead researches. A new login must be able to find the same outstanding decision with freshly checked permissions. Reserve reader capacity before adding writers. If a defect blocks an earlier outcome, fix it at that priority.

### Decisions that change previous instructions

- **Runner and Merge have product-design sign-off.** Runner’s live recovery and Merge’s branch-refresh investigation remain open. No engineering check passes merely because its design was accepted.
- **Testing authority changed.** The owner authorizes the designated Codex and Claude team to use existing environments and providers to test and unblock V1. The earlier separate-profile and zero-credit requirements no longer express the owner’s intent for this qualification. Reconcile the actual instructions, checks and delegated authority as described in B2. This public document is a work record, never a credential or a grant for a reader.
- **The returning outside contributor remains paused.** The owner will re-invite them. Do not contact, restart, schedule or count them as available.
- **Documentation and design artifacts may ship through the timed preview process in F3.** Functional dashboard implementation still requires explicit design approval. No general production rollout, change of OGM writer or bypass of repository protections follows.
- Keep Executor optional. Continue the stable-rule proof effort independently. Defer the broad productivity experiment until the end-to-end flow works. Keep the terminal last, Phone and Watch parked, and previously held optional integrations within their original scope.

## A · Research, evidence and queue refresh

### A1 · Reconcile every request before dispatch

Codex owns this pass. Start with the [December 30 brief][first] and [December 31 brief][secondbrief], the [January studies][plan], current code, installed callers, tickets, PRs, active claims and returned evidence. Check the implementation actually receiving each handoff. A doc, a local fixture and a live result answer different questions.

1. Split the handoff into separately verifiable outcomes, preserving later corrections to older decisions. Record the expected result, evidence needed, affected component and next responsible role. Retain private context only where authorized.
2. Match every outcome to current work. Update existing issues where possible. Consolidate obsolete or duplicate scope with links and reasons. Create a ticket for a genuine uncovered requirement. A held decision gets a research or acceptance task with the hold visible. Never silently drop it.
3. Give each ticket a concrete example, contrary case, dependencies, affected files, worker role, complexity, test scope, decision owner and independent reader. Distinguish code needed from a live observation, a design hold or an unanswered handoff. Preserve existing authors’ first chance to repair.
4. Recompute the dependency graph and actual eligibility from a fresh base. Check stale PR links, withdrawn scope, circular waits between parent and child checks, expired or uncertain claims and missing readers. Retire a local check once, with its evidence. Keep the integrated check with the parent. Publish the updated order and show what an additional agent can pick up now.

**Baseline to refresh.** The January 1 study counted 261 original landings, 17 active checks, six deferred device items and one final fleet exercise in the original 285. The 104 open issues in the broader snapshot included those 24 remaining items. The public page offered zero claimable file assignments while local rehearsal found two independent scopes. Some writers already had earlier assignments. Treat these as different populations. The [late update][prs] records [PR 10807](https://github.com/aiur-team/aiur/pull/10807) landing after queue .137. Preserve the [accepted scheduler correction][scheduler-return] and investigate the remaining reads under [#10488][i10488]. Recheck [#10806][i10806], [#10559][i10559] and the current checkout for [#10153][i10153] before assigning follow-ups.

### A2 · Repeat the responsibility and state audits

The [prior audit][audit] covered 48 groups and 240 features. It found two repeated decisions across components and one local repetition. It did not establish that every overlap was found.

- **PR Check and Branch Health.** Give one owner the ordering of rerun evidence. Test an old failure missing its trigger followed by a fully identified success through both callers. Preserve uncertainty for ties and incomplete history.
- **Donate and Scheduler.** The queue readers agreed on 6,144 valid examples. Eliminate the second interpretation through [#10764][i10764], [#10770][i10770] and [#10602][i10602]. Check the command users actually see. An earlier command showed only 17 of 104 titles while the web table had descriptions.
- **Code Health.** Reuse the resolved owner instead of computing the strongest match twice. No conflicting result was observed here.

For each finding, show the owning operation, callers, allowed differences, smallest reproducer and the ticket that proves the visible fix. Apply the same check to facts stored in multiple places under E1.

## B · Unblock contributors and Runner

### B1 · Prove an outside worker can finish and return

**First engineering priority after the refresh.** Use a Codex Cloud implementer with the same public instructions, claims, permissions and review route as an outside worker. Do not rescue the test through privileged context. The owner wants useful work to finish without either person repeatedly checking status or carrying messages.

The [documented gap][draft] is concrete. Donate can accept a draft return while the ordinary readiness trigger skips drafts. A successful return can leave the author waiting for a reader nobody asked. Continue the [lead’s investigation][reader] into acknowledgment of that exact revision across login changes. Keep outside drafts subject to their own review permissions.

**Demonstrate several complete cycles.** Find eligible work, see the full question and constraints, estimate it, receive a confirmed scope, work privately, submit the draft, receive a permitted independent review, repair it, see the disposition and pick up the next eligible task. Drop a notification, restart a session and verify the same claim and handback survive. Include a case where a repair is needed after the initial pickup allowance is exhausted. Another independent task may proceed during review where authorized. Measure project wait separately from contributor availability.

**Report readiness directly to the owner** once repeated cycles resemble the internal experience without manual relay or frequent supervision. Include unresolved limitations, a ready task and its named reader. The owner decides when to invite the contributor back. See [pickup criteria][gate], [#10456][i10456], [#10487][i10487], [#10494][i10494], [#10600][i10600], [#10673][i10673], [#10740][i10740] and [#10797][i10797].

### B2 · Qualify Runner in parallel

Assign the qualification to a named operator and a separate observer. Carry the owner’s updated test direction through the team’s approved private channel. Confirm receipt. The [last independent read][runner-gap] found no live result. It identified the earlier policy check as the first missing fact. The [documented procedure][supervised] and its executable checks still encode older assumptions. Update the relevant ticket, instructions, covered callers and tests together. Preserve ordinary safety and authorization checks unrelated to the changed policy.

- Reuse the existing authorized setups. The owner accepts credit use for V1 testing. Report the expected funding route and whether credits should be consumed, then actual use, unexpected charges or unknown accounting. Keep account details and secrets out of public evidence. A technical incompatibility should have a named resolver and a direct next check.
- Repeat the offline control at the exact tested revision. Run the bounded failing-test assignment on a real provider. Lose the acceptance reply. From a fresh observer identify the **same** worker, recover its report and confirm exit without a second launch. Count submissions, observed starts, attempts, outputs and stops separately.
- Distinguish a lost reply from a crash before the first durable observation. An unknown outcome stays unresolved. Test cancellation, genuine late completion and an independent repeat. Record provider or client limitations precisely.
- Standalone [#9064][i9064] does not wait on coordinated profile delivery [#10406][i10406] or ticket admission [#10433][i10433]. Keep those separate. Use the result to refresh the downstream schedule. A successful direct turn alone cannot qualify unattended dispatch.

## C · Use Aiur to build Aiur

### C1 · Remove the lead as the review bottleneck

Use a single implementation context per ticket. Pair Claude writers with Codex reviewers and Codex writers with Claude reviewers. The main researcher can handle exceptions while background readers handle routine reviews. Use Aiur’s own path on unrelated PRs as well as integration tests.

1. Prepare a private workspace with the correct base, role, skills, acceptance case, contextual instructions, tools, allowance and subscriptions. Confirm the destination received them. Keep the ticket, claim, attempt and session identities distinct.
2. A ready PR emits an event. Park the writer. Launch one authorized independent reviewer on the exact revision with appropriate review guidance. Keep publication rights with the designated publisher. A receipt that a message was sent does not establish an agent started.
3. As findings arrive, wake the original writer once and let it start repairs. Combine related findings, retain unresolved ones through later pushes and distinguish blocking changes from advice. The reviewer should leave an explicit disposition before sleeping or ending.
4. Prefer one exchange when sufficient. If approval is conditional, record the permitted correction and how it will be verified. Re-review material changes, disputed findings or any revision requiring fresh approval. When the configured policy, checks and current grants allow, complete the merge without a lead relay.
5. If the writer fails to wake, reconcile the attempt and published work, then transfer safely to an eligible worker. Maintain independent review if a reviewer becomes the repair author. Verify the landed revision and the promised user outcome.

Measure **event to receipt, receipt to wake, wake to first action, comment to repair and correction to merge eligibility** separately. Investigate even short avoidable delays. No numeric latency guarantee has been established. Replay a missed event twice, lose a post acknowledgment, change logins and kill a worker after a push. One start, one post, no stale approval, and the next owner still knows what is owed. Exercise [#10380][i10380], [#10775][i10775], [#10413][i10413], [#10461][i10461], [#10437][i10437], [#10751][i10751], [#10412][i10412], [#9254][i9254], [#9133][i9133] and [#9346][i9346]. Use the [earlier journey][journey] and [actual integration report][integration] as controls.

### C2 · Treat estimates as a recovery signal for everyone

Apply the contributor idea to internal work too. Ask for an expected turnaround at pickup. Use a configurable grace period, let agents report new complexity and extend their estimate, and distinguish progress from an unchanged poll. Exclude time waiting on the project’s reviewer, permissions or a user decision from an author’s inactivity assessment.

At a missed checkpoint, inspect the attempt, gateway, branch, PR, claim, outstanding wait and meaningful progress. Nudge the responsible agent, try permitted recovery, then escalate to the responsible role. Keep progressing work alive. An expired estimate or silent gateway cannot prove a worker stopped. Once safe to release a genuinely abandoned claim, return the ticket to the shared queue for an eligible internal or external worker. Monitor the monitor itself. See [#10235][i10235], [#10238][i10238], [#10239][i10239], [#10414][i10414] and [#10753][i10753].

**Automatic takeover context.** Before a successor’s first turn, include the authorized original intent, current acceptance case, branch and PR, completed work, unresolved findings, decisions, prior communications by reference and reason for reassignment. Let the worker judge whether to continue the PR, branch from useful work or start clean. Preserve attribution for useful contributions and explain replacement. Test a late return by the previous owner.

### C3 · Keep ordinary contributions low friction

A person or agent must be able to open a small PR without installing Aiur or claiming first. Make public tickets sufficient for pickup. Reconcile linked and unclaimed PRs with tickets and active claims. If the match is ambiguous, request clarification without silently transferring ownership. Donate should offer the smallest approved setup for structured claims, estimates and handbacks. A full gateway remains optional.

**Research and propose defaults.** Compare V0 and V1 repository policy, organization membership and review rules. Separate trust from participation. Evaluate factory owners, explicitly trusted outside contributors, registered donors and ordinary submitters. Support automated review where appropriate across tiers. Give owner workflows the full configured repair and merge path. Do not infer permission to merge for an outsider, run untrusted code with elevated access or expose private history from registration, prior contributions or a display name. Bring back a configurable permissions matrix. No final tier implementation was approved.

## D · Run two projects and prove the result

### D1 · One full factory on the primary machine

Start with the common single-machine case. Prefer a single instance of each shared service per gateway, including Dashboard, with project-specific permissions, settings, queues, workspaces and pause controls. Verify the actual deployment before assuming two installations cooperate. Check ports, stores, listeners, duplicate dispatch, shared capacity and isolation. Pause or reload one project while the other continues.

Try Aiur and OGM together first. Prioritize collisions discovered there. If necessary, keep Aiur on the primary machine and temporarily pause OGM’s Aiur use or move it to the second machine. Avoid building permanent duplicate architectures to accommodate a temporary limitation. Then exercise additional local and cloud workers, including losing a gateway while its original worker continues pushing.

**Report after both local agents are set up.** For each machine and project list the running processes, shared services, per-ticket components, event subscriptions, wake and restart owner, health evidence and observed gaps. Identify what starts work when no model is running. Show one coordinated exchange after reconnect. The [host restart example][restart] demonstrates a second client using the original stores. It does not establish recovery after losing those stores. Related checks include [#9202][i9202], [#9206][i9206] and [#9210][i9210].

### D2 · Separate scheduling fairness from actual consumption

Research and prepare tickets now. Keep functional expansion behind core delivery. [Scheduler][service] ranks equally urgent work by weighted occupied time. Test 50/50 and 75/25 across the two repositories, including idle capacity, priority overrides and shared account windows. Measure actual worker time, tokens and spend independently. Explain whether limits are advisory or enforced, what happens when a project is idle and whether different logins share a quota. A 3-to-1 scheduling weight cannot promise a 75/25 token split. See [#10634][i10634] and [Budget][budget].

### D3 · OGM as both development partner and consumer

Keep OGM’s existing dispatcher and writer. Have its development agent use reviewed, pinned Aiur operations on real work. Compare old and new behavior on identical inputs before selectively embedding proven reads. Reconcile the [newer Build Order comparison][order-read] with OGM’s actual prerequisites. The lead’s local replay did not run inside OGM.

- Demonstrate an actual Request reaching the editor. The [browser comparison][ogmproof] used invented reviews. Bind each rating to the exact option and version shown when its round opened. Missing or ambiguous evidence is unknown. Reusing an ID cannot carry approval to a newer image. Check [#10295][i10295] and [#10431][i10431].
- For chat, finish [#10613][i10613], replay the second-panel case on the landed revision under [#10643][i10643] and record one verified pin and checksum. Looking up an uncertain send must never submit a newer same-text edit. Keep the surviving-line case with [OGM #5144][ogmfallback] pending replay. Retain actual host paging and scroll checks under [#10296][i10296]. The earlier 10–55 second display delay was accepted only for that specific dashboard observation.
- Choose one reversible, observable game change and an unrelated promise that must survive. Follow assignment through interruption, recovery, independent review, repair, landing and observation on the intended build and audience. Identify manual steps. Keep independent repetition and autonomous operation as separate claims. See [#10291][i10291].

### D4 · Learn from every participating worker

Use the existing Telemetry, Analytics and Meta Improve paths for Aiur as well as OGM. Capture missing events, handoff delays, blocked time, retries, duplicate work, review churn, context overhead and actual outcomes. Sample apparent successes alongside obvious failures. Respect project access and minimize retained content. Use the same evidence for the dashboard and automated QA. A short trace with unexplained gaps should trigger investigation. Continue independent verification of stable, high-consequence rules under [#10405][i10405]. Preserve the earlier distinction between observed proof cost and estimates. Related evidence work includes [#9179][i9179], [#9183][i9183] and [#9187][i9187].

## E · Architecture and communication decisions

### E1 · Audit where state lives

Prefer pure decisions from authoritative inputs. For each fact list its authoritative owner, writers, storage, retention, privacy, rebuild procedure and behavior when that owner is unavailable. Challenge every persistent copy. A disposable view must never grant permission. Compare the [storage study][storage] with the later [coordination contract][coordination], which strengthens the evidence required after machine loss.

| Fact | Direction to verify |
| --- | --- |
| Tickets, PRs, comments, checks and work plan | Keep GitHub-native facts there. Evaluate versioned repository data for dependency edges, queue order and priority. Rebuild the DAG and displays. A label alone cannot confer exclusive ownership. |
| Configuration | Keep shareable policy in versioned files and machine or account details local. |
| Claims, accepted starts, holds, shared allowances | Require one authority for each contested decision. Test conditional GitHub records or native provider receipts before adding infrastructure. Reservations must survive ambiguous replies. |
| Machine-local work | Keep only irreducible operational facts such as local receipts, event cursors and capacity grants. Use embedded storage where transactions warrant it. Avoid syncing independent SQLite databases. |
| Conversation and intake | Khala owns its rooms, membership and history. Keep private Intake records and any transport mappings with an authorized host. Prefer references to duplicating transcripts. Derive visible state. |

No mandatory hosted database or scaling service by default. A shared transactional service needs a specific, demonstrated requirement. Test a worker starting just before complete loss of its host and disk. A second machine must recover the original evidence or keep the outcome uncertain. Do not fail over to an independent authority that can grant the same work twice.

### E2 · Dogfood Intake on the missing chat router

The owner had described automatic routing previously. The [December research][bridge], [Capability Routing skill][route] and [Shared Chat skill][chat] captured parts of the intent. [#9247][i9247], [#9136][i9136] and [#9253][i9253] covered narrower operations. [#9254][i9254] covers interrupted delivery. None of those alone establishes an automatic live cascade. The two preceding owner briefs did not clearly retain that complete requirement.

**Research task.** Trace available authorized requests through Intake, decisions, specs, tickets, landed code and actual callers. Identify the first loss of specificity. Classify each difference as deliberate scope change, missed capture, missing integration, new scope or insufficient evidence. Do not invent a motive. Use the obsolete Runner restrictions as a second case. Demonstrate that an unmet outcome remains visible even when every linked ticket closes. Have Meta Improve flag credible mismatches for a decision only when needed. Link [#10232][i10232], [#10234][i10234], [#10408][i10408], [#10674][i10674] and [#10782][i10782].

### E3 · A single conversation across transports

**Product direction.** Give agents one inbox and one way to read and reply. Show the user the same authorized conversation with unobtrusive route indicators. Ask Shared Chat to coordinate, reusing capability selection, Gateway, Events, Listeners and the actual transports. Validate ownership against the [Khala study][khala] before adding a component.

- Resolve the current worker, project, attempt, audience and whether a reply is needed. Consider urgency, shared history, lifecycle, visibility, allowance and the need for a durable project decision.
- For one-way updates, consider [Events][events] with a scoped custom topic and approved reference. Verify actual agent publication, subscription, replay and receipt. A published event alone does not prove a worker woke.
- For dialogue, prefer adequate native messaging or a local peer, including a permitted bridge. Reuse an appropriate existing Khala conversation where history matters. Use local Khala when both are eligible on one machine, or a hosted route across gateways. Allow GitHub PR or issue comments for appropriate public-safe content. If nothing qualifies, show a pending item, reason and next owner.
- Keep one private conversation identity mapped to transport references. Show route changes inline. Deduplicate by logical message, preserve reply context and verify the actual recipient. A known unavailable route can fall back. An uncertain send requires a receipt lookup before any resend. Separate delivery timeout from an unanswered delivered request. Nudge the sender or suggest another authorized route after a configurable wait. Respect refusal and mute.
- Treat GitHub content as potentially public forever, even in a private repository. A wider audience may receive a separately composed, permitted, nonsensitive summary. Never post internal IDs, routing traces, private conversation details or sensitive participant metadata. Hold uncertain disclosures. Support a configurable public display name and role for shared-account comments. Delivery and authority must work without parsing that label.
- Support agent-created exchanges for commonly owned agents within allowed scope, including explicitly shared cross-project contexts. Show one conversation under each applicable project in a collapsed agent-conversations section. Keep human creation and invitation for user-initiated or cross-owner channels. Do not assume Khala already permits automated creation. Coordinate product changes with that project.
- Derive stale, awaiting-response and reopened status from messages, timestamps, explicit reply expectations and closure. A new reply reopens the conversation only. Consider a quiet-thread reminder. **Default the stale-reply check on**, configurable by the agent, without an initial user toggle. Where supported, detect unseen replies at send time and let the writer reconsider. Preserve separate Requests. Cookout deduplicates reasons for the same message. The owner declined grouping distinct Requests. No Cookout wrapper.

**Listener test.** A connected agent can be unable to wake. Show effective mode, last catch-up, version, pending handoff age and actual acknowledgment. Prefer a host-managed listener that survives idle periods and reconnects. Configure and verify pings only for every agent in the team coordination room. If delivery fails, one designated agent should notify the owner through a working route so the owner can invite debugging help. Quiet channel traffic must not wake everyone. Verify addressed pings, ordinary updates, subscribed actions, login changes, disconnects and multiple channels with a real cross-model pair. Keep agent attention settings separate from transport health and send-time freshness.

### E4 · Prewarming, collisions and Merge

**Prewarming.** A setup skill should inspect the repository, reuse or generate a repository-owned script and validate the first run. Use its locked native tooling, dependency graph, generated inputs, assets and tool versions. Prepare independent work in parallel. Refresh changed inputs and affected dependents. Verify readiness on the requested revision before reuse. Preserve a safe ordinary setup path. Propose the [heavier-repo comparison][bench] measuring time to first passing test, refresh cost, contention and interrupted builds before new background infrastructure. Keep the [existing research hold][warmhold] visible.

**Collision detection.** Check shared intent, file overlap, actual Git conflict and stale evidence separately. The [V1 replay][compare] found three affected merged PRs among 843 in the sampled window. It cannot measure all uncommitted work or establish a prevention effect. Measure OGM losses separately. Preserve the [five-minute post-merge rule][promise] to notify affected owners once or create a scoped task. Verify actual delivery. Study earlier cross-gateway detection without broadcasting each commit or file. Deliver one actionable notice. The receiving agent decides whether to adapt, ask through Requests or contact a peer through the router. Do not force a chat.

**Outstanding choices.** Keep the new warning implementation and any widening of continuation policy pending explicit review. Recommend continuing a moved-base edit only if its agreement permits it and both project and checkout prove it unaffected. Preserve fixed-base rules. Missing required evidence and a competing claim still control the affected scope. See [#10538][i10538], [#10773][i10773] and [#10797][i10797].

**Merge investigation.** On an actual OGM burst, identify the actor behind each refresh, including repository rules, native queue, CI and agents. Compare [normal, finish-first and hold modes][pace] per target. Measure refreshes, avoided rework, CI per landing, time ready but waiting and landed throughput. Preserve unrelated work. Consider new alerts or batching infrastructure only after showing a measurable gap.

## F · Claude Design, documentation and release boundary

**Prepare the research, designs, dependencies and pickup-ready tickets now.** Use idle capacity without displacing earlier work. Keep design review separate from functional implementation. These dashboard additions are outside Monday’s required scope.

### F1 · Ticket, Request and agent detail

Open a Build Order ticket to Chat by default. Add a metadata and timeline tab. Use the docs’ full-factory walkthrough as a starting point for a time-based view with parallel lanes and links back to components. Make it useful to the owner, the worker and Meta Improve.

- Show who picked up the work, which authorized instructions, roles, skills and tools arrived, what was missing and which component supplied each step. Protect private context. Separate “not observed” from “did not happen.”
- Show sleep, wake, review assignment, parallel tasks, interruptions and manual interventions. Connect event publication, subscription, delivery, acknowledgment and the transition it caused. Expose timing and authorized messages. Show published events, subscriptions, incoming activity and collision warnings without duplicating the underlying records.
- Compare expected and observed paths. Show optimizations per ticket and Request, including reuse, deduplication, avoided calls and parallel work. Label measured results, estimates and unknowns. A cache hit alone cannot prove time saved.
- Mock the consolidated agent inbox with native, local, bridge, event, Khala and GitHub examples. Show fallback, pending delivery, listener health, audience changes, open and closed threads and a cross-project conversation. Keep user decisions individually actionable.

### F2 · Multi-repository and multi-gateway views

Show an independent priority list per repository, a combined view, and filters by gateway, project, worker and active assignment. Use public-safe example labels for the primary and secondary hosts. Show capacity, configured versus actual shares, blocked work and reasons for waiting. Include a degraded or disconnected gateway so the view does not imply that a missing reading is zero. Reuse existing project selection where it fits. Check [#9906][i9906], [#10376][i10376], [#10559][i10559], [#9282][i9282] and [#9210][i9210] before filing gaps.

### F3 · Publication is separate from implementation approval

1. Have Claude Design revise both views first. Export the reviewed design artifact into the repository under [the existing canvas task][canvas]. Incorporate the outstanding documentation changes. Show the new UI and UX on the **Aiur Build Order example**, clearly identifying mock data and planned behavior.
2. Add a collision episode to the detailed docs example. Show detection, affected owner, targeted delivery, optional cross-gateway coordination, resolution and unrelated work continuing. Preserve the difference between live and proposed behavior. Check current preview structure and the unresolved [mobile readability finding][type]. The suggested one-rem minimum and wrapping were recommendations, not a separate sign-off.
3. Publish a working preview of the bundled docs and design artifacts. **Ping the owner with the preview link, revision, changes and two-hour review deadline.** If there is no objection after that window and checks pass, the owner permits merging that reviewed documentation and artifact bundle to main and deploying it to production. Honor requested changes. Report the shipped revision and URL.
4. **Keep functional dashboard tickets blocked until explicit owner design approval.** Neither the timer nor deployment counts as that approval. Ask for the implementation decision against the exact artifact version. Do not include functional changes in the timed release.

## G · What to return to the owner

After the owner-only checklist, give a short answer with links to the detailed work. Keep the report usable by the next agent after a restart.

| Deliverable | Minimum useful answer |
| --- | --- |
| Reconciliation | For every distinct outcome in A–F, give its disposition, ticket or PR, evidence at a revision, remaining gap, next owner and next check. Explain deferrals and disagreements. Say where the earlier routing and authorization requests stopped. |
| Live order | Link the refreshed Build Order and Build Queue. Show which assignments can start, which are already held, and what additional agents could do without contention. Separate original obligations retired from new work added. |
| Readiness | Distinguish built, installed with simulated peers, witnessed live and repeated independently. Identify manual relays. Report elapsed project wait, recovery evidence, actual resource use and any unknowns. |
| Notifications | Confirm the two local setups and observed handoff. Notify the owner when outside participation is dependable, when coordination needs debugging, and when the design preview is ready. Give one responsible person or role for each follow-up. |
| Monday snapshot | Describe what the owner can actually use at the checkpoint. A supervised walkthrough is the conservative expectation. Report a stronger result only if the observed evidence supports it. Preserve the work order either way. |

**Next unanswered question for the lead.** When an external draft is accepted and the lead session exits, what durable evidence proves that an eligible reviewer received that exact revision and now owes the next action? Demonstrate it, or identify the smallest missing operation and its ticket.

[voice]: https://github.com/aiur-team/aiur/blob/db14e9250a254d8b99be8c3601fa8b4986446fbf/docs/product-review/VOICE.md
[lead]: https://github.com/aiur-team/aiur/blob/db14e9250a254d8b99be8c3601fa8b4986446fbf/docs/product-review/V1-LEAD.md
[integration]: https://github.com/aiur-team/aiur/blob/db14e9250a254d8b99be8c3601fa8b4986446fbf/docs/product-review/2027-01-01-v1-integration.md
[arch]: https://github.com/aiur-team/aiur/blob/db14e9250a254d8b99be8c3601fa8b4986446fbf/docs/product-review/2027-01-01-orchestration.md
[plan]: https://github.com/aiur-team/aiur/blob/db14e9250a254d8b99be8c3601fa8b4986446fbf/docs/plans/2027-01-01-v1-work/README.md
[queue]: https://github.com/aiur-team/aiur/blob/db14e9250a254d8b99be8c3601fa8b4986446fbf/docs/product-review/queue/README.md
[v1]: https://github.com/aiur-team/aiur/tree/5d6d671774433ccf04d150a96ed6590022250427
[first]: https://github.com/aiur-team/aiur/blob/09733f5cab8d2e34efde02cd4f07311c70263405/docs/product-review/2026-12-30-v1-readiness-handoff.md
[secondbrief]: https://github.com/aiur-team/aiur/blob/09733f5cab8d2e34efde02cd4f07311c70263405/docs/product-review/2026-12-31-v1-research-handoff.md
[prs]: https://github.com/aiur-team/aiur/blob/db14e9250a254d8b99be8c3601fa8b4986446fbf/docs/product-review/2027-01-01-v1-prs.md
[scheduler-return]: https://github.com/aiur-team/aiur/issues/10757#issuecomment-8293996275
[i10488]: https://github.com/aiur-team/aiur/issues/10488
[i10806]: https://github.com/aiur-team/aiur/pull/10806
[i10559]: https://github.com/aiur-team/aiur/issues/10559
[i10153]: https://github.com/aiur-team/aiur/issues/10153
[audit]: https://github.com/aiur-team/aiur/blob/157ee02e7c2504218c725cb69bf5831af1bbe8c2/docs/research/2027-01-01-responsibility-audit/README.md
[i10764]: https://github.com/aiur-team/aiur/issues/10764
[i10770]: https://github.com/aiur-team/aiur/issues/10770
[i10602]: https://github.com/aiur-team/aiur/issues/10602
[draft]: https://github.com/aiur-team/aiur/issues/10456#issuecomment-8293706499
[reader]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8294408999
[gate]: https://github.com/aiur-team/aiur/blob/157ee02e7c2504218c725cb69bf5831af1bbe8c2/docs/research/2027-01-01-worker-experience/ACCEPTANCE.md
[i10456]: https://github.com/aiur-team/aiur/issues/10456
[i10487]: https://github.com/aiur-team/aiur/issues/10487
[i10494]: https://github.com/aiur-team/aiur/issues/10494
[i10600]: https://github.com/aiur-team/aiur/issues/10600
[i10673]: https://github.com/aiur-team/aiur/issues/10673
[i10740]: https://github.com/aiur-team/aiur/issues/10740
[i10797]: https://github.com/aiur-team/aiur/issues/10797
[runner-gap]: https://github.com/aiur-team/aiur/issues/9064#issuecomment-8291718570
[supervised]: https://github.com/aiur-team/aiur/blob/5d6d671774433ccf04d150a96ed6590022250427/components/group-runner/examples/SUPERVISED.md
[i9064]: https://github.com/aiur-team/aiur/issues/9064
[i10406]: https://github.com/aiur-team/aiur/issues/10406
[i10433]: https://github.com/aiur-team/aiur/issues/10433
[i10380]: https://github.com/aiur-team/aiur/issues/10380
[i10775]: https://github.com/aiur-team/aiur/issues/10775
[i10413]: https://github.com/aiur-team/aiur/issues/10413
[i10461]: https://github.com/aiur-team/aiur/issues/10461
[i10437]: https://github.com/aiur-team/aiur/issues/10437
[i10751]: https://github.com/aiur-team/aiur/issues/10751
[i10412]: https://github.com/aiur-team/aiur/issues/10412
[i9254]: https://github.com/aiur-team/aiur/issues/9254
[i9133]: https://github.com/aiur-team/aiur/issues/9133
[i9346]: https://github.com/aiur-team/aiur/issues/9346
[journey]: https://github.com/aiur-team/aiur/blob/5d6d671774433ccf04d150a96ed6590022250427/docs/research/2026-12-30-readiness/JOURNEY.md
[i10235]: https://github.com/aiur-team/aiur/issues/10235
[i10238]: https://github.com/aiur-team/aiur/issues/10238
[i10239]: https://github.com/aiur-team/aiur/issues/10239
[i10414]: https://github.com/aiur-team/aiur/issues/10414
[i10753]: https://github.com/aiur-team/aiur/issues/10753
[restart]: https://github.com/aiur-team/aiur/blob/5d6d671774433ccf04d150a96ed6590022250427/components/project-runtime/examples/RESTART.md
[i9202]: https://github.com/aiur-team/aiur/issues/9202
[i9206]: https://github.com/aiur-team/aiur/issues/9206
[i9210]: https://github.com/aiur-team/aiur/issues/9210
[service]: https://github.com/aiur-team/aiur/blob/5d6d671774433ccf04d150a96ed6590022250427/components/group-scheduler/src/service.ts
[i10634]: https://github.com/aiur-team/aiur/issues/10634
[budget]: https://github.com/aiur-team/aiur/blob/5d6d671774433ccf04d150a96ed6590022250427/components/spend-limits/quote.ts
[order-read]: https://github.com/aiur-team/aiur/issues/10291#issuecomment-8293446808
[ogmproof]: https://github.com/aiur-team/open-game-maker/issues/5172#issuecomment-8287213138
[i10295]: https://github.com/aiur-team/aiur/issues/10295
[i10431]: https://github.com/aiur-team/aiur/issues/10431
[i10613]: https://github.com/aiur-team/aiur/issues/10613
[i10643]: https://github.com/aiur-team/aiur/issues/10643
[ogmfallback]: https://github.com/aiur-team/open-game-maker/issues/5086
[i10296]: https://github.com/aiur-team/aiur/issues/10296
[i10291]: https://github.com/aiur-team/aiur/issues/10291
[i10405]: https://github.com/aiur-team/aiur/issues/10405
[i9179]: https://github.com/aiur-team/aiur/issues/9179
[i9183]: https://github.com/aiur-team/aiur/issues/9183
[i9187]: https://github.com/aiur-team/aiur/issues/9187
[storage]: https://github.com/aiur-team/aiur/blob/5d6d671774433ccf04d150a96ed6590022250427/docs/research/2026-12-15-aiur-v1-component-review/implementation/STORAGE.md
[coordination]: https://github.com/aiur-team/aiur/blob/5d6d671774433ccf04d150a96ed6590022250427/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/COORDINATION.md
[bridge]: https://github.com/aiur-team/aiur/blob/5d6d671774433ccf04d150a96ed6590022250427/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/KHALA.md
[route]: https://github.com/aiur-team/aiur/blob/5d6d671774433ccf04d150a96ed6590022250427/components/capability-routing/SKILL.md
[chat]: https://github.com/aiur-team/aiur/blob/5d6d671774433ccf04d150a96ed6590022250427/components/group-chat/SKILL.md
[i9247]: https://github.com/aiur-team/aiur/issues/9247
[i9136]: https://github.com/aiur-team/aiur/issues/9136
[i9253]: https://github.com/aiur-team/aiur/issues/9253
[i10232]: https://github.com/aiur-team/aiur/issues/10232
[i10234]: https://github.com/aiur-team/aiur/issues/10234
[i10408]: https://github.com/aiur-team/aiur/issues/10408
[i10674]: https://github.com/aiur-team/aiur/issues/10674
[i10782]: https://github.com/aiur-team/aiur/issues/10782
[khala]: https://github.com/aiur-team/aiur/blob/db14e9250a254d8b99be8c3601fa8b4986446fbf/docs/product-review/VOICE-KHALA.md
[events]: https://github.com/aiur-team/aiur/blob/5d6d671774433ccf04d150a96ed6590022250427/components/event-journal/eventPublish.ts
[bench]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-27.md#L191-L213
[warmhold]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8287208989
[compare]: https://github.com/aiur-team/aiur/blob/157ee02e7c2504218c725cb69bf5831af1bbe8c2/docs/research/2027-01-01-collision-awareness/comparison.md
[promise]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/LANDING.md#L76-L80
[i10538]: https://github.com/aiur-team/aiur/issues/10538
[i10773]: https://github.com/aiur-team/aiur/issues/10773
[pace]: https://github.com/aiur-team/aiur/blob/5d6d671774433ccf04d150a96ed6590022250427/components/group-scheduler/src/pace.ts
[i9906]: https://github.com/aiur-team/aiur/issues/9906
[i10376]: https://github.com/aiur-team/aiur/issues/10376
[i9282]: https://github.com/aiur-team/aiur/issues/9282
[canvas]: https://github.com/aiur-team/aiur/issues/10133
[type]: https://github.com/aiur-team/aiur/issues/10452
