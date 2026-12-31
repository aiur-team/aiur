# Aiur V1 · What changed after the voice review?

> **Follow-up.** Use the [second voice review](SECOND.md) for current answers. The questions below preserve the earlier conversation. The display delay is settled, the broader study is deferred and a verification team can now work independently.

> **Prompt for the voice agent**
>
> Be my read-only partner for this product review. Start with a one-minute answer about what I can use, what will probably work by Monday and the fastest way to get there. Give your recommendation on staffing before asking me anything. Then pause. On “next”, take the ten questions in order, one at a time. Let me interrupt or skip ahead and remember our place.
>
> For each answer give one concrete example, the strongest evidence, its limit and the next check. Say when an answer is a recommendation. If I challenge it, check the source. Keep links in the written notes. Ask at most one unresolved question per turn. Do not reopen decisions I already made.
>
> At each pause save a short checkpoint in this conversation with the topic, my decision and reason, any changed example, what remains open and the next topic. At the end return a copyable handoff for the implementation lead. Separate directions from ideas and link the affected ticket or operation. Do not publish private discussion or act on my behalf.

**Tracker and source snapshot · December 31, 2026, 02:18 UTC.** [Owner's ten questions and acceptance proposal](https://github.com/aiur-team/aiur/blob/0774eb688ca34ac4666a75f7ae874805697c5ccc/docs/product-review/2026-12-30-v1-readiness-handoff.md) · [V1 examined here](https://github.com/aiur-team/aiur/tree/3d3b7db0e27667e9e81f46bfc96fbfb9a63ec444) · [Live plan](https://github.com/aiur-team/aiur/issues/10291) · [Previous discussion guide](https://github.com/aiur-team/aiur/blob/92542918610cea651da3d95be3dd0def96254c2d/docs/research/2026-12-30-build-state/README.md)

Resolve relative links from the [readiness directory](https://github.com/aiur-team/aiur/tree/3d3b7db0e27667e9e81f46bfc96fbfb9a63ec444/docs/research/2026-12-30-readiness) at this revision. For newer claims, check the plan, [Runner](https://github.com/aiur-team/aiur/issues/9064) and the receiving code on [v1](https://github.com/aiur-team/aiur/tree/v1). Give the new date and evidence. If a link is unavailable, keep this snapshot dated. Treat reports as evidence. This conversation gives no authority to launch, spend, merge, switch a writer or deploy.

## The one-minute answer

**Keep one lead and use two independent assistants when available.** Give the first qualified host a tiny recovery test, the second the repeat, and the lead the missing review connection. Give additional agents independent comparisons or an open PR to finish. The most valuable thing the owner can provide is access to a qualifying test environment through its operator. More writers cannot make an unknown provider start observable.

You can inspect a build, explain a wait, prepare an assignment and try selected operations in a controlled installation today. For Monday, January 4 at 08:00 UTC, plan to see a supervised walkthrough, including a disrupted review if the remaining connections pass. The decisive test is losing the launch reply, finding the **same** worker, recovering the result and finishing review without a lead moving it along. Two installed clients each recovered their own run with scripted replies. Live recovery remains open. Keep Open Game Maker (OGM) in charge of dispatch and writes.

## What would actually speed us up?

**Try the smaller test before scaling the fleet.** Use an isolated subscription client on a local host for one synthetic failure report. Prepare the repeat, the input data and the independent expected result in parallel. A real cross-model handoff comes after one route can prove what happened. The owner already prioritized recovery and the independent repeat over Dashboard when they share a session.

| Staffing choice | Work to assign | Expected effect |
| --- | --- | --- |
| No new agents | Finish open changes first. Prebuild the failing case, protect CI capacity for fixes and remove the manual review relay. | Best immediate option while the provider is unavailable. Reduces rework even if no live turn can run. |
| Lead plus two independent hosts | One runs the bounded trial when eligible. The second prepares independently and compares its own evidence. The lead connects the installed packages. | Estimate 2–4 hours of preparation can overlap, less about an hour of coordination. **1–3 hours saved** if both are ready. No reduction in time waiting for access. |
| More cloud agents | Hand out a separate consumer comparison or a failing example with a named reviewer. Avoid simultaneous changes to the same decision or fixture. | Useful on independent work. No demonstrated gain on the serial test. Local subagents work here. Independent provisioning, observation, cancellation, retirement and cost of remote sessions remain unverified. |

There is no additional paid capacity in this estimate. A different login may still share a limit. Stop adding writers on a target when ready changes wait longer for review, repeat checks rise or arrivals keep beating landings. Move free workers to the oldest actionable PR. Leave unrelated projects moving. [Cost assumptions and comparison design](MEASUREMENT.md)

### Did delivery slow down?

Fewer PRs landed and the median wait doubled. The 90th percentile fell by about 19 minutes. The two windows below use PRs merged into **v1**. Time starts when the PR opens and excludes writing. The 90th percentile is the nearest rank.

| 24 hours ending at 02:18 UTC | Merged | Median | 90th percentile |
| --- | ---: | ---: | ---: |
| [December 30](https://github.com/aiur-team/aiur/pulls?q=is%3Apr+base%3Av1+merged%3A2026-12-29T02%3A18%3A00Z..2026-12-30T02%3A17%3A59Z) | 54 | 15m 32s | 80m 26s |
| [December 31](https://github.com/aiur-team/aiur/pulls?q=is%3Apr+base%3Av1+merged%3A2026-12-30T02%3A18%3A00Z..2026-12-31T02%3A18%3A00Z) | 48 | 31m 05s | 61m 38s |

[50 PRs opened](https://github.com/aiur-team/aiur/pulls?q=is%3Apr+base%3Av1+created%3A2026-12-30T02%3A18%3A00Z..2026-12-31T02%3A18%3A00Z) in the second window. 47 landed by the cutoff and one earlier PR also landed. Of 18 open, 14 were drafts. The four others were [a test change](https://github.com/aiur-team/aiur/pull/10273), [the earlier guide](https://github.com/aiur-team/aiur/pull/10335), [the graph](https://github.com/aiur-team/aiur/pull/10394) and [interrupted review publication](https://github.com/aiur-team/aiur/pull/10399). Count the time a change is ready for its next action separately from draft age. Two windows cannot identify the cause or the effect of Aiur. The website's [unnecessary backend checks](https://github.com/aiur-team/aiur/issues/10392) affected **main**, outside this comparison.

## What changed in the plan?

The December 30 Runner checkpoint slipped. The [first forecast](https://github.com/aiur-team/aiur/issues/10291#issuecomment-8237838932) split the work into three milestones. The acceptance test now follows one request through interruption, review and a visible result. An agent can omit a step even when every individual package works.

| Milestone | Earliest · expected · conservative | Evidence and next checkpoint |
| --- | --- | --- |
| Identify what works in every public group | Dec 31 · Jan 1 · Jan 2, original estimate | **Inventory delivered Dec 31** in [#10396](https://github.com/aiur-team/aiur/pull/10396). High confidence in the map. Check outstanding callers at Dec 31, 08:00 UTC. No defensible date for every operation on every host. |
| Installed packages recover a disrupted review with two findings | Jan 1 · Jan 2–3 · Jan 5–6 | Medium. Two receiving rules have landed. Test the trigger and uncertain post together on Jan 1. Label the simulated peers. |
| Real ticket through interruption and review, repeated on another host | Jan 3 · Jan 5–7 · Jan 11 or later | Low. Conditional on eligible hosts and a recoverable provider by Jan 1. Without them the date is unknown. Reforecast immediately after one verified live result and again after the independent repeat. |

The original engineering estimates were 5–9 hours for the inventory, 18–34 for the review connection and replay, then 12–26 for live recovery and retests. These include work since completed. Allow another 4–12 elapsed hours for CI, review and revisions across the sequence. Host access and provider changes have no reliable upper bound. The next useful estimate comes from the first combined replay. No date here promises a production rollout.

**Why 261 of 285 can still feel unfinished.** The original 44 groups account for 279 tickets. Thirty groups closed their original set. Six deferred Phone and Watch tickets bring the total to 285. The other 18 open tickets are 17 active checks and [one held fleet test](https://github.com/aiur-team/aiur/issues/9343). Aiur, Donate, Updates and Verify have separate histories. [The 48-group inventory](OPERATIONS.md) labels one example per group. It has 24 code examples, five installed, five hybrid, six guides, four host-specific, two plans, one limited MVP and one observed Analytics example. Those labels describe the selected operation. They cannot establish a percentage of product readiness.

[All 17 original checks and their dependencies](README.md#reconcile-the-queue) were still open at this reading. Runner is the first live gate. Project restart and gateway replacement follow for recovery on a different machine. Device pairing and notifications matter for those promises and can wait for a one-host demo. The other teams can prepare failure cases while the gate is closed. Keep each original acceptance requirement intact.

### What the owner’s feedback changed

There are [13 changes on the V1 branch since the source in the brief](https://github.com/aiur-team/aiur/compare/5806feceee2a59b861beef677b4ce5193a242675...3d3b7db0e27667e9e81f46bfc96fbfb9a63ec444). Some were already underway. The change in direction was to make a real recovery and an independent review the acceptance test, separate authorizations, and compare what callers actually used.

| Before | Change checked since the cited revision | What we still owe |
| --- | --- | --- |
| The worker might have started when its caller disconnected. | [Runner accepted the observed client reply shapes](https://github.com/aiur-team/aiur/pull/10385) and [added normal delivery as a control](https://github.com/aiur-team/aiur/pull/10393). Two independent clients completed the offline comparison. | A real provider, a fresh observer, stop evidence, cancellation and a genuinely late completion. |
| An independent reviewer had no equivalent of the writer's receiving check. | [#10395](https://github.com/aiur-team/aiur/pull/10395) closed [#10378](https://github.com/aiur-team/aiur/issues/10378). [Tickets](../../../components/group-tickets/examples/REVIEW.md) checks the saved notice, repository, current head, writer and independent reader grants against the Workflow handoff. | A host must still make the reservation, deliver the review context and observe the result. |
| A push could look like a reason for a second review even with outstanding feedback. | [#10397](https://github.com/aiur-team/aiur/pull/10397) closed [#10379](https://github.com/aiur-team/aiur/issues/10379). [Workflow](../../../components/group-workflow/examples/ROUNDS.md) checks every disposition and prior stop. It can route an authenticated dispute to a human even when a new notice is withheld. | [#10380](https://github.com/aiur-team/aiur/issues/10380) must join the trigger, writer wait, reviewer and restart path. [#10381](https://github.com/aiur-team/aiur/issues/10381) covers a lost post acknowledgement. Both remained open at the cutoff. |
| A closed issue, stale login or recent event could give the wrong impression. | [External closure](https://github.com/aiur-team/aiur/pull/10375) can leave an outcome open. [Request](https://github.com/aiur-team/aiur/pull/10370) keeps the unmet decision visible after a permission change. [Snapshots](https://github.com/aiur-team/aiur/pull/10368) distinguish a confirmed start from current activity. [Telemetry](https://github.com/aiur-team/aiur/pull/10373) retains late corrections without moving the latest value backward. | Verify the creator's result, current access and behavior across a real reconnect. |
| Similar screens could mask a fallback. | OGM now distinguishes a reader that ran from one that the host skipped. [Open decisions and running work merged with switches off](https://github.com/aiur-team/open-game-maker/pull/4812). | Real authorized reads, visible behavior, access withdrawal and rollback before enabling either. |

## The ten questions, in the original order

### 1. How do we keep a growing request from losing pieces?

“Reopen my last preview” grows to “also offline.” A screenshot shows a wrong project name. Keep three promises and let them share a ticket only where the owner and acceptance check make sense. Preserve the original instruction and the reason for any priority change. Allow the title fix to outlive the preview ticket. In the [OGM audit](https://github.com/aiur-team/open-game-maker/blob/04b4d01c6ea85b89fb76fce980487cc075a41ff6/docs/research/2026-12-29-request-audit/README.md), 40 of 48 unfinished bugs or features already had tickets.

[Installed Intake](https://github.com/aiur-team/aiur/issues/10232) already covered four packages. [A confirmed repeat](https://github.com/aiur-team/aiur/pull/10387) now earns one bounded increase while respecting explicit priority. A deeper problem surfaced in [#10366](https://github.com/aiur-team/aiur/issues/10366). A test labeled “reopen” can pass after the requirement changes to offline. In 32 synthetic cases, trusting the copied label gave eight false passes. Checking time alone gave four false passes and four false refusals. Matching the exact test definition from its owner got all 32 right. Someone still has to choose the right test.

Use deterministic checks first for [missed resumes](https://github.com/aiur-team/aiur/issues/10233), [missing delivery evidence](https://github.com/aiur-team/aiur/issues/10234), [priority loss](https://github.com/aiur-team/aiur/issues/10235), [repeats](https://github.com/aiur-team/aiur/issues/10236) and [abandoned promises](https://github.com/aiur-team/aiur/issues/10238). Have [an independent check](https://github.com/aiur-team/aiur/issues/10239) report its own missed run. Then let Meta Improve compare authorized excerpts with outcomes, including a sample of apparent successes. Track missed intent, false alarms and tokens. Request a decision only when the answer changes the outcome.

### 2. Does the system still work when Executor leaves?

That is the design. A host still needs to run the queue reader, event reconciliation, listener and launcher. A person or resident trigger has to start that software after everything exits. Executor can clarify intent, reprioritize and step out. Keep the durable owner and outstanding question in their own components. The worker can ask the user directly.

[Project Runtime](https://github.com/aiur-team/aiur/pull/10357) kept a rejected change paused across a client exit. To pass [#9346](https://github.com/aiur-team/aiur/issues/9346), close Executor, hold one task, advance another, answer twice and observe a single authorized resume. A silent gateway may still have a worker. Verify the old attempt and its effects before transferring responsibility. A permanent lead manually noticing that nothing happened would fail this test.

### 3. What does the worker receive, and who wakes the reviewer and writer?

**Before the first turn**, check the approved base, matching private warm inputs, worktree, branch and sandbox. Claim the write scope once. The branch notice helps a colleague find it. A claim decides who can act. Recheck the instructions, current ticket, acceptance test, role, model, effort, mandatory guides, tools, other owners and subscriptions at the destination. A missing required tool stops that step. Re-evaluate the role when the task changes. Include Compound Engineering review when configured. A role grants no access.

We used [the preparation path](../../../components/group-scheduler/examples/README.md) on this work. The host drove the calls, checked the packet and transferred control to the worker. Replaying preparation reused the branch and notice. This is useful protection against duplication. The lead still carries some acknowledgements, assigns reviews, sends changes for publication and checks the results. The [warm checkout](../../../components/workspace-prewarming/examples/README.md) and [one Linux sandbox](https://github.com/aiur-team/aiur/issues/9112#issuecomment-8202818589) have narrower evidence than the full sequence.

**The smallest live test** is one known failing test and an independently checked failure report. [Two client versions](https://github.com/aiur-team/aiur/issues/9064#issuecomment-8239976653) exercised normal delivery, a lost reply, cancellation and interruption with a late exit. Completed cases each had one submission, three exchanges, two real local actions, one verified report and two fresh readers. The responder was scripted. Both histories omitted the tool actions. Preserve a separate host observation. A late exit leaves a successful late completion untested.

After real acceptance, drop the launch reply. Recover the same turn under fresh authority. Count submissions, observed starts, attempts, outputs and stops separately. Unknown acceptance keeps the reservation. Never start again just to learn whether the first one ran. Check cancellation and late results separately. Repeat on a different host before claiming that coverage.

**The review test** follows three successive versions of one PR.

1. At the first version, lose the webhook, restart and replay it twice. Events supplies the record, Listeners handles delivery, Triggers reconciles current facts, Tickets checks authority, Workflow owns the round and Runner reserves one attempt. Keep the writer parked. Give the reviewer the exact revision and a read-only role.
2. The reviewer finds two problems. Only a separately authorized publisher can send a comment. On a lost reply, look up the original round, thread and content. In the [controlled publication case at this snapshot](https://github.com/aiur-team/aiur/blob/3c53fb381514779d60dbcc815e0d4fd06d2d7584/scripts/packages/cases/review-post.handoff.test.mjs#L110-L130), changing the round could make an accepted post look like a draft. Hold ambiguous results. Verify one publication and one writer wake even across a round change.
3. The writer fixes one problem and disappears after pushing. Rebuild from the PR and saved wait. The second finding survives green CI. A genuine dispute goes to a person. After both fixes are verified on the third revision and the previous reviewer has stopped, start one fresh review. Ignore a delayed earlier wake.
4. Fail a required check, wake the correct writer and batch the repair. Apply current review and merge policy. Verify the landed revision, the build served to the intended audience and whether that build actually reopens offline. Keep the unrelated title correction alive.

[Follow every handoff and manual relay](JOURNEY.md). A dropped reply that requires the lead to start a second agent fails unattended recovery. A human approval required by policy is expected.

### 4. Can a worker choose a more capable or cheaper route?

Yes within explicit limits. [Models](../../../components/group-providers/choose.ts) resolves model and effort separately from gateway defaults, repository rules, authorized ticket tags and a current authorized override. A family alias can select a unique stable release from a fresh catalog. Bare `latest` is ambiguous. Account priority and funding are separate checks. Support included subscriptions without silently switching payers.

Prefer an inexpensive native helper for a bounded read. Give it a ticket only if it preserves the promised user channel, history, progress, isolation, stop and recovery. Otherwise use a managed worker and a communication route such as Khala where appropriate. If complexity increases, record the reason, old and new route and limits. Escalate inside the approved envelope and ask before exceeding it. A skill can track a soft budget. Promise a hard cap only where a host can enforce it.

### 5. When should Aiur inform me, ask me or wait for me?

- **Progress** · Show a short step, a percentage if known, its source, last observation and remaining limits. Reuse authorized screenshots by ticket and worker in chat and OGM. [Runner](../../../components/group-runner/src/session.ts) can request progress on the next ordinary turn. A silent command may produce none. Show its age first. Make wall-clock polling opt-in and compare added calls with missed interventions.
- **Review** · Show a recommendation, alternatives, optional details and images. Chat, Dashboard and OGM should share one versioned Request. Let me rate several options, add notes, pick none, ask for revisions or reject all. A thumbs-up alone need not select an image. Of [132 synthetic responses](https://github.com/aiur-team/aiur/blob/92542918610cea651da3d95be3dd0def96254c2d/docs/research/2026-12-30-build-state/OGM.md), 88 stayed pending, 22 requested changes and 22 explicitly approved. Next test the [real UI, changed options and replay after a lost receipt](https://github.com/aiur-team/aiur/issues/10295).
- **Authority** · Personalize interruptions by person, project and area. Repeated preferences can suggest a setting. Require explicit standing permission for delegated answers. [#10237](https://github.com/aiur-team/aiur/issues/10237) must show that Executor can see an eligible request and answer only within scope. Keep protected approvals, image selections and spending with their authorized person. Silence grants nothing.
- **Late answers** · Continue a reversible default only when policy permits. Keep the question visible. Hold just the affected step for a consequential choice. Before landing, apply a changed decision to current work. After landing, preserve completion and open or reuse one linked correction. Give the next worker the decision revision, context, shipped revision and new check. Race the answer with merge and replay it twice. Verify receipt by the worker.

### 6. Why do free agents sometimes make shipping slower?

An agent can open another PR while every runner is busy testing work that will soon be stale. In [one OGM cohort](../2026-12-15-aiur-v1-component-review/implementation/integration/OGM-THROUGHPUT.md), 198 of 215 changes that opened current and had a second measurement were behind at merge. Apply the [scheduler's three modes](../../../components/group-scheduler/src/pace.ts) per target. Start normally, favor finishing existing PRs as pressure builds, then hold new starts only as a last resort. Keep unrelated work going.

Set capacity from actual landings, CI runs per landing, queue age, conflicts and inflow. Keep an owner through landing. If a merge touches related work, tell the owner promptly and refresh near the front. Use spare hosts for diagnosis, batching compatible fixes and looking after orphaned PRs. Check whether the target has a [native queue or a guarded alternative](../2026-12-15-aiur-v1-component-review/implementation/integration/QUEUE-PROVIDERS.md). Retain hosted checks and ordinary review policy. Test a burst, broken main and a lost machine. Compare churn, useful CI time, waiting and recovery before tuning limits.

### 7. Has using Aiur to build Aiur or OGM helped?

**Yes for specific checks. Speedup remains unmeasured.** Just after the cutoff, the assignment used to write this brief produced [one branch notice](https://github.com/aiur-team/aiur/issues/10400#issuecomment-8241651205) and reused the operation on replay. An independent reviewer identified the moving-round bug in question 3. The reviewer found it through reasoning. The assignment record made it possible to say which version was inspected. Neither tells us what the same work would have cost without Aiur.

[Eight real OGM development tickets](https://github.com/aiur-team/aiur/issues/10231#issuecomment-8204173317) used read-only checks. Two used a local adapter. The other six used the preview in 13 saved runs, including repeats. On two of those six, all six exact path matches were correct and one word match was wrong. Two parallel changes deferred a shared page to one later edit. Five of the eight had a merged PR at the first report. OGM handled delivery.

For the next matched pair, save the unaided decision first and alternate exposure to a read-only recommendation. Record what actually changed. Match scope, risk, review and CI pressure. Keep failures, abandoned work, delays and reversions.

[Measure](MEASUREMENT.md) median and slowest-tenth time to verified change, merge and playable build separately. Include spare-capacity waiting, manual relays, retries, CI minutes, rework, tokens through review and spend. Unknown spend stays unknown. Count repeated listener, PR polling and test setup work, including the cost to maintain shared replacements. Two readers should compare clarity, reuse, maintainability, process overhead and UX, preserving disagreements. Telemetry records calls, Analytics summarizes observations, Experiments owns the comparison and Optimize proposes changes.

### 8. What belongs in a skill and what must be code?

Use a skill for the interview, judgment about overlap, choice of what needs testing and a first rehearsal. Ask what happens when the agent forgets one instruction. If it could start a duplicate, act after revocation, lose a decision or claim delivery without observation, the receiving operation must enforce the rule. Keep a single owner of each fact. A CLI or Dashboard exposes that operation. Reuse the same decision when the host restarts.

Ship useful guidance early where mistakes are recoverable. Make consequential transitions durable first. Exercise the receiver with the instruction omitted, a duplicate event and changed authority. Keep the current TypeScript, Bash and Rust mix through end-to-end testing. Compare an individual Rust replacement later using the same caller, failure cases, latency, footprint and maintenance effort.

### 9. How much should we prove now, and what is Lean doing?

**Keep one material claim per public group as the index, with a second where the risk is genuinely different.** A particular operation owns each check. Where a skill makes a judgment, describe how a person will assess it. Start deep work on stable rules for ownership, admission, permission, suspension and evidence. Wait for integration feedback before investing in proofs of changing UI and provider details.

| Evidence | What we can say |
| --- | --- |
| [Dated executable models and tests](https://github.com/aiur-team/aiur/blob/92542918610cea651da3d95be3dd0def96254c2d/docs/research/2026-12-30-build-state/EVIDENCE.md) | 81 model routes and three journeys, 623 declared rule entries, 838 passing named checks and 3,957 component tests at the study revision. Fourteen selected comparisons exercised 3,524 inputs in six groups. These counts overlap in scope. |
| [Deeper comparison](../2026-12-25-component-proofs/CURRENT.md) | Lean proves specific Tests and Review decisions over arbitrary lists with assumptions. TLC explored bounded Runner and Work Claims behavior. Four comparisons agreed with TypeScript on 2,423,249 inputs at the study revision. This gives selected examples in seven groups across the two studies, including Tests. |
| What changed when the rule changed | The old test judge disagreed 3,660 times after a disputed earlier attempt became material. An importer omitted clock and authority facts, causing 311,618 differences. The corrected studies agree at their pin. Those are mismatched comparisons. They do not count production incidents. |
| [Verified preview work](https://github.com/aiur-team/aiur/pull/10333) | The dated table separates named checks and selected code cases. For the first diagram, show one accepted start, a lost reply, a held reservation and the forbidden second start. Label the assumptions, source revision, excluded path, live evidence and missing observations. Highlight stale claims first. |

A theorem about an abstract rule cannot observe a provider. Mark unit test, model exploration, theorem, implementation comparison and live result separately. The [cost estimate](MEASUREMENT.md#what-verify-can-claim) is 24–48 engineering hours to map one claim per group plus 12–24 for review. A comparison for each of the other 41 groups could add 82–246 hours if all needed one. Inspect existing work first. Budget 1–3 days for a new deep proof of a small rule, 30–120 minutes for a routine refresh or half a day to two days for a semantic change. Track proof edits per spec change, build time, defects and maintenance before expanding.

### 10. Should OGM use Aiur now? Should the game builder embed it?

**Development now.** Use pinned, read-only recommendations on active work. [A replay of 119 real plan steps](https://github.com/aiur-team/aiur/issues/10231#issuecomment-8216630675) kept order and explained 15 of 16 open prerequisites. Four incomplete lists hid eight outside dependencies. Try a real plan with the old decision recorded first. Keep the existing coordinator and writer. A successful read cannot establish safe handover of dispatch.

**Embedding in stages.** Start with Build Order, ticket detail and tasks. Compare decisions and chat separately. [The earlier comparison](https://github.com/aiur-team/aiur/issues/10231#issuecomment-8236322013) kept 15,808 lines in order in 85 conversations. Aiur led 82. Three fell back. Initial scrollback took 392 reads either way. A later line cost 1–6 extra reads after full scrollback. All 43 running rows matched with **zero calls** because host facts were missing. The 426 distinct decisions came from 433 reconstructed rows.

[The subsequent browser pass](https://github.com/aiur-team/aiur/issues/10291#issuecomment-8240695027) used invented inputs in Chromium and WebKit at three sizes. The switches off and off again preserved the baseline. With supplied host facts, all 43 running rows appeared. The fixture kept content through a short outage and removed it 10–55 seconds after access withdrawal. That delay merits a product decision. No physical device or live provider was exercised. [Decisions and running work](https://github.com/aiur-team/open-game-maker/pull/4812) landed disabled. [Ticket detail](https://github.com/aiur-team/open-game-maker/pull/4800) and [Build Order](https://github.com/aiur-team/open-game-maker/pull/4801) were open at the cutoff. Landing order differs from the recommended order of activation.

**Deployment later.** Demonstrate real calls, audience, revocation, retry, fallback and rollback on the same authorized inputs. Refusal must clear the view. Settle ambiguous effects before switching one writer. Require a separate rollout decision. OGM keeps creator scope, game rules, assets, playability and presentation. Aiur owns the reusable operation. [All 48 proposed destinations](https://github.com/aiur-team/aiur/blob/92542918610cea651da3d95be3dd0def96254c2d/docs/research/2026-12-30-build-state/COMPONENTS.md)

**Import the smallest reviewed operation.** The [pinned study](https://github.com/aiur-team/aiur/blob/92542918610cea651da3d95be3dd0def96254c2d/docs/research/2026-12-30-build-state/OGM.md#fresh-package-measurement) loaded three modules for one Build Order comparison. Its dynamic browser entry emitted 66 initial JS bytes and 8,154 deferred. Loading later cannot install a missing package. Check archive and disk size, actual imports, emitted chunks and first-use latency independently. Keep the [Aiur installer](https://github.com/aiur-team/aiur/issues/9422) for easy assembly when ready. An embedded reader should work without unrelated services or proof tools.

## What else should the owner know?

**V0 parity is still an acceptance requirement.** The [200-scenario audit](../2026-12-27-v0-outcomes/README.md) recorded 28 local replays, 160 partial results, three differences, seven open and two deferred. That is a historical baseline. Two saved planning frames now match. [The direct comparison](https://github.com/aiur-team/aiur/blob/92542918610cea651da3d95be3dd0def96254c2d/docs/research/2026-12-30-build-state/PARITY.md) also records gaps. Preserve the working Build interactions. Test real navigation, the full 285-ticket graph with 383 dependencies, access changes, chat position during refresh and recovery on another device. Exercise private connectivity and webhook ingress independently. Cloudflare and Tailscale were easy to miss in the original briefs. Compare the outcome to the [full factory reference](../2026-12-15-aiur-v1-component-review/implementation/launch/FACTORY-REFERENCE.md) without reinstating the old ticket churn.

## Questions worth asking the owner

Only the first could unblock the live experiment. The rest can wait for the relevant product discussion. Ask one at a time and offer the recommendation first.

1. **Can an operator provide one isolated subscription test environment, then a second for the independent repeat?** Ask the operator to follow the [existing bounded authorization](https://github.com/aiur-team/aiur/issues/9064#issuecomment-8186985601) for the first synthetic test only. The [current procedure](../../../components/group-runner/examples/SUPERVISED.md) requires an isolated personal profile, more than 20% remaining in every window, zero spendable credits, independently confirmed absence of paid fallback, restricted tools and a 30-second deadline. Request only a redacted eligibility result. No credentials or personal usage details. Confirm authority for a separate live repeat before running it.
2. **Which real OGM result would make you trust the workflow?** Recommend one reversible preview change with a visible pass condition, one independent reviewer and an unrelated obligation that must survive. Confirm the intended result before anyone touches an active game.
3. **How long may already-visible content remain after access is withdrawn?** Recommend clearing on the first authoritative refusal, rechecking on reconnect and requiring a measured freshness limit before enabling a sensitive reader. Compare this against the observed 10–55 seconds.
4. **What may the factory decide when you are unavailable?** Recommend automatic changes only inside an explicit project allowance, reversible defaults for low-impact choices and a visible pending Request for image selection, spending and protected review. Ask for one example where that would interrupt too often.

Proceed now with offline recovery, independent review, comparison fixtures and proof refreshes. Keep recovery ahead of Dashboard on a shared host. No broad rewrite, new paid capacity, automatic deployment or transfer of OGM writing authority follows from this discussion.
