# What deserves a rewrite?

**Historical architecture review · 15 December 2026**. All status and deployment observations refer to the snapshots in [Scope and sources](#scope-and-sources). See the [current proposal](../README.md) for the later design.

Start with a runner that two different callers can use. Redesign how the factory decides what to do next. Keep the dashboard, workflows, and other working interfaces.

## Give each decision one owner

A process can exist before the model answers. A turn can finish while its task remains blocked. A PR can merge while another PR is still required. Aiur gets into trouble when one label stands in for all three facts.

### 1 · Run a model

Build a standalone Rust runner with a TypeScript client. Use it from a shell, another model, or the existing factory. A run ends with evidence of how it ended.

### 2 · Choose the next action

Give one rule set ownership of ticket decisions. Keep assignment, attempts, operator holds and PR evidence separate. Events invite a fresh decision.

### 3 · Land the result

Give each target branch one writer. Verify the approved head, required checks and final merge. Leave spare workers idle when starting more work would slow delivery.

### Why the previous repairs kept multiplying

[PR #3570 centralized label writes](https://github.com/aiur-team/aiur/pull/3570). Callers still chose what to write. In [PR #8868’s incident](https://github.com/aiur-team/aiur/pull/8868), CI marked work in progress, a GitHub budget hold delayed dispatch, and recovery saw a missing worker. It changed the ticket to rework. That incident produced two false alerts and no lost work. A new exception fixed that case. Separating “requested” from “actually started” addresses the whole class.

The [state struct](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/orchestrator/state.ex#L250-L395) has 121 top-level fields by direct count. The review included every [registry manifest](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components.json). The runner declares ten direct requirements including Commands and the tracker. The required dependencies form four cycles or groups of cycles, including Workflows ↔ orchestration, workspace ↔ sandbox, CLI ↔ launcher, and a group linking events, identity, signals and web helpers. Those declarations describe coupling. Measuring runtime traffic requires traces.

### What the evidence changes

**Version matters.** The [release record](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/nuc-findings/operational-lessons.md#L16-L22) and [two daemon status reads](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L120-L145) identified a difference between running and staged builds. The reviewed revision includes [a fix for blocking listener lookups](https://github.com/aiur-team/aiur/pull/8954) and [special handling for completed one-shot jobs](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/supervision_health.ex#L3-L11). Treat older failures as replay cases until reproduced.

**Direct runs were useful but still failed.** The [detailed record](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/nuc-findings/codex-driver-runs.md#L6-L43) shows 96 cold runs and 73 resumes across 95 tickets with completed runs. Another 11 older starts never finished and three were still active. Six stalled before an event and five died mid-run. Of 169 completed runs, 168 exited zero. The evidence does not say that 168 tasks shipped. The launcher used GitHub. The separate [ticket-free example](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/exhibits/codex-agent.sh) demonstrates a narrower use.

**Delivery pressure was real.** The [OGM Core study](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L39-L54) measured 130 minutes median ready-to-main for 447 merges. Final green-to-merge was 1.6 minutes for 337 matched cases. Different samples rule out subtracting the medians. The latest completed main verdict was red for 91.6 of 168 hours. Prioritize CI health, repair ownership and intake before batch throughput.

**The previous trial cannot settle the rewrite.** The [interim comparison](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/experiment-analysis/8716-p1-simplify/README.md#L12-L29) covered about 14 days before and two after, without a control. The table and [underlying data](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/experiment-analysis/8716-p1-simplify/engine-result.json) show 22 after observations including three still open. The prose calls all 22 completed. [Rolling merge counts](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/nuc-findings/velocity.md) also hid a reported nine-hour-plus host outage while other lanes kept working.

## Could the same behavior take a tenth of the code?

Test that ambition on a named set of behaviors. At the current snapshot, the web directory alone occupies 54,989 physical lines, more than the 48,166-line target for all of `src/lib` at one tenth. The web directory includes APIs and channels as well as dashboard code.

- Current source baseline **481,663**
- After shrinking ten directories by 90% **363,565**
- One tenth of the baseline **48,166**

**Even that broad rewrite would cut 24.5% overall.** Those ten directories contain 131,220 lines. A 13,122-line replacement is a thought experiment. The narrower recommended work replaces portions of those directories. No evidence yet establishes a feasible reduction at equal capability.

### Inspect the directory counts and method

| Directory under src/lib | Dec 6 | Added | Removed | Dec 13 |
| --- | --- | --- | --- | --- |
| aiur/orchestrator | 62,444 | 3,167 | 662 | 64,949 |
| aiur_web (kept) | 53,954 | 1,187 | 152 | 54,989 |
| aiur/agent_runner | 12,780 | 308 | 60 | 13,028 |
| aiur/landing_watch | 10,566 | 445 | 81 | 10,930 |
| aiur/claude | 7,926 | 22 | 2 | 7,946 |
| aiur/codex | 5,464 | 61 | 29 | 5,496 |
| aiur/opencode | 8,983 | 59 | 8 | 9,034 |
| aiur/coding_agent | 4,134 | 111 | 50 | 4,195 |
| aiur/workspace | 9,134 | 17 | 12 | 9,139 |
| aiur/ownership | 1,839 | 1,605 | 124 | 3,320 |
| aiur/agent_tools | 3,122 | 63 | 2 | 3,183 |

Reconstructed from the [Dec 6 source inventory](https://github.com/aiur-team/aiur/blob/9ebb7c9c08d872c27281db10d98caa0212d76210/docs/research/artifacts/2026-12-07-aiur-replaceable-core.md) and 12 contiguous GitHub comparisons spanning [170 commits](https://github.com/aiur-team/aiur/compare/f817582962...f27f959). For the total, 471,619 + 12,559 − 1,904 − 611 moved out in five voice files = 481,663. This matches the [Dec 15 review](https://github.com/aiur-team/aiur/blob/9ebb7c9c08d872c27281db10d98caa0212d76210/docs/research/2026-12-15-component-library-review.md). The scenario excludes the web row. Counts cover physical lines in one source tree, including comments. They exclude tests and code already outside it.

For an actual rewrite, freeze the behavior list and count all maintained implementation lines across Rust, TypeScript, old code still required, wrappers, config logic and host scripts. Show test, generated, vendored, and third-party footprints separately. Credit only code that can actually be retired. Publish a second figure for intentionally dropped behavior.

## Make the simplest change the easiest one to ship

Ship one standalone check for local use and CI, with the same versioned policy called by the factory. Run it on Aiur first, then on OGM and generated projects using their own baselines. It needs a checkout and a base revision. It needs no Aiur service, account or ticket.

| When | What changes | Enforcement |
| --- | --- | --- |
| Before coding | Find the existing owner, callers, tests and similar implementations. Ask whether deletion, configuration or composition solves the request. | Give the worker the short list of matches. Ask for a reason only when adding a new concept or a second implementation. |
| On the diff | Compare the full change to its trusted base, across moves and file splits. Show production growth by component, new dependencies, repeated logic, flags and public APIs. | Block new forbidden imports, dependency cycles, duplicate canonical definitions and additional writers to protected state. Reuse existing tools. Do not expand the legacy allowance in the same change. |
| At review | Ask which change would now have to be made twice. Show relevant clone pairs and the smallest simpler alternative. Reuse one business rule when it must evolve together. | Review semantic duplication, complexity and growth as evidence. Similar syntax alone cannot require an abstraction. Keep unrelated rules independent. Avoid an extra approval round for routine work. |
| Before switching | Run the packaged component outside the repo and in the suite. Replay failures including interruptions. Keep exactly one active writer for each effect. | Block a broken consumer, an unsafe second writer or a failing invariant. Temporary compatibility code gets an owner, removal condition and expiry. Count both paths until removal. |
| After rollout | Show what was deleted, workflow time, operator interventions, and regressions. Compare gross additions and actual removals over the initiative. | Review exceptions at expiry. Remove ineffective checks using their cost, false alarms and defects prevented. Repeated warnings become a single review item. |

**Example.** An OGM worker wants to add a second implementation of whether a ticket can start. The shared checker finds the existing owner and rejects the new write path. OGM can still supply its own review policy. A similar-looking rendering helper gets a review suggestion only.

### How to keep the checks small

[Aiur’s file ceiling](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/scripts/check-file-size.py) and [OGM’s shrinking size allowances](https://github.com/its-everdred/open-game-maker/blob/f65b13f120fe084211108ba8a211586818728c48/scripts/source-size.mjs) already address oversized files. Keep useful checks and extend [Aiur’s ownership rules](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/scripts/check-components.py) with opt-in mappings for each repository. One CI result should show the changed rule, conflicting code and smallest fix. Avoid a new daemon, ticket state, review agent or blanket ban on growth.

Run against past changes in report-only mode first. For each new rule, keep a failing example and a valid counterexample. A pure file split should show zero net savings. A second state writer should fail. A deleted implementation replaced by an equivalent dependency should show the new dependency. A new capability with a clean boundary should pass despite reasonable growth. Human-reviewed policy changes stay explicit and separate from ordinary generated patches.

## One model can run another

Proposed standalone entry point `aiur-run`. A Rust executable owns one attempt, with an npm-distributed binary and a typed TypeScript client. Keep [the existing aiur run launcher](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/cli-launch.md#L44) compatible. Both direct callers and a ticket worker use the same entry point.

| Operation | Proposed behavior |
| --- | --- |
| start | Accept prompt, prepared workspace or scratch directory, backend, account reference, model, effort, permitted tools, sandbox, environment allowlist, limits and request ID. Return a durable run ID. Repeating a request with the same input finds the same run. A conflicting request is refused. |
| Execution | Use a supervisor independent of the caller. On Linux, test a transient systemd unit. Confirm the working directory, provider environment, sandbox and process-tree limits before launch. Reject unsupported required limits explicitly. Track spawn, initialization, provider readiness, first output and progress with individual deadlines. |
| show / events | Persist an attempt ID, parent run, binary and policy version, process identity, timestamps, provider handle, ordered JSONL events, final message, safe diagnostic tail, usage where known and terminal result. Record any provider-reported outcome separately. A refusal before spawn still has a record. Optional subscribers can forward these events to the dashboard. |
| wait / stop | Waiting can time out without cancelling the job. Stop is repeatable and checks the exact attempt. A supervisor finalizes the record even if the model dies. After a crash, reconcile unfinished records with the OS. Unknown liveness forbids a duplicate start. Confirmed disappearance yields a lost result. Publish a single terminal marker atomically, with the native exit code, phase and a normalized result of success, failure, refusal, cancellation, timeout or loss. |
| resume | Make a linked attempt with a new ID, original workspace identity and validated session handle when supported. Return an explicit unsupported result otherwise. [Claude modes differ](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/coding_agent/providers/claude.ex#L48-L54). Never silently start a fresh context when resume was requested. |

**What stays outside.** The caller owns checkout, prompt assembly, skill selection, ticket claims, retries, automatic fallback, PR review and completion. A reusable admission policy can coordinate account health and quota. A single run enforces its own limits and reports evidence even when no policy service exists.

### Code cuts and script retirement sequence

1. [AgentRunner](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/agent_runner.ex#L22-L62) watches the lease, reads model labels and acquires the workspace. Keep those decisions in the ticket adapter. [Workflows](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/workflow_engine/host.ex#L23-L55) also looks up tickets and remains a client.
2. [SessionLifecycle](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/agent_runner/session_lifecycle.ex#L188-L202) uses a [small callback wrapper](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/packages/elixir/agent_runner/lib/aiur/agent_runner/session.ex). The [actual turn](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/coding_agent.ex#L362-L376) still accepts an issue. [Codex frames](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/codex/frames.ex#L54-L122) inject the tool catalog and ticket title. Pass selected tools and a display title explicitly. Keep [tracker-based continuation](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/agent_runner/turn_loop.ex#L449-L486) above the runner.
3. Test the ticketless [codex-agent.sh](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/exhibits/codex-agent.sh) case and replace [codex-run.sh](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/exhibits/codex-driver/codex-run.sh) behind the existing [launcher](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/exhibits/codex-launch.sh#L99-L109). Today the launcher can call a live unit a success without seeing a thread. The new path must distinguish both observations. Retain prompt assembly and workspace prep until separately replaced.
4. Cover Claude isolation and binary stability before retiring its wrappers. Check Codex app-server tools, live steering, interrupted turns and transcript continuity before switching managed workers. Success with plain Codex exec alone cannot establish parity.
5. Retire fleet-tick and unstick rules individually when scheduling and recovery replace them. Keep decision delivery, filing, host requests and OGM deploys outside the runner. Avoid turning the scripts into a second permanent implementation.

## Use Gas City as a testable reference

Start with the matching upstream contract. Reuse its executable and tests when possible. Write new implementation code only in Rust and TypeScript. Make every departure explicit and tie it to a real consumer or failure.

| Area | Use from upstream | Aiur decision |
| --- | --- | --- |
| Runtime | [Gas City v1.5.2](https://github.com/gastownhall/gascity/blob/v1.5.2/internal/runtime/runtime.go#L148-L189) separates runtime existence from agent liveness. Duplicate starts fail, stop is idempotent and startup has a deadline. | Implement those semantics. A separate [exec provider adapter](https://github.com/gastownhall/gascity/blob/v1.5.2/docs/reference/exec-session-provider.md#L5-L38) could let Gas City call the same runtime. [gc session new](https://github.com/gastownhall/gascity/blob/v1.5.2/cmd/gc/cmd_session.go#L159-L188) still resolves a city. |
| Conformance | Use [gc runtime conformance](https://github.com/gastownhall/gascity/blob/v1.5.2/cmd/gc/cmd_runtime_conformance.go#L16-L54) on a disposable adapter. [Transport tests](https://github.com/gastownhall/gascity/blob/v1.5.2/internal/runtime/REQUIREMENTS.md#L112-L118) have a narrower scope than the [worker tests](https://github.com/gastownhall/gascity/blob/v1.5.2/internal/worker/workertest/catalog.go#L9-L48). | Separately test real Codex and Claude readiness, interruption, resume, caps, logs and results. Treat adoption of the adapter as optional until a consumer wants it. |
| Recovery | The [stable restart tracker](https://github.com/gastownhall/gascity/blob/v1.5.2/cmd/gc/crash_tracker.go#L7-L69) counts starts per session in memory. [Upstream main](https://github.com/gastownhall/gascity/blob/576a36ba703e3e24f6a8857f62d18b06765e4558/docs/reference/exec-session-provider.md#L1199-L1250) adds fresh observations and exact-instance operations. | Keep uncertainty explicit. Add a bounded, persisted pause for repeated failures on one host, provider and account across tickets. Probe recovery once. Never switch providers without policy permission. |
| Ticket and workflow | [Beads ready and explain](https://github.com/gastownhall/beads/blob/864ab625312b60e3308df2fdece41b1e1db616cb/cmd/bd/ready.go#L603-L639) share filters. [Review iteration](https://github.com/gastownhall/gascity/blob/v1.5.2/docs/guides/understanding-formulas.md#L525-L535) differs from [transient retries](https://github.com/gastownhall/gascity/blob/v1.5.2/docs/guides/understanding-formulas.md#L616-L632). [The primitive test](https://github.com/gastownhall/gascity/blob/v1.5.2/engdocs/architecture/nine-concepts.md#L47-L69) asks what existing pieces can express. | Use one eligibility function and an atomic claim. Preserve GitHub as the ticket authority under [existing product decisions](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/docs/research/product-decisions.md#L47-L67). Keep project rules in versioned workflow packs. Avoid requiring a second writable tracker. |
| Landing | [Deduplicate repairs](https://github.com/gastownhall/gascity/blob/v1.5.2/cmd/gc/cmd_github.go#L264-L295) by repository, PR and head. [The upstream PR reconciler](https://github.com/gastownhall/gascity-packs/blob/003b0da0/gastown/commands/pr-merge-reconcile/run.sh#L637-L734) checks reachability and records proof before retrying closure. | Require the designated final PR, current review, target and required checks. Do not import direct-push assumptions or automate beyond the repo’s merge policy. Reuse [Aiur’s existing TypeScript policy](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/priv/workflow_engine/review_policy.mts#L118-L160). |

## Separate the ticket, the attempt and the PR

Current [transition rules](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/tracker/state_transitions.ex#L4-L67) contain 47 grouped rows. The review expanded their sets and removed duplicates. They allow 549 distinct combinations of source, destination and writer across 102 directed pairs and 33 writer tags. Eight tags may request `todo → in-progress`. The totals describe permissions. Observed transitions and process counts require runtime evidence.

### Transition permissions at the reviewed revision

The [transition list](transition-writers.tsv) preserves the writer names for all 102 allowed pairs. The table below gives the number of permitted writers for each pair. A blank cell means the rules list no permission. An absent label appears as `none`. Triage is a special destination. Holds and external changes fall outside this table.

| From ↓ / To → | none | todo | in-progress | rework | ci-wait | human-review | merging | error | done | cancelled | budget-exhausted | needs-triage |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| none |  | 9 | 3 | 4 | 2 | 1 | 1 | 1 | 5 | 3 | 1 |  |
| todo | 2 | 11 | 8 | 13 | 9 | 9 | 2 | 7 | 6 | 4 | 2 | 1 |
| in-progress |  | 11 | 8 | 14 | 10 | 10 | 2 | 7 | 6 | 4 | 2 | 1 |
| rework |  | 10 | 8 | 13 | 11 | 10 | 2 | 7 | 6 | 4 | 2 | 1 |
| ci-wait |  | 9 | 7 | 14 | 8 | 9 | 2 | 6 | 6 | 4 | 2 |  |
| human-review |  | 10 | 8 | 15 | 9 | 8 | 2 | 6 | 6 | 4 | 2 |  |
| merging |  | 8 | 5 | 9 | 5 | 6 | 2 | 3 | 5 | 4 | 2 |  |
| error |  | 12 | 7 | 14 | 8 | 8 | 2 | 6 | 6 | 4 | 2 |  |
| done |  | 1 | 1 | 1 |  |  |  |  | 6 | 3 | 2 |  |
| cancelled |  | 1 | 1 | 1 |  |  |  |  | 3 | 4 | 2 |  |
| budget-exhausted |  | 2 | 2 | 2 |  |  |  |  | 3 | 3 | 3 |  |

### Where an operator is needed today

[A lifetime dispatch latch](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/cli-operations.md#L81-L97) needs a named budget reset. A deliberately held queue needs release. A human-only decision needs an authorized answer. [AutoResume](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/orchestrator/auto_resume.ex#L1-L22) skips explicit operator pauses and exhausted latches but can retry certain errors. Timed holds may expire. [Spend exhaustion](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/orchestrator/spend_cap/store.ex#L214-L225) is a different durable stop. Generic error and human review labels alone cannot identify operator-only exits. A full runtime census of every exit remains unverified.

### Proposed disposition graph

| From | Event and next disposition | What the factory owns |
| --- | --- | --- |
| Open | Claim accepted → In progress<br>Explicit hold → Deferred<br>Required input missing → Blocked | Derive readiness from current dependencies and policy. A capacity shortage leaves eligible work open. |
| In progress | Retryable start failure → Open after backoff<br>Needs input → Blocked<br>Final verified delivery → Closed | Model turns can end. PR checks, review, merge and rework are separate evidence. Release the slot while waiting. Intermediate merges leave work active. |
| Blocked | Answer or blocker change → Open or In progress | Record who can unblock, how to observe it and when to recheck. Escalation never grants missing human approval. |
| Deferred | Expiry or explicit release → Open | Intentional pause. Keep indefinite holds visible and respect manual release requirements. |
| Closed | Authorized reopen → Open | Record distinct outcomes for delivery, cancellation or verified no-change. Cancellation can close any live ticket. Retrying cleanup never restarts the worker. |

Five dispositions are a starting vocabulary consistent with the product record. [Issue #8626 on status migration](https://github.com/aiur-team/aiur/issues/8626) allows a smaller set. Decide who owns the facts before settling the number of labels.

## Prioritize the failures that stop a fleet

These are proposed engineering priorities. The numbers refer to the [ten original candidates](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/aiur-research-brief-v2.md). Size estimates describe a first useful change. Small covers a local behavior, medium spans a component and an adapter, large spans several owners or a migration.

| Rank · original item | Evidence and current overlap | Smallest useful change and test |
| --- | --- | --- |
| 1 · item 1<br>Runner · Large | [Six hangs and five interrupted runs](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/nuc-findings/codex-driver-runs.md#L37-L43). The [consumer example](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/packages/elixir/run_consumer/lib/run_consumer.ex#L5-L16) takes a ticket and an injected backend. | Return a durable result under caller loss, zero events and a mid-turn kill. Test direct and ticketed clients outside the checkout. |
| 2 · item 2<br>Backend health · Medium | [Correlated startup failures](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/aiur-experience-brief.md) looked like no demand. [Open PR #9054 adds diagnostics](https://github.com/aiur-team/aiur/pull/9054). [Rate-limit fallback](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/orchestrator/rate_limit_fallback_transition.ex) is narrower. | Group matching start failures. Verify one pause and alert, no ticket penalty, one recovery probe and a healthy account still available. |
| 3 · item 4<br>Host admission · Large | [PR #8781 lowered worker priority](https://github.com/aiur-team/aiur/pull/8781). [Issue #2564 covers host oversubscription](https://github.com/aiur-team/aiur/issues/2564). The host report also noted restart containment problems. | Prove limits survive caller death and adoption. Reject a duplicate launch and surface unknown host pressure. Preserve cached status under load. |
| 4 · item 3<br>Ticket recovery · Large | [PR #8421 already added the ledger](https://github.com/aiur-team/aiur/pull/8421). [Post-merge review nudges](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/nuc-findings/incidents.md#L49-L67) generated 460 log lines on 65 tickets. [PR #8635 handles final merge](https://github.com/aiur-team/aiur/pull/8635). | Replay merged, intermediate, blocked, and abandoned cases through one decision function. An input gap must never become a guess. |
| 5 · item 6<br>Landing · Large | [PR #9056 on main verdicts](https://github.com/aiur-team/aiur/pull/9056) and [PR #9055 on fixer evidence](https://github.com/aiur-team/aiur/pull/9055) are open. [PR #9046 handles configured overlap](https://github.com/aiur-team/aiur/pull/9046). [Issue #9049 asks for a PR cap](https://github.com/aiur-team/aiur/issues/9049). | First keep pending distinct from green. Stop new admissions while allowing existing repairs. One repair per head. Test repeated and reordered CI events before considering batching. |
| 6 · item 10<br>Usage · Medium | [One gate permits unknowns](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/coding_agent/usage_floor_gate.ex#L153-L159). [PR #9054 covers the probe directory](https://github.com/aiur-team/aiur/pull/9054). Cross-host identity remains [unverified](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/provider_meters/host_snapshot.ex#L12-L29). | Show account, freshness, reset and explicit stale policy. Test two hosts, same account, one stale reading, followed by a quota reset. |
| 7 · item 5<br>Release · Medium | [Development rebuilds have rollback](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/cli-operations.md#L193-L201). The running and staged builds differed. | Compare running, staged and requested versions. In a disposable test, detect a crash loop after startup and restore a known good release. |
| 8 · item 7<br>Delivery · Medium | [PR #9047 persists cross-host rework](https://github.com/aiur-team/aiur/pull/9047). [Multi-question answers exist](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/commands/cli_answers.ex#L1-L9). End-to-end delivery while waiting is unproven. | Persist a reply against a specific request. Test a stopped worker, duplicate send and reconnect. Record accepted and consumed independently. |
| 9 · item 8<br>Waits · Small | [365 scripts classified as waiters](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/executor-scripts-themes.md#L36-L46), including 216 checking an exit marker. [Internal subscriptions exist](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/cli-decisions.md#L183-L190). | Start with a reconnectable wait on one run. Verify a client timeout leaves the job running. Defer generic external watchers. |
| 10 · item 9<br>Host operations · Medium | [Typed workflow operations exist](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/workflow_engine/host.ex#L23-L55). The host study used [a separate broker](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/exhibits/mock-broker.py). | Try one opt-in, registered OGM operation. Reject unknown action types, deduplicate repeated requests and return a result to the right attempt. |

The ranking prioritizes restoring fleet operation. For OGM throughput alone, move main health ahead of scheduling work. No live deployment was inspected. Use historical incidents as replay cases. Verify which defects still reproduce.

## One component map, 12 groups

All 67 [registry IDs](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components.json) have one primary home. The [review](https://github.com/aiur-team/aiur/blob/9ebb7c9c08d872c27281db10d98caa0212d76210/docs/research/2026-12-15-component-library-review.md) actually names 39 rows and six implied capabilities. Each appears once under the [12 proposal groups](https://github.com/aiur-team/aiur/blob/9ebb7c9c08d872c27281db10d98caa0212d76210/docs/research/artifacts/2026-12-07-aiur-replaceable-core.md). The 54 rows in the map describe responsibilities for discussion. They do not imply 54 packages. “Split” means separate ownership. “Build” proposes a missing boundary. “Keep” leaves ownership in place.

See [the 54 responsibilities and their proposed boundaries](responsibilities.md) and [the registry of 67 manifests](registry.md). The initial map left all decisions pending.

“No dedicated ID” means an inferred responsibility or a slice of another ID. Each ID links to the source manifest. 50 declare in-app, 12 package, 4 client and 1 repository. Of the 67, 42 have a wildcard facade. Neither package type nor wildcard is proof of independent installation.

## What would convince us?

Try a direct prompt first, then the same prompt from a TypeScript caller. Exercise a fake provider, Codex and Claude without the factory. Compare direct CLI, runner and the existing Aiur path on matched work with the same model, effort, machine, workspace and permissions. Reuse identical inputs in isolated replays. For live work assign each ticket to exactly one path.

Measure time to first output, missing terminal results, duplicate launches, recovery after a crash and minutes of operator work. For tickets, measure creation to verified final merge, hung tickets and inactive hours separately from intentional waits. Keep open tickets in the denominator. [The existing measurement](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/priv/experiments/ticket_flow.mts#L164-L182) depends on active labels, so a status migration can change who gets counted. Record meaningful progress independently of label churn.

Test Aiur on its own work before OGM. Compare decisions from recorded facts. The [current CI poll path can retarget PRs](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/docs/plans/2026-12-08-8626-lifecycle-phase-from-github-facts.md#L68-L82). Avoid using it as a read-only observer. Roll back by returning new attempts to the old owner and reconciling existing attempts first. Delete obsolete paths when the new behavior is proven.

**Draft work items for discussion**

### Build a ticket-free runner with durable completion

**Related work.** [Issue #8295 makes the Executor optional](https://github.com/aiur-team/aiur/issues/8295). [Issue #4106 handles briefing an existing agent](https://github.com/aiur-team/aiur/issues/4106). Neither defines this complete contract. No exact open duplicate surfaced in the scoped search.

**Accept when** an installed package runs a prompt without a project or GitHub, survives caller loss, records startup and terminal failures, supports bounded waits and yields the same record through the ticket adapter. Show fake and real provider cases. Preserve existing CLI behavior.

### Pause a failing backend across tickets and preserve healthy work

**Related work.** Follow [PR #9054 on startup diagnostics](https://github.com/aiur-team/aiur/pull/9054) and [issue #2945 on capacity versus worker failure](https://github.com/aiur-team/aiur/issues/2945).

**Accept when** repeated matching startup failures on one account yield a single alert and a bounded pause. Healthy routes keep running. Tickets retain their retry budget. Restarting the caller cannot clear the pause. An explicitly authorized fallback or one successful probe restores progress.

### Extend the existing lifecycle and landing work

Use [issue #8626 on lifecycle reduction](https://github.com/aiur-team/aiur/issues/8626) and [issue #9049 on intake limits](https://github.com/aiur-team/aiur/issues/9049) instead of parallel epics. Replay the budget hold from [PR #8868](https://github.com/aiur-team/aiur/pull/8868), a stale lease, a lost launch acknowledgement, a merged intermediate PR, pending required CI and a verified final merge. Assert zero unintended writes on replay, at most one authorized action per revision and a visible exit condition for every wait.

### Make architecture checks reusable by the factory

Extend the existing checks after inventorying each consumer’s policies. Test a clean new project, legacy Aiur and OGM. The same patch should produce the same findings locally, under an agent and in CI. A file split earns zero credit, a second writer fails and an acceptable new feature remains possible. Measure review latency and false positives before enforcement. No exact open duplicate surfaced in a search for architecture checks, dependency cycles, component boundaries, code growth and duplicate code.

## Scope and sources

Read-only review of [Aiur f27f959](https://github.com/aiur-team/aiur/tree/f27f959aa6d18894c2b08488230acee507684794), [the component review](https://github.com/aiur-team/aiur/pull/9057), [the simplification handoff](https://github.com/aiur-team/aiur/pull/9058), [host research at 24f6d0d](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/README.md), [November boundaries](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/docs/research/2026-11-29-module-boundaries.md), [MP-R1](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/docs/research/aiur-mobile-and-platform/bucket-1-refactor/MP-R1/migration-plan.md), [the retrospective](https://github.com/aiur-team/aiur/blob/0813866330ea66b091b326d38f9874ee73486488/docs/research/2026-12-03-aiur-retrospective/synthesis.md), [the earlier rewrite assessment](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-11-29-cycle-time/deep/24-aiur-rewrite-question.md), and [Gas City v1.5.2](https://github.com/gastownhall/gascity/blob/v1.5.2/engdocs/architecture/nine-concepts.md). Upstream main examples are marked separately. The review used the [Dec 15 artifact inventory](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/artifact-locations.md) and its exports. The review could not establish whether the source artifacts had newer versions. Repository and evidence review only. No daemon, provider, consumer installation, live performance or conformance tests were run. No issues, commits or approvals were submitted.
