# Product decisions
This repository records operator decisions for every machine, Executor and worker. **Rule for Executors and agents.** Read this file before planning or reviewing affected work. When Kevin gives direction or answers a product question, record the decision and reason here in the same session. List decisions newest first with date, reason and tickets. Keep engineering details in tickets and code.

### Initiative effort shares
Initiatives have relative effort shares as well as queue positions. Ready work shares agent slots. Unused capacity flows to other ready work. The scheduler assigns work to machines without per-machine percentages. Shares are separate from provider quotas, pressure thresholds and fast-lane caps. CPU cgroup weights follow slot shares (#8050, placement #8311).

## 2026-12-30
- **Go straight from the factory to the component.** A station or tour component opens its card on the same page. Keep the interactive Dashboard in Build Order. Use the full width for compact stack rows and agent prompts so their labels and text remain readable. [#10384](https://github.com/aiur-team/aiur/issues/10384)
## 2026-12-29
- **Track the result the creator asked for.** Tie each [goal](2026-12-15-aiur-v1-component-review/implementation/integration/CREATOR-REQUESTS.md) to the work and check it on the delivered build. A ticket alone left requested changes unfinished (#10231, #10246).
- **Show what the factory actually did.** Use the [existing receipt](2026-12-15-aiur-v1-component-review/implementation/integration/NANOCODE.md) to distinguish a finished helper, a complete read and a verified result. Count retries and unpriced calls honestly so operators can judge whether delegation helped (#10243, #10245, #10251).

## 2026-12-23
- **Keep placement independent of coordination.** Enroll each [machine or cloud connection](2026-12-15-aiur-v1-component-review/implementation/integration/DESTINATIONS.md) that an operator can authorize and drain separately. Verify access on a single worker, count shared limits once and keep an uncertain launch on hold. [Replay 100 tickets](2026-12-15-aiur-v1-component-review/implementation/integration/GATEWAY-STUDY.md) with automatic allocation or direct claims. An executor can join and leave without changing the gateways.
- **Carry research through to delivery.** Check earlier work, incorporate new findings into the owning specs, tickets and docs, then verify and merge authorized changes. This keeps the next agent from repeating a study or missing a decision. Existing review, implementation and deployment boundaries still apply (#9430, #9429).
- **Support personal repositories and native queues.** [Pick one landing path](2026-12-15-aiur-v1-component-review/implementation/integration/QUEUE-PROVIDERS.md) from actual rules. Check for existing services. Use a protected PR where no queue is active. [Compare Zuul and SubmitQueue](2026-12-15-aiur-v1-component-review/implementation/integration/QUEUE-RESEARCH.md) as optional integrations. Faster checks cannot weaken review or authorize a second writer (#9100–#9103).
- **Keep research findable on main.** The [research index](README.md) links earlier proposals to current owners. Preserve the [component and handoff comparisons](2026-12-15-core-simplification-handoff/component-library.md) from #9050, #9057 and #9355. Keep the later, reviewed guidance where #9348, #9350 and #9353 overlap it. V1 implementation remains on its independent branch.
- **Finish open PRs first.** Compare arrivals, verified landings and occupied CI time per target. Offer repairs within each project’s share before new work. Start the [three intake levels](2026-12-15-aiur-v1-component-review/implementation/integration/LANDING.md) in observation mode (#9184, #9092, #9173, #9175). Keep request-to-landing time visible alongside PR age. A lower open count can just move waiting to the ticket queue.
- **Keep ownership through landing.** Recover a stopped writer’s PR, reconcile its current head and review decisions, then transfer safely. Notify affected branches on merge. Combine fixes in one push and preserve healthy checks. Use the native queue where available. A protected batch needs the same review, checks and authority. A test defect needs proof and equivalent coverage before a temporary exception (#9093, #9100–#9103, #9190).

## 2026-12-22
- **Share GitHub state during [parallel startup](2026-12-15-aiur-v1-component-review/implementation/launch/DISPATCH.md#parallel-starts).** Show agents reusing one refresh for matching reads and permissions to avoid duplicate requests. Edits invalidate the result. Claims and merges require a fresh read (#9065, #9066).
- **Preview useful [skills](2026-12-15-aiur-v1-component-review/implementation/launch/SKILL-PREVIEW.md) early.** Keep the build order and Runner hold. Try a verifiable result before the code is ready. An agent can track spend and pause locally. Exclusive claims and shared spending guarantees still require enforcement (#9061, #9152).
- **Follow upstream changes.** Track providers used by Aiur, providers and artists used by products, and installed Aiur releases independently. Reconcile new sources on a configurable schedule. Reserve model calls for material questions and ask maintainers about product choices. The [Updates proposal](../spec/updates.md) keeps the original build order intact.
- **Separate review and merge authority.** A different model can review an agent’s PR. The repository decides who can land it and whether the author can do so. [Update rules](../spec/updates.md#merge-policy) can require human handling for security, routine or feature changes. They can never grant broader authority.
- **Use the [walkthrough](2026-12-15-aiur-v1-component-review/implementation/launch/FACTORY-REFERENCE.md) to check handoffs.** Introduce independent components through three examples. Begin the full run with setup. Show decisions, commands, skills, parallel work and optional paths in context. Compare future builds by the evidence each step needs. Keep commands searchable by name and flag (#9418, #9424).
- **Keep context visible.** Keep icons inside moving tiles and the GitHub link in the footer. Open guides in place without losing text or position. Lead with a component-specific diagram. Use compact columns and common headings across the directory, V0, getting started and skills. Keep Aiur and Khala in the switcher and preserve Archon links (#9424).
- **Try the factory before contributing.** Pair Use Aiur with Build Aiur. Lead with Use Aiur on phones. Read more opens All components. Build Aiur links to `/docs/donate`. Keep the working setup prompt and remove unavailable install tabs. The Donate card and guide describe any participating project and separate donor limits from owner choices (#9400).
- **Keep spare usage under donor control.** Ask how the donor wants to help before setup. Explain caps and show suggested reserves at three, two and one day before reset. A contribution grant covers eligible work, draft pull requests from the agreed fork and in-scope review fixes until paused, revoked or expired. Recheck the limits on every run. Seek new permission only for a change outside that grant. A reminder or an estimate gives no permission to spend (#9400).
- **Let GitHub identify open work.** Start with six bounded contributions (#9065, #9156, #9176, #9140, #9219, #9324). Keep Runner on hold (#9061). Use an optional start comment with a verified model and version to reduce collisions. Require a GitHub account and a draft fork PR. Never require assignment or accept file handoffs.
- **Keep external review human-controlled.** Inspect every outside change as hostile. No agent approvals, automatic retries, direct merges or queueing for outside PRs. Offer donors a read-only owner review check. Verify the account and exact revision before responding (#9096, #9100, #9113).
- **Choose the fastest eligible worker.** Require the caller’s chat, history, events and review features before considering native delegation. Prefer local handoffs only within project shares and host limits. Recheck changed provider capabilities and surface one actionable finding (#9172, #9174, #9175, #9185, #9255, #9257, #9283–9285, #9292).

## 2026-12-21
- **Keep the TUI eligible but last.** The V0 interface assumed one pane manager. Require a saved view without tmux (#9259–9261). Keep Phone and Watch on explicit hold until separately requested. [Show active proposals](https://github.com/aiur-team/aiur/pull/9388), call the embedded widget Chat, list providers per operation and leave device alerts to the OS.
- **Support subscription sign-in without developer API keys.** Check launch, reply, wake and evidence per session (#9062–9064, #9134–9136). An unavailable operation may use an authorized alternative. Never switch payers or repeat an uncertain send. Recheck the source of a blocker before waking subscribers (#9126, #9129, #9253–9254).
- **Unify the component explorer.** Show [product dependencies](../../website/scripts/product-links.mjs) alongside the [stack](../../website/HOMEPAGE.md#factory-stack) showing how components work together. The homepage shows capabilities. Keep build order in the plan. Keep all 44 reachable with a card open. Place category and one rounded mean rating beside each name, with visible relationships and no disclosures. Keep individual ratings in guides. [Group by purpose](https://github.com/aiur-team/aiur/pull/9390) with three features and one diagram each. Keep the [76 tools](https://github.com/aiur-team/aiur/pull/9391) distinct in the plan, guides, URLs and permissions. Link tickets and specs from the guides so readers can review the plan. Decide code sharing and optional setup separately.
- **Page in stack order.** Use the compact [stack](../../website/HOMEPAGE.md#factory-stack) as the only icon selector above the card. Previous and Next skip dimmed items and follow each stage in order, including Sandbox to Artifacts. Pair the four lower rows inside two frames to reduce visual noise. Keep five stage names visible and use the same titles and icons in the tour and cards.
- **Browse skills by task.** Begin with Plan in sidebar and filters. [All skills](../../website/docs-app/v1/skills.md) follows the active hierarchy with a source for each action (#9219, #9272). [Keep standalone names stable](https://github.com/aiur-team/aiur/pull/9396). Let the host add a plugin namespace once.

## 2026-12-20
- **Keep motion smooth at mobile zoom.** In a close view, long gaps make it hard to follow the handoff between cranes. [Measure scene updates](../../website/HOMEPAGE.md#measure-mobile-zoom) in the overview and the guided tour. Preserve the artwork and the reduced-motion setting.
- **Show how components work together.** The [factory stack](../../website/HOMEPAGE.md#factory-stack) places interfaces above the tasks they expose. Coordination and shared services span several tasks. Highlight one example at a time. Keep the directory’s build prerequisites separate from these optional connections.
- **Browse names or icons.** The original [category strip](https://github.com/aiur-team/aiur/blob/b4872f6d2d0e684f9ab0938e29675510dc0898a2/website/src/home/component-strip.js) followed the card. The combined stack replaced it on December 21. Use one step for a dependency jump. Keep the card steady as the commands and relationships reflow. Give long previews a fade and a touch target.
- **Keep the selected component identifiable.** Show its name and icon on the [circle](../../website/HOMEPAGE.md#browse-and-select) until selection changes. Hovering a connected component reveals its own icon and relationships without switching cards. Keep the provider logo between the crane’s base link and moving forearm.
- **Choose a model and account together.** [Model Registry](2026-12-15-aiur-v1-component-review/implementation/launch/MODEL-REGISTRY.md) owns priority and Smart allocation. [Local account skills](2026-12-15-aiur-v1-component-review/implementation/additions/login-profiles/SKILLS.md) cover Claude setup and handoff. Spend Limits approves costs. Artifact Bridge owns transfers. The four optional account briefs stay outside the pilot.
- **Keep discovery small.** [Skill Directory](2026-12-15-aiur-v1-component-review/implementation/components/BO-42.md) opens at `/aiur`. Generate the index from component declarations. Install through Skill Manager and audit only on request.
- **Review one component at a time.** The [homepage and guide](../../website/DOCUMENTATION.md#present-a-component) share feature summaries and icons. Follow a ticket in one factory scene (#9356). Highlight one starting point per category. Filter the [Components list](../../website/HOMEPAGE.md#browse-and-select) by category or determinism and keep text search in the guide. Distinguish proposed Runner features from workspace and ticket ownership (#9374). Use a progress bar so run events are distinct from telemetry. Resolve changes in the spec before implementation. A review never authorizes a trial.
- **Preserve useful V0 work.** Include a source lookup in every V1 brief. [Map the shipped dashboard](2026-12-15-aiur-v1-component-review/implementation/launch/V0-REUSE.md#dashboard) to reusable packages, differences in behavior and focused checks. Use the archive for specific evidence. Keep the old test suite outside V1 and scope manual site checks to changed content.
- **Start V1 on a clean branch.** The [`v1` branch](https://github.com/aiur-team/aiur/tree/v1) owns the component specs, future root `components/` paths and independent checks. V0 regressions must not stall that work. Preserve [archive/v0-be8676b3](https://github.com/aiur-team/aiur/tree/be8676b3be01919d599e82492bc8e64ec71921fc) for evidence. Keep V0 and site publication on `main`. This supersedes the folder proposal in #9353. No V1 runtime work is active.
- **Keep one current V1 handoff.** Link the 285 parked issues to the current approved component plans. Carry relevant changes into the [formal specs](2026-12-15-aiur-v1-component-review/implementation/README.md), public V1 docs and homepage through reviewed PRs. Keep proposals distinct from installed features.
- **Show active work before starting.** For #9088, #9131 and #9212, surface the [overlap](2026-12-15-aiur-v1-component-review/implementation/integration/OVERLAP-EVIDENCE.md) and the exact unmet result. Finish independent work, [release compute and resume](2026-12-15-aiur-v1-component-review/implementation/integration/WAIT-EVIDENCE.md) on fresh evidence. An agent need not remember a search or stay awake to receive the event.
- **Keep formal verification independent of the language a project uses.** For #9212, #9208 and #9340, avoid expanding the required toolchain. [Compare an existing check with a stronger claim](2026-12-15-aiur-v1-component-review/implementation/integration/VERIFICATION.md#evidence-across-languages) before adopting a proof tool. Agent support alone does not establish that a new language saves work.

## 2026-12-19
**Consider [loop and graph dependencies](2026-12-17-reuse-options/WORKFLOW-TOOLS.md) for actual implementation.** Revisit component boundaries when a dependency can remove work while preserving Aiur’s interfaces. Keep both choices open for review on #9062, #9130–33 and #9212.

**Verify selected rules in Aiur and in the software it builds.** [Target consequential decisions](2026-12-15-aiur-v1-component-review/implementation/integration/ASSURANCE.md) where weak tests or misleading passes let failures accumulate. Proof scope and integration evidence stay distinct.

**Compute ticket impact once.** [Build Order](2026-12-15-aiur-v1-component-review/implementation/integration/IMPACT.md#one-stateless-calculation) owns one stateless calculation so every caller gets the same count from the same facts. Keep scheduling policy separate. Proposed amendment to #9212 and #9172–73.

## 2026-12-18
**Protect work that unblocks other tickets.** For #9172–75 and #9166, weigh [dependency impact](2026-12-15-aiur-v1-component-review/implementation/integration/IMPACT.md) when deciding which competing operation to slow. Throttling a shared prerequisite can delay several deliveries.

**Keep light work moving.** A burst of builds can hide spare capacity for other work. For #9164–9167 and #9203 [target the limiting operation](2026-12-15-aiur-v1-component-review/implementation/integration/HOST-CAPACITY.md), explain the wait and recover without manual cap changes. Protect the machine and measure verified delivery before tuning. Check the [earlier requests and V0 gaps](2026-12-15-aiur-v1-component-review/implementation/integration/GATEWAYS.md) before assuming a capability shipped.

### Keep Khala independent
Keep Khala a separate product. Evaluate [channels, listener rules and embedded views](2026-12-15-aiur-v1-component-review/implementation/integration/KHALA.md) with #9247–9254. Allow for self-hosting alongside a possible paid managed service. No pricing or deployment decision yet.

## 2026-12-17
### Keep reusable provider packages
Preserve [aiur-claude](2026-12-15-aiur-v1-component-review/implementation/launch/AIUR-CLAUDE.md) as its own installable component in the proposed monorepo. Share [provider facts](2026-12-15-aiur-v1-component-review/implementation/launch/PROVIDERS.md) across consumers without duplicating adapters. Separate #9064 execution from Khala access. Keep Google Neon on OpenRouter under parked #9354.

### Allow Bash components in V1
Bash joins TypeScript and Rust for V1, including standalone components. Choose the simplest proven path behind each Aiur package. Revisit #9260 and #9303 using the [language study](2026-12-15-aiur-v1-component-review/studies/shell/selection.md). Keep both implementation options open and all work parked.

### Focus V1 on one component at a time
Plan about 20% of weekly allocation for one primary Aiur component. Supply missing operations in their own packages. Prioritize Agent Runner #9061, Request #9116 and Message Delivery #9251 for the [creator review round](2026-12-15-aiur-v1-component-review/implementation/launch/PILOT.md#first-product-test). Keep implementation parked. This budget changes no scheduler settings.

### Keep the Aiur package when reusing a dependency
Each component ships through its own [Aiur package wrapper](2026-12-15-aiur-v1-component-review/implementation/requirements.md#component-packages). Preserve features and interfaces. Keep both options open for individual review across all 78 components. See #9064 for the first independent consumer.

### Give each implementation agent one starting point
Use the [first supervised handoff](2026-12-15-aiur-v1-component-review/implementation/launch/PILOT.md) to make the build order, trial boundaries and evidence clear before activation. Every existing packet needs an explicit dependency decision. Try the smallest relevant alternative once at its owner. Keep later agents on the proven path until evidence changes. Use a concrete negative example to expose the likely misreading without expanding the scope of the [285 mapped issues](2026-12-15-aiur-v1-component-review/implementation/README.md).

### Compare packages before rebuilding a component
For each proposed component compare factory implementations, individual packages and the smallest in-house path. A temporary wrapper is an option when it ships an independently useful result sooner. Include integration, replacement costs and a test for when to keep or remove the dependency. See [the reuse study](2026-12-17-reuse-options/README.md). This comparison does not authorize a runtime rewrite or changes to the 285 parked issues.

### Explore voluntary contributions from personal agents
Research a one-prompt way to offer unused capacity near reset to a chosen project. The donor controls the reserve and maximum share. Project owners select eligible work and required model classes. Explore owner approval for automatic [spec reviews of contributor PRs](2026-12-17-volunteer-agents/REVIEW.md). This is a design study. It authorizes no deployment, paid use or ticket activation.

## 2026-12-16

### Let each project steer its own agents

Factory operators need to adjust product taste and review habits in the
project without changing Aiur. An application embedding Aiur can supply
its own domain context and criteria for quality. Keep preferences separate
from permissions and enforced settings. The [design alternatives](2026-12-15-aiur-v1-component-review/implementation/integration/STEERING.md)
are proposals for #9062, #9137, #9220 and #9342.

### Ask without stopping delivery

Prefer an authorized reversible default for small decisions. Omit needless
questions. When feedback matters, ship provisionally and let a later Command
redirect active work or open one linked correction. Hold only an action that
needs approval or has no safe default. Learn where each project owner wants
earlier review from corrections and bulk approvals. Confirm standing changes.
See the [decision guide](../../.claude/skills/aiur-command/SKILL.md#blocking-is-the-exception)
and #9116–#9119.

### Lead with the V1 component guides

Open the public docs on the V1 plan. Keep the operating manual available from a V0 link so readers can distinguish
proposals from commands they can run today. Explain the delivery benefit first, then show an example, who
decides, the interfaces, skills, data, settings, measurements and dependencies.
Use a screen sketch or a sequence diagram to make the handoffs visible.
See [the handbook guide](../../website/DOCUMENTATION.md) and #9060.

### Keep future features easy to change

Carry simplicity, reuse and learning from earlier failures into new features
long after the initial rewrite. Preserve engineering judgment. A design
preference alone must never strand a worker or force a redesign. Check the
outcome, keep independent work moving and revisit rules that create needless
work. See [future feature review](2026-12-15-aiur-v1-component-review/implementation/integration/learning/FEATURES.md)
and #9088, #9108, #9114 and #9132.

### Revisit decisions when their evidence changes

Build the habit of finding and testing improvements into normal work.
The factory must be able to discover repeated corrections and revisit old
assumptions without waiting for the operator to repeat the design review.
Keep skills hierarchical as they change. Preserve simplicity and require
measured gains for optimization. See the [ticket review](2026-12-15-aiur-v1-component-review/implementation/integration/learning/README.md)
and #9132, #9187, #9220, #9271 and #9294.

### Follow only relevant skill branches

Give each instruction one owner. Let an agent start at the action it knows
or use the [skill hierarchy](2026-12-15-aiur-v1-component-review/implementation/integration/SKILLS.md).
Each link names the question that justifies reading more. Load shared
guidance once, preserve required policy and stop when the request is
answered. This prevents conflicting copies and keeps unrelated instructions
out of context. See #9062, #9215, #9219 and #9220.

### Share guidance without coupling components

Components may share skills, subskills and references. General guidance
creates no installation, runtime or build-order dependency. A required
guide needs its own delivery check. Add a component prerequisite only for
an actual result or guarantee the consumer needs. See the
[removal test](2026-12-15-aiur-v1-component-review/implementation/integration/INTERFACES.md#sharing-guidance)
in #9215, #9220, #9132 and #9292.

### Review factory changes before adding machinery

Use [aiur-improve](../../.claude/skills/aiur-improve/SKILL.md) for direct
factory requests and measured improvement proposals. Choose the balance of
judgment and code for each operation. Justify new settings and overhead
against the smallest existing path. Carry the decision into planning once.
Use #9220 for discovery and #9292 for the Optimize handoff. Keep ordinary
product work free of this review.

### Turn measured bottlenecks into decisions

[Analytics](2026-12-15-aiur-v1-component-review/implementation/integration/OPTIMIZE.md)
records events. The Executor uses Optimize to investigate stalls, slow delivery
and spare capacity. For a product, keep evidence and changes local to the app,
such as editor failures for a particular release. A diagnosis can be enough.
Compare the current setup with a reversible change. Put a supported proposal
in one Request. The Command covers only that choice. Check the result before
recommending adoption. Start with merge flow in #9187, #9132, #9221, #9292
and #9294.

### Recommend GitHub merge queue for concurrent work

During setup or backlog review, recommend the native GitHub queue on eligible
branches. It tests queued changes together against the current base. Keep
one landing authority per target. [Test improvements on top of GitHub](2026-12-15-aiur-v1-component-review/implementation/integration/QUEUE.md)
under #9103. Start with shared diagnosis of stalled checks. Evaluate cheap
checks across branches before submission separately. Count the wait before
enqueue and all extra work. A custom queue needs a repeatable delivery gain
over the best safe combination with GitHub, with equal review, checks and
recovery. This research authorizes no live experiments or settings changes.

### Diagnose failed batches and illustrate real workflows

Include [failed-batch bisection](2026-12-15-aiur-v1-component-review/implementation/integration/BISECT.md)
in the V1 merge setup so one repeatable failure need not stall unrelated work.
Use the existing merge queue tickets #9100, #9101 and #9103. Keep V1
implementation parked.

On the homepage, connect the factory to ten product stories. Show the work,
handoffs and benefits of each step without assigning permanent agent names.
Include games, a multiple-model design handoff, linked tickets, DeFi, marketing
and other web uses. Keep categories primary and show determinism inside the
directory. See [homepage maintenance](../../website/HOMEPAGE.md).

### Design for several machines from the first coordinated run

The V1 runner and ticket model must support multiple instances and agents
working across machines on one repository. A fresh machine must be able to
determine pauses, blockers and evidence of work after losing the first one.
Keep the model simple. Review shared surfaces such as the CLI across all
components. Trace V0 failures to both direct and indirect consumers, including
dashboard reliability and GitHub budget use, before enabling work.
See the [coordination tests](2026-12-15-aiur-v1-component-review/implementation/integration/COORDINATION.md)
and [dashboard tests](2026-12-15-aiur-v1-component-review/implementation/integration/BUDGET.md)
for BO-01, 02, 03, 07, 09, 45, 48 and 77.

### Keep each V1 change small and measurable

Use the 78 proposals to guide research and create linked, parallel tickets for a
future V1 branch. Keep implementation on hold. Audit each existing owner, test
the simplest native path and choose how much policy needs deterministic code.
Minimize the ticket lifecycle. Heavy research is reference material. Keep each
change small, fast and simple. Accept an optimization only when a reproducible
comparison shows a meaningful improvement with the same guarantees.
See the [review rule](2026-12-15-aiur-v1-component-review/implementation/LEAN.md).

### Evaluate shell before adding a V1 tool

Compare [factory Bash usage](2026-12-15-aiur-v1-component-review/studies/shell/README.md)
and test whether shell or a native tool can remove work. See the 17 December decision.

### Prefer the shortest verified delivery path

For the [V1 audit](2026-12-15-aiur-v1-component-review/README.md), allow a fresh
Rust and TypeScript design without a V0 compatibility requirement. Preserve useful
implementations, especially the dashboard. Require a Node distribution without
Cargo for new native components. Keep the Executor optional. Compare against
direct delegation from request to verified result. A roughly 90% code reduction
is an ambition subject to equivalent behavior. This assignment covers research
and public documentation only. No runtime cutover or paid trials are approved.

## 2026-12-15

### Keep the V1 review separate from the public homepage

Replace the marketing homepage with the factory walkthrough. Keep the
[detailed component library](2026-12-15-aiur-v1-component-review/library/README.md)
and the [research behind it](2026-12-15-aiur-v1-component-review/README.md)
in the repository. The local review and its decisions stay outside the public
site build. The next [docs assignment](2026-12-15-aiur-v1-component-review/HANDOFF.md)
uses the detailed library to replace the old docs. Each component should show
which behavior works today, what remains to build and the research behind
the effort estimate. This keeps design proposals distinguishable from releases.

### Use Request for a question and Command for its answer

In V1, an agent opens a Request. The user or an authorized Executor answers
with a Command for that revision. Use the Request name for the component,
namespace, skill, service and widget. This decision covers the proposal.
Existing public commands keep their current behavior.

## 2026-12-12

### Aiur supplies the shared Activity views

Aiur is the source of truth for the ticket data, List, Kanban, Timeline,
Build Order and ticket detail used by OGM. This gives both apps the same ticket
status, ordering and selection behavior. OGM applies its Glass theme and
provides its authorized host actions.

- Decision and implementation [Aiur #9036](https://github.com/aiur-team/aiur/issues/9036) and [OGM #2598](https://github.com/its-everdred/open-game-maker/issues/2598).

## 2026-12-07

### Gas City trial on hold; replace aiur in small measured pieces

- The OGM Gas City trial, including its second round, is on hold. Gas City and
  Beads stay design references; a small existing part may still be adopted
  where it fits exactly. This replaces the 2026-12-03 spike and temporary
  switch below.
- No fixed capacity split between Aiur and the game fleets; the one-third
  figure of 2026-12-03 no longer applies.
- Substantial replacement of Aiur is acceptable in small pieces while the
  factory keeps shipping, preferably Rust for rewritten backend parts. Finish
  the machine lease (#8625) first, then the lifecycle (#8626), then retire the
  machinery they make obsolete.
- Turn off recurring self-generated audits and low-fleet work creation until
  the operator re-enables them; health checks and focused before/after
  experiments continue.
- Proposal for the next step: [Replaceable Core](2026-12-07-replaceable-core/README.md)
  (not yet decided).

## 2026-12-03

### DecisionStore-down worker handoffs stay fail-closed

When DecisionStore availability prevents confirming whether a ticket has a
delivered override, refuse the worker handoff with a clear retry reason. Do not
count that refusal as a failed worker turn. Retry the handoff automatically
with bounded backoff after the store recovers; do not add a second storage
contract to classify override presence.

- Decision and implementation: [#7263](https://github.com/aiur-team/aiur/issues/7263#issuecomment-7394676120).

### Lifecycle design

Follow Gas City and Beads where they provide the same mechanism. Their single
status per ticket guides lifecycle writes in Aiur. GitHub remains the authority
for ticket state, and Aiur keeps separate CI, review, and merge-queue states
because those phases have different owners and separate timing measures.

Use the Beads statuses `open`, `in_progress`, `blocked`, `deferred`, and
`closed` for ticket disposition. Use the Beads categories `active`, `wip`,
`done`, and `frozen`, with a materialized `is_blocked` readiness flag based
on dependency evidence.

- Decision [#8623](https://github.com/aiur-team/aiur/issues/8623#issuecomment-7381053636).
- Status and readiness decision [#8626](https://github.com/aiur-team/aiur/issues/8626#issuecomment-7381055884).

### Final merges finish tickets

Kevin confirmed that the final merge closes the ticket and releases its worker
slot immediately. Creator outcomes and post-deploy checks go into one follow-up
Command so they can be recorded after completion. This reverses #8052 and is
implemented by #8616. Epics still require completed child work.

### Ready tickets and backlog triage

- File tickets with acceptance criteria and a feature or epic link as ready so
  they can dispatch immediately. The operator still places new feature scope in
  the build order. Worker follow-ups stay parked for daily triage.
- Run one pass over parked and unlabelled issues. Accept ready work, record a
  reason for each hold, and close obsolete work. Check the acceptance list
  before closing a finished program's acceptance ticket. Preserve issue history.
- Ticket and approval [#8619](https://github.com/aiur-team/aiur/issues/8619#issuecomment-7380966411).

### Operator hold expiry

Operator holds expire after 24 hours by default. Operators can renew a hold,
and Aiur reminds them before it expires. A deadline lets unattended holds
clear without requiring the operator to revisit each ticket.

- Ticket and decision [#8621](https://github.com/aiur-team/aiur/issues/8621#issuecomment-7380966941).

### Defer to Gas City and Beads designs (2026-12-03)

- When Aiur redesigns a mechanism that Gas City or Beads also has, copy their
  design: their state model, readiness rule, dependency types, claim and lease
  semantics, and naming. Do not invent an Aiur variant.
- Lifecycle states use the Beads statuses and categories (`open`, `in_progress`,
  `blocked`, `deferred`, `closed`, mapped to `active`, `wip`, `done`, `frozen`),
  with readiness as a materialized `is_blocked` flag.
- Deviate only where GitHub stays the authority (handoff §10) or a verified
  defect makes their design unsafe for us; record each deviation with its reason.

### Simplify and stabilize first; Gas City/Beads spike; one-third Aiur capacity (2026-12-03)

- Full direction: [execution-handoff.md](2026-12-03-aiur-retrospective/execution-handoff.md).
  It supersedes the voice handoff where they differ.
- Capacity: about one third Aiur improvement, two thirds OGM and Open Games.
- P0 restores a blocked repo with the smallest repair; P1 is the simplification
  and stabilization initiative; below that, delivery-speed work before features.
- Radically reduce ticket states and gates; completion follows merge evidence.
- Success = shorter creation-to-merge time, fewer hung tickets, less no-progress
  time, measured with the existing Experiments feature before and after.
- A durable optimization loop that turns findings into measured fixes, without
  needing an Executor conversation alive.
- GitHub stays authoritative; new Aiur builds prove out on Aiur's own fleet
  before promotion to the game fleets.
- OGM removes core update churn urgently (shared, versioned core).
- Both Executors run a bounded Gas City/Beads integration spike; a temporary
  wholesale switch for OGM is acceptable if it is faster.
- Leave the TUI alone; keep the ability to enter agent conversations.

### aiur evolves in small steps; game development comes first (2026-12-03)

- Top priority: build Open Game Maker and Open Games fast, and make new games
  and game features quick to add. aiur work serves that.
- No full rewrite of aiur: it costs too many tokens and would repeat the same
  problems. Keep what works (ticket workflows, Commands, the dashboard, voice).
- The ticket lifecycle thrashes most. The dashboard's GitHub token use is a
  problem. The CLI is mainly for agents; the TUI should support any harness.
- Goal: keep optimizing aiur for speed, with fewer hangs, pauses and failed CI
  or lint. Improve the QA process so that agent-written code stays clean.
- Modularity: decompose one small component at a time from the monolith. New
  or rewritten components use Rust, or TypeScript for front ends.
- Gas City, Beads and other open-source factory parts may be adopted, alone or
  as a hybrid with the aiur pieces they lack (Go is acceptable for adopted parts).
- No big cutover. Change little by little toward a target design. In-flight and
  planned features continue, built with the new design in mind.
- Research: docs/research/2026-12-03-aiur-retrospective/ (synthesis.md and
  voice-handoff.md), and docs/research/2026-12-03-yegge-factory/.

## 2026-12-02

### Gateways: independent machines with one reconciled view

Full intent: [multi-gateway/intent.md](multi-gateway/intent.md).

- Each machine ("gateway") is an independent aiur instance that works tickets in
  parallel. A machine must never wait on another to file tickets, run CI or
  dispatch work. There is no leader machine and no shared database.
- Gateways are registered so that the dashboard and the Executor see **one
  reconciled story of each repo's state**, not separate dashboards and data sets.
  An unreachable gateway shows its last-known data and age; it never blocks local
  work.
- This is a step toward a hosted aiur that runs many repos, with sandboxed agents
  per repo, and that one Executor and one user can reconcile. The data model stays
  gateway-agnostic, so a hosted instance registers as one more gateway.
- Duplicate work is prevented with GitHub-based ownership, not a shared store.
- In the short term, one Claude Executor per machine is acceptable.
- Tickets: epic #8484, reconciled view #8529, ownership on OGM core #8487.

### Dashboard gateway card

- Show the gateway's remote agents and local queue on the card. When the gateway
  becomes unreachable, keep the last-known rows visible with their age.
- The Executor will add the card to the dashboard's Claude Design canvas for
  Kevin's approval. The API and CLI can proceed while the card design is pending.
- Ticket and decision: [#8490](https://github.com/aiur-team/aiur/issues/8490#issuecomment-7354722791).

### Package publishing is the Executor's daily job

- Public packages (`@aiur/contracts`, `@aiur/conversation`, later ones) publish
  at most once a day, and only when the package changed since its last publish.
- Publishing is separate from the aiur CLI release; a package problem never
  blocks the CLI.
- The Executor runs the publish workflow; a daily scheduled dry run reports
  which packages have unpublished changes.
- Ticket: #5936 (PR #8540).

### Agent review with auto-merge for aiur and OGM

- Aiur and OGM core chose agent review for trusted work (#8555). For Aiur, [outside PRs always require human review](../../SECURITY.md).
- The worker runs `/ce-code-review` on the final head, posts findings, records dispositions in the PR and enables auto-merge for eligible work. After requested changes it can re-enable auto-merge without waiting for a new approval.
- Aiur and OGM fix the top two tiers (`agent_review_fix_up_to_priority` defaults to 2). List lower-priority findings and explain declined changes.
- A human or Executor request for changes blocks merging. CI, workflows, credentials and agent prompts still need human review.

### Lint never reaches the merge queue

- Agents must pass the same lint guards as CI before a PR goes up, and the
  handoff refuses a PR without a passing pre-pr result on its current head.
- Why: #8473 passed pre-pr, which skipped the CI lint guards, then failed
  merge-group lint and stalled the queue for about an hour.
- Lint runs before the PR and again after the final changes, before merge: the
  pre-pr PASS must name the exact head that is handed off or armed for auto-merge,
  and the merge-queue CI lint job stays required.
- Tickets: #8537, #8565.

### The NUC is always on; webhooks must never fail silently

- The NUC may be assumed always on. It can host always-on duties such as the
  public GitHub webhook ingress that relays events to the other gateways.
- Webhook delivery must be monitored: the PC's tunnel was down for 10 days
  (2026-11-22 to 12-02) without an alert, and aiur polled GitHub instead.
- The PC webhook tunnel starts at boot.
- Approved 2026-12-02: a public webhook endpoint on the NUC. It is one Cloudflare
  tunnel path that only accepts signed GitHub webhooks; everything else returns
  404, and the dashboard and API stay tailnet-only. It adds webhooks for
  open-game-maker and open-games, relayed to other gateways over the tailnet.
- Comment polling is only a backstop: one repo-wide read per minute (#8534).
- Ticket: #8535.

### Gateway rollout choices

- The multi-machine proof runs on OGM core (open-game-maker) now, because it is
  the repo that runs on both machines.
- Merging to one daemon per machine may happen in any quiet hour, PC first. The
  operator's own NUC daemon is never touched.
- Finishing the existing Elixir gateway modules is exempt from the Rust/TS
  language cutoff. New subsystems still follow it.
- A self-hosted Postgres shared store is **on hold**. It would add shared
  GitHub-budget accounting, pause-all across machines, a repo leader and shared
  queue order. It would not reduce GitHub calls; caching does that. Revisit later.
  Ticket #8492 is parked.

### Review policy: low-risk PRs skip Executor review

- Green docs, test and quarantine changes could skip Executor review after 13 PRs waited on a paused Executor (#8527). Code changes still required review. The [outside PR policy](../../SECURITY.md) now supersedes this shortcut.

### Runtime settings need the operator token

- `aiur set` always requires the operator token, even locally. Workers run as the
  same Unix user, so a tokenless local path would let them change settings until
  worker sandboxing (#8047) ships.
- Ticket: #6075 waits on #8047.

### Worker sandbox egress

- The default worker jail allows model traffic only to the exact HTTPS origins configured for the dispatched provider, validated before the worker starts. Unknown origins are denied.
- Ticket: #8047 (DEC-007 in its plan).

### Dashboard design

- The Alerts and Report pages are removed from the dashboard design: they duplicated Commands.
- Build page: views, filters and sort sit in one toolbar row. Workflows and Gateways are views or filters inside Build, collapsed by default.
- All visible UI changes start from the Claude Design canvas and the shared component library (#8325, #8326).

### Stale Commands

- Placeholder Commands with no real question are retired (mooted with a reason), not left open.

### Docs example #2975 · 2026-12-30 update #10302

- Keep the Build Order example on the current Build interface. The summary hid the tickets on phones. Show the first tickets at entry and let All tickets restore the full plan from Dashboard or a filtered view.
