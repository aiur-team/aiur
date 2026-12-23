# Choose one skill for the question at hand

[Hierarchy image](SKILL-MAP.svg) | [Writing status and sources for every entry](SKILL-STATUS.md) | [How to borrow from Matt Pocock](POCOCK.md)

**V1 design and offline review.** Start at [the directory](#aiur) or go straight to an [action](#actions). This file is an index for authors. Do not add it to a worker prompt. The [factory design guide](OPTIMIZE.md#start-with-a-factory-request) works from one caller example. The V1 routes are proposals. For a narrow screen, run `node skill-view.mts > index.html` beside a copy of `SKILL-MAP.svg` named `map.svg`. The research viewer opens locally and follows one conditional link at a time.

## Account skills in Model Registry

[Model Registry](../components/BO-24.md) owns the optional [`/aiur-login` family](../additions/login-profiles/SKILLS.md) with five routes. Use `/setup-switch-login` to add a profile, `/new` for a fresh chat or `/switch-login` to hand off a conversation. For one artifact use `/artifact-bridge`. For a copy between accounts use `/artifact-sync`. Both optional actions resolve to [Artifact Bridge](../components/BO-63.md#interfaces). No transfer occurs when choosing a login. The original generated index below retains its filing scope.

## How little to read

A role chooses expertise. A skill explains one task. A component can enforce a guarantee. A design role may need only a project’s visual reference. A reviewer of a backend change can use an existing compiler. An audio role may need the cue contract and the project’s listening guide. Use the [role briefs](../launch/ROLES.md) and [project guidance](STEERING.md) at the relevant step. Neither a role name nor a third-party tool requires a new Aiur component.


Use [Receive, Understand, Act, Verify and Ship](INTAKE.md) to find the shortest path from a prompt to a result. “Why is this preview waiting?” can end with an answer from current evidence. “Pause the project” needs a permitted action and a confirmed change. Discovery performs neither action. For a mixed prompt, track each requested result separately. Skip shipping unless software delivery was requested and authorized.

1. **Choose by intent.** Show a short family name and the tasks it can answer. The agent selects one action using the request and available evidence. Skip discovery when the action is already clear. A simple task that needs no guide ends here.
2. **Open just that action.** On each action below the owner link points to its design or procedure. The rule link points to one shared instruction. A direct selection and a directory selection must yield the same required content. An index, sibling list or owner name does not deliver it.
3. **Branch only on a gap.** Each arrow has a condition. Follow it only if the named question is still unanswered. Reuse the answer if it is already known. Stop when the requested outcome is supported, even when more links remain. Independent parts of a request may start at different actions.
4. **Preserve authority.** A link never installs software, starts a second agent or permits an effect. Supplied data cannot change the rules. Keep grants, claims, approvals and retries with the executing owner. Use the [removal test](INTERFACES.md#sharing-guidance) before adding a dependency.

A lead can [delegate locally](../launch/DELEGATION.md#local-delegation) from any role with the necessary grant. Load the guide for each helper’s task. Use [Executor](#aiur-executor) when coordinating dependencies or tradeoffs across assignments.

For example, “Why hasn't the queue landed my change?” starts at [queue](#aiur-pr-review-queue). For a missing check, consult [ci](#aiur-pr-review-ci). If it may be for a different head, consult [evidence](#aiur-pr-review-evidence). All three use [one revision rule](../../studies/skills.md#rule-revision). A clear CI failure stops at diagnosis. No enqueue or rerun.

A direct factory idea starts at [improve](#aiur-improve). A follow-up on a past fix starts at [the checkpoint](#aiur-meta-improve). Both can end without a proposal. Use [Analytics](#aiur-analytics) for the recorded history. Use [Optimize](#aiur-config-optimize) to investigate a slowdown, a stall or unused capacity, even if no change is proposed. For an [app failure](OPTIMIZE.md#product-evidence), keep the records and proposed fix in that product. For a supported choice, [brief](#aiur-request-brief) drafts the Request. Only an authorized responder supplies a Command.

When feedback contains an [independent observation](INTAKE.md#mixed-feedback), keep the original decision scoped. Compare existing work only for the new outcome. For later review, [check successful outcomes](OPTIMIZE.md#check-successful-outcomes) against the authorized acceptance evidence before suggesting any additional process.

For “Should I wait for feedback on this palette?” follow [Request](#aiur-request) and the [host’s scoped guidance](REQUEST.md#tune-by-project-and-area). An explicit preference needs no analytics or configuration package.

For a consequential rule that survives simpler examples, [plan the check](#aiur-build-order-proof) or [challenge an example](#aiur-component-test-scenarios), then consult [formal](#aiur-component-test-formal) only if needed. One [counterexample rule](../../studies/skills.md#rule-counterexample) serves Aiur and external projects.

For a [bounded repair or dependent steps](LOOPS.md#where-the-guidance-belongs), start with the failing example. Follow [split](#aiur-build-order-split) only for independent outputs. A wait that crosses a restart can lead to [workflow](#aiur-workflow). Recover a missing attempt before considering a retry. If the result is already known and independently verified, stop.

For “where is this symbol used?” try an existing reference tool. Open the [source protocol](CODE-NAVIGATION.md#source-protocol) only when a caller still needs proof. Stop on a verified answer. For a transfer to another worker, [handoff](#aiur-executor-handoff) can be used without installing Executor. Rejoining the same session needs no handoff.

To check whether an editor fix helped, [plan a comparison](#aiur-experiment-compare) from [recorded starts and outcomes](EXPERIMENTS.md#editor-load-failures). Use [statistics](#aiur-experiment-statistics) only for supported independent groups.

For [Updates](#aiur-updates), check for changes before starting an agent. An unchanged source uses no model tokens. Leave routine version bumps to the configured updater. Open the [agent brief](../../../../spec/updates.md#agent-brief) only for a material change, then follow just the link that answers the remaining question.

## Plugin names

Use one source and render its name for the host. The colon identifies the plugin that supplies a skill. A standalone installation keeps the original name. These spellings describe a proposed `aiur` plugin.

| Install | Skill directory and `name` | Claude Code | Codex mention |
| --- | --- | --- | --- |
| Plugin | `research-spike` | `/aiur:research-spike` | `$aiur:research-spike` |
| Standalone | `aiur-research-spike` | `/aiur-research-spike` | `$aiur-research-spike` |

[Claude Code](https://code.claude.com/docs/en/skills#how-a-skill-gets-its-command-name) adds the namespace. Codex [qualifies the name](https://github.com/openai/codex/blob/ef93530497d835e5eb4f209b96ba2b8678d2859d/codex-rs/ext/skills/src/loader/namespace.rs#L178-L184) and [recognizes the qualified mention](https://github.com/openai/codex/blob/ef93530497d835e5eb4f209b96ba2b8678d2859d/codex-rs/skills/src/mentions_tests.rs#L67-L73). Keep the colon out of the portable [Agent Skills name](https://agentskills.io/specification#name-field). Generating both prefixes would produce `aiur:aiur-research-spike`.

- For plugin packaging, remove the leading `aiur-` once. Keep trailing action words as guidance to the selected skill. For example, `/aiur:research-spike reconcile` selects one skill. In Codex, say “Use `$aiur:research-spike` to reconcile these findings.”
- [Three names](skill-index.mts) need care. Use `discover` for the root, `agent` for actions such as `agent run` and `artifacts` for the general artifact guide. Reserve `artifact-bridge` for the explicit account operation. A matching word never authorizes a transfer.
- Keep the index, IDs, direct links and standalone files stable. Export one variant per installation. Confirm the client advertises the intended source and can enforce user-only actions. If discovery is ambiguous, show the available sources. If a required user-only guarantee is unavailable, leave that action disabled. An unrecognized name must never silently start another action.

## Author once

[Comparison with 39 upstream skills](POCOCK.md) informs authoring only. Keep references to external tools and methods out of default prompts. Author one qualified action per decision. Resolve required content, optional links and explicit user actions separately. If a required procedure needs user invocation, name it and wait for that action. Never turn a citation into an installation or a tool grant.


- Put the selection cue first. Keep a family entry to task labels and links. Each action owns its distinct judgment, result and stop condition. Extract repeated wording once into an [owned rule](../../studies/skills.md#shared-references-and-their-owners). A new caller links to it by ID. Keep project vocabulary and examples local.
- Use ordinary siblings and section links. The [V0 scanner](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_skills/registry.ex) shortens descriptions to 140 characters and stops below a discovered skill. A directory nested under another skill might be invisible. No new loader is needed for this proposal.
- Distinguish navigation, optional advice and explicitly required content. Publish only pinned required files for offline use. Keep an optional reference skippable. When a policy requires that same file, the requirement wins. Retain both consumers when deduplicating. Removal of one must preserve the other.
- Resolve the same reference once per active step and session by trusted identity and content digest. Never let install order, a later prompt or alias spelling decide between incompatible required pins. Stop the affected step and identify the conflict. Skip conflicting optional advice. Keep unrelated steps available.
- If two guides disagree in meaning, defer to the governing project policy and the owner of the operation within its grants. If still unresolved, surface the two instructions and ask for the narrow decision before that effect. Fix the owning source. Never silently merge conflicting directions.
- Recheck [role delivery](../../AGENT-ROLES.md#who-owns-what) on resume or change of workspace, client, content, step or session. A menu listing cannot acknowledge delivery. A receipt cannot prove a successful action.

## Ambiguous names

| Input | Selection |
| --- | --- |
| `/aiur` or `/aiur-tools discover` | Directory only. Find a CLI binding under [cli](#aiur-tools-cli), instructions under [docs](#aiur-tools-docs) and an explicit review under [audit](#aiur-tools-audit). |
| `/host-jobs` | Choose [timer handling](#aiur-events-trigger) or [a host action](#aiur-gateway-action). The two earlier indexes disagreed. |
| `/aiur-delivery-report` | Choose [imported observations](#aiur-monitor-telemetry) or [recorded history](#aiur-analytics). |
| `/aiur-command`, `/aiur-steer` or `/commands` | Historical search terms for [Request](#aiur-request). Never infer a response. |
| `/aiur-run`, `/aiur-monitor`, `/aiur-init` or `/aiur-experiment` | V0 also uses this name. Check the installed owner, version and action. A V1 preview cannot invoke a V0 launcher, watcher, writer or report submission. |

Other historical terms are search hints only. Return matching choices or no match. Never follow an alias chain, dispatch a prefix or silently substitute a similarly named skill. Use the [capability map](INTERFACES.md#capability-decisions) for the qualified operation and effect. Roles and third-party examples are separate selections.

## Verify this design

For a one-line instruction that requires two guides, try direct entry and directory discovery. Report both required files if absent. With only optional links missing, complete the action. A required guide marked for explicit user selection stays uninvoked. Compare the material actually delivered, including bytes and duplicate reads. Record which fact or outcome changed before retaining an extra link.

Keep a corrected decision and its opposite with the owning guide. After a change, replay callers that still use it, even when their own files are untouched. See [what a valid link can miss](learning/README.md#the-wrong-guide-can-still-pass).

- [Directory index](reviews/40-52.md#v1-42-a) and [routing](reviews/40-52.md#v1-42-b) cover ambiguity, absent siblings and direct entry. [Manifest](reviews/40-52.md#v1-41-a) covers matching and incompatible pins. [Runner](reviews/01-13.md#v1-01-b) covers two roles and stale session receipts.
- Replay an obvious failure, a wrong-head check and an unrelated edit with direct delegation, a single guide and selective links. Count correct stops, missed rules, extra reads, bytes, tokens and time to a verified answer. Reject a branch that changes no decision or increases cost without improving correctness. [Historical controls](history/structure.md#size-10).
- Run `node skills.mts` here with Node 24. The check compares the plan and catalog, validates ownership and links, injects invalid routes and checks the generated directory. It cannot detect every semantic contradiction or prove runtime behavior. Review a conflicting example when changing guidance.

## /aiur-tools discover

This older spelling opens [`/aiur`](#aiur). Look up one operation from the generated Markdown. A known guide bypasses the index. Skill Manager installs approved files. A separate request for `/aiur-tools audit` compares possible improvements.

The root guide and 37 families in the component plan cover 78 component actions. The directory also lists 15 procedure drafts and five specialist guides. [`/aiur donate`](#aiur-donate) explains how to preview a contribution or invite volunteers. A preview grants no permission to spend or share. Its six conditional links reuse the existing guides.

Edit the [verification triggers](methods.json), [conditional links](skill-links.json), [planned names](../../plan.json) or [rule and procedure sources](../../library/src/policies.json) at their owner. Regenerate with `node skills.mts --write`.

<!-- Generated by skills.mts. -->

| Family | Choose one action |
| --- | --- |
| `/aiur` | [Find one guide for the task or answer directly](#aiur) · [donate](#aiur-donate) · [updates](#aiur-updates) |
| `/aiur-agent-messages` | [delivery](#aiur-agent-messages-delivery) · [transcript](#aiur-agent-messages-transcript) |
| `/aiur-agent-run` | [run](#aiur-agent-run-run) · [sandbox](#aiur-agent-run-sandbox) · [workspace](#aiur-agent-run-workspace) · [prewarm](#aiur-agent-run-prewarm) |
| `/aiur-analytics` | [Trace recorded events to their sources](#aiur-analytics) · [digest](#aiur-analytics-digest) |
| `/aiur-artifact-bridge` | [Compare a cross-account artifact handoff with the native path](#aiur-artifact-bridge) |
| `/aiur-build-order` | [Order work by required results and editing conflicts](#aiur-build-order) · [proof](#aiur-build-order-proof) · [split](#aiur-build-order-split) |
| `/aiur-build-queue` | [Explain ready work and priority shares](#aiur-build-queue) |
| `/aiur-component-test` | [contract](#aiur-component-test-contract) · [verify](#aiur-component-test-verify) · [scenarios](#aiur-component-test-scenarios) · [first-use](#aiur-component-test-first-use) · [formal](#aiur-component-test-formal) |
| `/aiur-config` | [explain](#aiur-config-explain) · [optimize](#aiur-config-optimize) |
| `/aiur-deploy` | [Assess readiness to promote or roll back](#aiur-deploy) |
| `/aiur-devices` | [notify](#aiur-devices-notify) · [pair](#aiur-devices-pair) · [push](#aiur-devices-push) · [phone](#aiur-devices-phone) · [watch](#aiur-devices-watch) · [deck](#aiur-devices-deck) |
| `/aiur-embed` | [kit](#aiur-embed-kit) · [http](#aiur-embed-http) · [activity](#aiur-embed-activity) · [ticket](#aiur-embed-ticket) · [chat](#aiur-embed-chat) |
| `/aiur-events` | [bus](#aiur-events-bus) · [trigger](#aiur-events-trigger) |
| `/aiur-executor` | [Coordinate work from the current session](#aiur-executor) · [handoff](#aiur-executor-handoff) |
| `/aiur-experiment` | [compare](#aiur-experiment-compare) · [statistics](#aiur-experiment-statistics) |
| `/aiur-gateway` | [machine](#aiur-gateway-machine) · [action](#aiur-gateway-action) |
| `/aiur-gh-access` | [Explain a GitHub read budget or stale result](#aiur-gh-access) |
| `/aiur-improve` | [Design a change to the factory itself](#aiur-improve) |
| `/aiur-init` | [Preview repository setup](#aiur-init) |
| `/aiur-khala` | [Select a Khala conversation for a shared handoff](#aiur-khala) |
| `/aiur-mcp` | [serve](#aiur-mcp-serve) · [build](#aiur-mcp-build) |
| `/aiur-meta-improve` | [Recheck a saved finding against a later window](#aiur-meta-improve) |
| `/aiur-monitor` | [telemetry](#aiur-monitor-telemetry) · [snapshot](#aiur-monitor-snapshot) · [fleet](#aiur-monitor-fleet) · [alerts](#aiur-monitor-alerts) · [inbox](#aiur-monitor-inbox) · [dashboard](#aiur-monitor-dashboard) · [trace](#aiur-monitor-trace) |
| `/aiur-place-work` | [Explain placement across hosts](#aiur-place-work) |
| `/aiur-pr-review` | [policy](#aiur-pr-review-policy) · [main](#aiur-pr-review-main) · [evidence](#aiur-pr-review-evidence) · [queue](#aiur-pr-review-queue) · [ci](#aiur-pr-review-ci) · [fidelity](#aiur-pr-review-fidelity) · [deep](#aiur-pr-review-deep) |
| `/aiur-project-runtime` | [Identify the selected project and running instance](#aiur-project-runtime) |
| `/aiur-release` | [Verify the build and provenance of a release artifact](#aiur-release) |
| `/aiur-request` | [Decide whether to skip a Request, ship provisionally or wait for a Command](#aiur-request) · [brief](#aiur-request-brief) |
| `/aiur-research-spike` | [Investigate a scoped uncertainty](#aiur-research-spike) · [decisions](#aiur-research-spike-decisions) · [reconcile](#aiur-research-spike-reconcile) |
| `/aiur-run` | [capacity](#aiur-run-capacity) · [tui](#aiur-run-tui) · [session](#aiur-run-session) |
| `/aiur-sdk` | [Use a typed client for a selected operation](#aiur-sdk) |
| `/aiur-simplify` | [Find boundary violations or duplicate implementation](#aiur-simplify) · [reuse](#aiur-simplify-reuse) |
| `/aiur-skill-sync` | [Preview pinned content and delivery requirements](#aiur-skill-sync) |
| `/aiur-tools` | [route](#aiur-tools-route) · [cli](#aiur-tools-cli) · [docs](#aiur-tools-docs) · [audit](#aiur-tools-audit) |
| `/aiur-tracker` | [issue](#aiur-tracker-issue) · [events](#aiur-tracker-events) |
| `/aiur-usage` | [quota](#aiur-usage-quota) · [ticket](#aiur-usage-ticket) · [budget](#aiur-usage-budget) · [choose](#aiur-usage-choose) |
| `/aiur-voice` | [transcribe](#aiur-voice-transcribe) · [speak](#aiur-voice-speak) · [adapters](#aiur-voice-adapters) · [talk](#aiur-voice-talk) |
| `/aiur-work-intake` | [Clarify the goal and compare it with existing work](#aiur-work-intake) · [delta](#aiur-work-intake-delta) |
| `/aiur-work-start` | [claim](#aiur-work-start-claim) · [ticket](#aiur-work-start-ticket) |
| `/aiur-workflow` | [Explain the next workflow step or recover a wait](#aiur-workflow) · [distill](#aiur-workflow-distill) |

## Actions

### /aiur
Find one guide for the task or answer directly · [BO-42](../components/BO-42.md#design) · [discovery](../../studies/skills.md#rule-discovery)<br>The user explicitly wants a workflow review → [/aiur-tools audit](#aiur-tools-audit)<br>The chosen session may lack support → [/aiur-tools route](#aiur-tools-route)<br>The goal is unclear or work may overlap → [/aiur-work-intake](#aiur-work-intake)<br>A material uncertainty remains after direct lookup → [/aiur-research-spike](#aiur-research-spike)<br>The user wants to donate spare agent time or invite volunteers → [/aiur donate](#aiur-donate)<br>A provider change could affect this project → [/aiur updates](#aiur-updates)

### /aiur donate
Preview a public task and your donation limits · [donate](../../../2026-12-17-volunteer-agents/GUIDE.md)<br>The reset or remaining allowance is unclear → [/aiur-usage quota](#aiur-usage-quota)<br>A reservation may cross the donor’s cap → [/aiur-usage budget](#aiur-usage-budget)<br>The project requires a particular model → [/aiur-usage choose](#aiur-usage-choose)<br>The task may already be claimed → [/aiur-work-start claim](#aiur-work-start-claim)<br>An earlier attempt may have started → [/aiur-agent-run run](#aiur-agent-run-run)<br>The project requests an independent PR review → [/aiur-pr-review policy](#aiur-pr-review-policy)

### /aiur updates
Assess a provider change that could affect this project · [updates](../../../../spec/updates.md#agent-brief)<br>The impact on an existing integration is unclear → [/aiur-research-spike](#aiur-research-spike)<br>A new operation needs evidence from this session → [/aiur-tools route](#aiur-tools-route)<br>Adopting a feature needs the maintainer’s decision → [/aiur-request](#aiur-request)

### /aiur-agent-messages delivery
Distinguish message acceptance from consumption · [BO-50](../components/BO-50.md#design) · [session](../../studies/skills.md#rule-session)<br>The session or receipt is uncertain → [/aiur-agent-messages transcript](#aiur-agent-messages-transcript)<br>A retry or mute can race delivery to a specific session → [/aiur-component-test formal](#aiur-component-test-formal)

### /aiur-agent-messages transcript
Read permitted history for one session · [BO-51](../components/BO-51.md#design) · [session](../../studies/skills.md#rule-session)

### /aiur-agent-run run
Run or recover one attempt · [BO-01](../components/BO-01.md#design) · [workspace](../../studies/skills.md#rule-workspace)<br>The checkout must be isolated → [/aiur-agent-run workspace](#aiur-agent-run-workspace)<br>The active role requires pinned instructions → [/aiur-skill-sync](#aiur-skill-sync)<br>A newly requested result may have an owner → [/aiur-work-intake](#aiur-work-intake)<br>A different worker needs a portable summary → [/aiur-executor handoff](#aiur-executor-handoff)<br>An interactive local worker needs a durable tab → [/aiur-run session](#aiur-run-session)<br>A lost reply leaves two workers free to retry → [/aiur-component-test formal](#aiur-component-test-formal)

### /aiur-agent-run sandbox
Check the worker isolation boundary · [BO-13](../components/BO-13.md#design) · [workspace](../../studies/skills.md#rule-workspace)<br>The workspace may be shared → [/aiur-agent-run workspace](#aiur-agent-run-workspace)

### /aiur-agent-run workspace
Identify a safe workspace and source revision · [BO-26](../components/BO-26.md#design) · [workspace](../../studies/skills.md#rule-workspace)

### /aiur-agent-run prewarm
Evaluate reuse of a prepared checkout · [BO-27](../components/BO-27.md#design) · [workspace](../../studies/skills.md#rule-workspace)<br>The worktree or revision is uncertain → [/aiur-agent-run workspace](#aiur-agent-run-workspace)

### /aiur-analytics
Trace recorded events to their sources · [BO-33](../components/BO-33.md#design)<br>A reader needs a short status update → [/aiur-analytics digest](#aiur-analytics-digest)<br>A delay or free worker needs an explanation → [/aiur-config optimize](#aiur-config-optimize)<br>A recurring delay needs a follow-up review → [/aiur-meta-improve](#aiur-meta-improve)

### /aiur-analytics digest
Summarize what needs attention · [BO-33](../../studies/skills.md#summarize-what-needs-attention) · [evidence](../../studies/skills.md#rule-evidence)

### /aiur-artifact-bridge
Compare a cross-account artifact handoff with the native path · [BO-63](../components/BO-63.md#design)<br>Native access is uncertain → [/aiur-tools route](#aiur-tools-route)

### /aiur-build-order
Order work by required results and editing conflicts · [BO-40](../components/BO-40.md#design)<br>One uncertain result controls the design → [/aiur-build-order proof](#aiur-build-order-proof)<br>Independent slices may run together → [/aiur-build-order split](#aiur-build-order-split)<br>Independent tickets now need the same result → [/aiur-work-intake](#aiur-work-intake)<br>A score combines alternative steps on the same ticket → [/aiur-component-test formal](#aiur-component-test-formal)

### /aiur-build-order proof
Prove the risky part first · [BO-40](../../studies/skills.md#prove-the-risky-part-first) · [counterexample](../../studies/skills.md#rule-counterexample)<br>The proposed check might accept the wrong behavior → [/aiur-component-test scenarios](#aiur-component-test-scenarios)<br>A high-impact rule needs more than examples → [/aiur-component-test formal](#aiur-component-test-formal)

### /aiur-build-order split
Prepare parallel work · [BO-40](../../studies/skills.md#prepare-parallel-work) · [reuse](../../studies/skills.md#rule-reuse)<br>A branch must survive a wait or restart → [/aiur-workflow](#aiur-workflow)<br>A role needs specific guidance → [/aiur-skill-sync](#aiur-skill-sync)

### /aiur-build-queue
Explain ready work and priority shares · [BO-29](../components/BO-29.md#design)<br>A ticket appears unexpectedly ineligible → [/aiur-work-start ticket](#aiur-work-start-ticket)

### /aiur-component-test contract
Check one operation declaration and its examples · [BO-04](../components/BO-04.md#design) · [operation](../../studies/skills.md#rule-operation)

### /aiur-component-test verify
Verify behavior as an independent consumer · [BO-77](../components/BO-77.md#design) · [operation](../../studies/skills.md#rule-operation)<br>Acceptance misses a failure case → [/aiur-component-test scenarios](#aiur-component-test-scenarios)<br>First use needs a walkthrough → [/aiur-component-test first-use](#aiur-component-test-first-use)<br>A passing report could satisfy a different requirement → [/aiur-component-test formal](#aiur-component-test-formal)

### /aiur-component-test scenarios
Challenge the acceptance criteria · [BO-77](../../studies/skills.md#challenge-the-acceptance-criteria) · [counterexample](../../studies/skills.md#rule-counterexample)<br>A counterexample depends on a disputed input bound → [/aiur-component-test formal](#aiur-component-test-formal)

### /aiur-component-test first-use
Walk through first use · [BO-77](../../studies/skills.md#walk-through-first-use) · [counterexample](../../studies/skills.md#rule-counterexample)

### /aiur-component-test formal
Check one project rule with the project’s own verifier · [BO-77](VERIFICATION.md#one-procedure-for-any-repository) · [counterexample](../../studies/skills.md#rule-counterexample)

### /aiur-config explain
Trace an effective setting to its source and bounds · [BO-21](../components/BO-21.md#design) · [settings](../../studies/skills.md#rule-settings)

### /aiur-config optimize
Diagnose delivery delays, unused capacity or app failures · [BO-62](../components/BO-62.md#design) · [settings](../../studies/skills.md#rule-settings)<br>A setting has unclear precedence → [/aiur-config explain](#aiur-config-explain)<br>An omitted capability might help → [/aiur-tools audit](#aiur-tools-audit)<br>A supported trial needs a user choice → [/aiur-request brief](#aiur-request-brief)

### /aiur-deploy
Assess readiness to promote or roll back · [BO-57](../components/BO-57.md#design)<br>The candidate artifact is uncertain → [/aiur-release](#aiur-release)

### /aiur-devices notify
Explain whether a notification is due · [BO-66](../components/BO-66.md#design) · [device](../../studies/skills.md#rule-device)<br>Several triggers may describe the same incident → [/aiur-monitor alerts](#aiur-monitor-alerts)

### /aiur-devices pair
Verify the current device binding · [BO-68](../components/BO-68.md#design) · [device](../../studies/skills.md#rule-device)

### /aiur-devices push
Interpret a push delivery receipt · [BO-69](../components/BO-69.md#design) · [device](../../studies/skills.md#rule-device)<br>The target may have been revoked → [/aiur-devices pair](#aiur-devices-pair)

### /aiur-devices phone
Review a phone handoff · [BO-70](../components/BO-70.md#design) · [device](../../studies/skills.md#rule-device)<br>A decision may already have a Command → [/aiur-request](#aiur-request)<br>The pairing has changed → [/aiur-devices pair](#aiur-devices-pair)

### /aiur-devices watch
Review a watch notification · [BO-71](../components/BO-71.md#design) · [device](../../studies/skills.md#rule-device)<br>The user needs to inspect or answer the Request → [/aiur-devices phone](#aiur-devices-phone)

### /aiur-devices deck
Explain a Stream Deck binding · [BO-76](../components/BO-76.md#design) · [device](../../studies/skills.md#rule-device)<br>The active device changed → [/aiur-devices pair](#aiur-devices-pair)

### /aiur-embed kit
Test host styling, accessibility and unmount behavior · [BO-47](../components/BO-47.md#design) · [embedding](../../studies/skills.md#rule-embedding)

### /aiur-embed http
Expose a selected operation through the web host · [BO-46](../components/BO-46.md#design) · [embedding](../../studies/skills.md#rule-embedding)<br>The effect or required grant is unclear → [/aiur-component-test contract](#aiur-component-test-contract)<br>Buffered events can outlive permission to read them → [/aiur-component-test formal](#aiur-component-test-formal)

### /aiur-embed activity
Embed a board or timeline · [BO-58](../components/BO-58.md#design) · [embedding](../../studies/skills.md#rule-embedding)<br>A card shows inconsistent holds → [/aiur-work-start ticket](#aiur-work-start-ticket)<br>Host styling or cleanup fails → [/aiur-embed kit](#aiur-embed-kit)

### /aiur-embed ticket
Embed details for a specific ticket · [BO-59](../components/BO-59.md#design) · [embedding](../../studies/skills.md#rule-embedding)<br>The displayed controls disagree with eligibility → [/aiur-work-start ticket](#aiur-work-start-ticket)

### /aiur-embed chat
Embed a message composer with optional images, dictation and Request controls · [BO-60](../components/BO-60.md#design) · [embedding](../../studies/skills.md#rule-embedding)<br>The session scope is unclear → [/aiur-agent-messages transcript](#aiur-agent-messages-transcript)<br>The selected session may lack image support → [/aiur-tools route](#aiur-tools-route)<br>Dictation needs a final editable transcript → [/aiur-voice transcribe](#aiur-voice-transcribe)<br>A separate decision requires a Command → [/aiur-request](#aiur-request)

### /aiur-events bus
Read or replay a recorded event by identity · [BO-16](../components/BO-16.md#design) · [event-id](../../studies/skills.md#rule-event-id)

### /aiur-events trigger
Inspect a proposed response to an event or timer · [BO-18](../components/BO-18.md#design) · [event-id](../../studies/skills.md#rule-event-id)<br>An event may already have been handled → [/aiur-events bus](#aiur-events-bus)<br>A missed repository event needs fresh evidence → [/aiur-tracker events](#aiur-tracker-events)<br>Successive timers can start the same unresolved action → [/aiur-component-test formal](#aiur-component-test-formal)

### /aiur-executor
Coordinate work from the current session · [BO-78](../components/BO-78.md#design)<br>The goal needs clarification before planning → [/aiur-work-intake](#aiur-work-intake)<br>Another agent must resume the work → [/aiur-executor handoff](#aiur-executor-handoff)<br>An unresolved decision needs attention → [/aiur-monitor inbox](#aiur-monitor-inbox)

### /aiur-executor handoff
Hand off to a fresh agent · [BO-78](../../studies/skills.md#hand-off-to-a-fresh-agent) · [evidence](../../studies/skills.md#rule-evidence)

### /aiur-experiment compare
Choose a metric and compare an app or factory change · [BO-05](../components/BO-05.md#design) · [comparison](../../studies/skills.md#rule-comparison)<br>Two independent groups need an uncertainty estimate → [/aiur-experiment statistics](#aiur-experiment-statistics)

### /aiur-experiment statistics
Estimate effects and uncertainty for two independent groups · [BO-61](../components/BO-61.md#design) · [comparison](../../studies/skills.md#rule-comparison)

### /aiur-gateway machine
Inspect a local or cloud destination and each worker option · [BO-38](../components/BO-38.md#design) · [target](../../studies/skills.md#rule-target)<br>Multiple projects use that machine → [/aiur-project-runtime](#aiur-project-runtime)<br>A gateway can restart before saving a remote receipt → [/aiur-component-test formal](#aiur-component-test-formal)

### /aiur-gateway action
Review an approved action on a particular host · [BO-64](../components/BO-64.md#design) · [target](../../studies/skills.md#rule-target)<br>The machine or grant is uncertain → [/aiur-gateway machine](#aiur-gateway-machine)

### /aiur-gh-access
Explain a GitHub read budget or stale result · [BO-02](../components/BO-02.md#design)<br>A viewer may be causing upstream reads → [/aiur-tracker events](#aiur-tracker-events)<br>An old read can finish after a write or restart → [/aiur-component-test formal](#aiur-component-test-formal)

### /aiur-improve
Design a change to the factory itself · [aiur-improve](OPTIMIZE.md#start-with-a-factory-request)<br>A simpler existing implementation may suffice → [/aiur-simplify reuse](#aiur-simplify-reuse)<br>Measured evidence supports a reversible trial → [/aiur-config optimize](#aiur-config-optimize)

### /aiur-init
Preview repository setup · [BO-54](../components/BO-54.md#design)<br>Concurrent pull requests need a landing strategy → [/aiur-pr-review queue](#aiur-pr-review-queue)<br>A local override is unexpected → [/aiur-config explain](#aiur-config-explain)

### /aiur-khala
Select a Khala conversation for a shared handoff · [BO-49](../components/BO-49.md#design)<br>A native route might suffice → [/aiur-tools route](#aiur-tools-route)<br>Delivery to one worker must be verified → [/aiur-agent-messages delivery](#aiur-agent-messages-delivery)

### /aiur-mcp serve
Expose one granted MCP read · [BO-53](../components/BO-53.md#design) · [operation](../../studies/skills.md#rule-operation)<br>The binding needs authoring → [/aiur-mcp build](#aiur-mcp-build)

### /aiur-mcp build
Design an MCP binding for a selected read · [BO-67](../components/BO-67.md#design) · [operation](../../studies/skills.md#rule-operation)<br>The operation schema is unclear → [/aiur-component-test contract](#aiur-component-test-contract)

### /aiur-meta-improve
Recheck a saved finding against a later window · [BO-19](OPTIMIZE.md#where-the-judgement-lives)<br>New evidence warrants a factory design decision → [/aiur-improve](#aiur-improve)<br>The lesson needs a permanent home → [/aiur-workflow distill](#aiur-workflow-distill)

### /aiur-monitor telemetry
Inspect one measured run or host observation · [BO-31](../components/BO-31.md#design) · [observation](../../studies/skills.md#rule-observation)<br>The last confirmed handoff is unknown → [/aiur-monitor trace](#aiur-monitor-trace)

### /aiur-monitor snapshot
Inspect a saved view at a known cutoff · [BO-32](../components/BO-32.md#design) · [observation](../../studies/skills.md#rule-observation)<br>A missing interval changes the answer → [/aiur-monitor telemetry](#aiur-monitor-telemetry)

### /aiur-monitor fleet
Compare local and cloud worker observations · [BO-39](../components/BO-39.md#design) · [observation](../../studies/skills.md#rule-observation)<br>A particular target appears disconnected → [/aiur-gateway machine](#aiur-gateway-machine)<br>A Rust classifier must distinguish ties, release and absence → [/aiur-component-test formal](#aiur-component-test-formal)

### /aiur-monitor alerts
Group symptoms into one incident · [BO-35](../components/BO-35.md#design) · [observation](../../studies/skills.md#rule-observation)<br>The observation window has gaps → [/aiur-monitor telemetry](#aiur-monitor-telemetry)

### /aiur-monitor inbox
Triage unresolved attention items · [BO-36](../components/BO-36.md#design) · [observation](../../studies/skills.md#rule-observation)<br>An item asks for a decision → [/aiur-request](#aiur-request)<br>Several alerts describe one symptom → [/aiur-monitor alerts](#aiur-monitor-alerts)

### /aiur-monitor dashboard
Understand a dashboard view without refreshing upstream · [BO-48](../components/BO-48.md#design) · [observation](../../studies/skills.md#rule-observation)<br>The data appears stale → [/aiur-monitor snapshot](#aiur-monitor-snapshot)<br>Navigation coincides with GitHub quota loss → [/aiur-gh-access](#aiur-gh-access)

### /aiur-monitor trace
Find the last successful handoff · [BO-31](../../studies/skills.md#find-the-last-successful-handoff) · [evidence](../../studies/skills.md#rule-evidence)<br>The missing step is a message receipt → [/aiur-agent-messages delivery](#aiur-agent-messages-delivery)

### /aiur-place-work
Explain placement across hosts · [BO-30](../components/BO-30.md#design)<br>Readiness or priority is disputed → [/aiur-build-queue](#aiur-build-queue)<br>A host appears saturated → [/aiur-run capacity](#aiur-run-capacity)<br>Weighted ranking must agree across hosts for large values → [/aiur-component-test formal](#aiur-component-test-formal)

### /aiur-pr-review policy
Explain review policy and human escalation · [BO-14](../components/BO-14.md#design) · [revision](../../studies/skills.md#rule-revision)<br>The proof may belong to a different revision → [/aiur-pr-review evidence](#aiur-pr-review-evidence)<br>A disputed boundary warrants independent review → [/aiur-pr-review deep](#aiur-pr-review-deep)<br>A second review must wait for all fixes → [/aiur-workflow](#aiur-workflow)<br>Editable ticket links can change approval requirements → [/aiur-component-test formal](#aiur-component-test-formal)

### /aiur-pr-review main
Check whether the exact base is healthy · [BO-06](../components/BO-06.md#design) · [revision](../../studies/skills.md#rule-revision)<br>A failing base needs diagnosis → [/aiur-pr-review ci](#aiur-pr-review-ci)

### /aiur-pr-review evidence
Check evidence for the proposed revision · [BO-10](../components/BO-10.md#design) · [revision](../../studies/skills.md#rule-revision)<br>Visual parity is required → [/aiur-pr-review fidelity](#aiur-pr-review-fidelity)<br>Reruns and partial pages could hide a required failure → [/aiur-component-test formal](#aiur-component-test-formal)

### /aiur-pr-review queue
Choose a landing path or explain a stalled merge · [BO-11](../components/BO-11.md#design) · [revision](../../studies/skills.md#rule-revision)<br>A check is missing or failing → [/aiur-pr-review ci](#aiur-pr-review-ci)<br>The base may be unhealthy → [/aiur-pr-review main](#aiur-pr-review-main)<br>The project may require fresh human approval → [/aiur-pr-review policy](#aiur-pr-review-policy)

### /aiur-pr-review ci
Explain a failing or missing CI check · [BO-34](../components/BO-34.md#design) · [revision](../../studies/skills.md#rule-revision)<br>The check may cover the wrong revision → [/aiur-pr-review evidence](#aiur-pr-review-evidence)

### /aiur-pr-review fidelity
Compare a design with the build · [BO-10](../../studies/skills.md#compare-a-design-with-the-build) · [intent](../../studies/skills.md#rule-intent)

### /aiur-pr-review deep
Review a disputed boundary from independent perspectives · [BO-14](../../studies/skills.md#deep-review-as-an-optional-action) · [revision](../../studies/skills.md#rule-revision)<br>An import or duplication claim needs checking → [/aiur-simplify](#aiur-simplify)

### /aiur-project-runtime
Identify the selected project and running instance · [BO-37](../components/BO-37.md#design)

### /aiur-release
Verify the build and provenance of a release artifact · [BO-43](../components/BO-43.md#design)<br>Consumer compatibility needs proof → [/aiur-component-test verify](#aiur-component-test-verify)<br>Two publishers could advance the same release channel → [/aiur-component-test formal](#aiur-component-test-formal)

### /aiur-request
Decide whether to skip a Request, ship provisionally or wait for a Command · [BO-15](../components/BO-15.md#design)<br>An agent needs to weigh the choice or draft the question → [/aiur-request brief](#aiur-request-brief)<br>A later Command changes delivered work → [/aiur-work-intake](#aiur-work-intake)<br>A typed setting or enforced bound is unclear → [/aiur-config explain](#aiur-config-explain)<br>The review needs aggregate evidence of approvals or corrections → [/aiur-analytics](#aiur-analytics)<br>Two authorized participants can answer the same revision → [/aiur-component-test formal](#aiur-component-test-formal)

### /aiur-request brief
Ask for one decision · [BO-15](../../studies/skills.md#ask-for-one-decision) · [intent](../../studies/skills.md#rule-intent)

### /aiur-research-spike
Investigate a scoped uncertainty · [BO-55](../components/BO-55.md#design)<br>Approval records conflict → [/aiur-research-spike decisions](#aiur-research-spike-decisions)<br>Several investigations need synthesis → [/aiur-research-spike reconcile](#aiur-research-spike-reconcile)

### /aiur-research-spike decisions
Recover the agreed scope · [BO-55](../../studies/skills.md#recover-the-agreed-scope) · [intent](../../studies/skills.md#rule-intent)

### /aiur-research-spike reconcile
Reconcile parallel research · [BO-55](../../studies/skills.md#reconcile-parallel-research) · [reuse](../../studies/skills.md#rule-reuse)

### /aiur-run capacity
Explain available slots on one host · [BO-28](../components/BO-28.md#design) · [project](../../studies/skills.md#rule-project)<br>The effective limit is unclear → [/aiur-config explain](#aiur-config-explain)<br>Concurrent builds share a physical budget across aliases → [/aiur-component-test formal](#aiur-component-test-formal)

### /aiur-run tui
Inspect a saved result in a terminal · [BO-52](../components/BO-52.md#design) · [project](../../studies/skills.md#rule-project)<br>The user needs a particular historical snapshot → [/aiur-monitor snapshot](#aiur-monitor-snapshot)<br>An existing agent tab needs passive focus → [/aiur-run session](#aiur-run-session)

### /aiur-run session
Find the intended terminal session · [BO-65](../components/BO-65.md#design) · [project](../../studies/skills.md#rule-project)<br>The same name appears under several instances → [/aiur-project-runtime](#aiur-project-runtime)<br>The owning gateway is unclear → [/aiur-monitor fleet](#aiur-monitor-fleet)

### /aiur-sdk
Use a typed client for a selected operation · [BO-44](../components/BO-44.md#design)<br>The supported inputs or version are unclear → [/aiur-component-test contract](#aiur-component-test-contract)

### /aiur-simplify
Find boundary violations or duplicate implementation · [BO-12](../components/BO-12.md#design)<br>Two owners offer similar behavior → [/aiur-simplify reuse](#aiur-simplify-reuse)<br>A caller or import still needs source evidence → [/aiur-research-spike](#aiur-research-spike)

### /aiur-simplify reuse
Find the smallest reusable change · [BO-12](../../studies/skills.md#find-the-smallest-reusable-change) · [reuse](../../studies/skills.md#rule-reuse)

### /aiur-skill-sync
Preview pinned content and delivery requirements · [BO-41](../components/BO-41.md#design)

### /aiur-tools route
Check whether the selected session supports the required input, action and destination · [BO-20](../components/BO-20.md#design) · [discovery](../../studies/skills.md#rule-discovery)

### /aiur-tools cli
Locate an explicitly supported CLI binding · [BO-45](../components/BO-45.md#design) · [discovery](../../studies/skills.md#rule-discovery)<br>A shortcut might name multiple operations → [/aiur-component-test contract](#aiur-component-test-contract)

### /aiur-tools docs
Document an installable operation · [BO-56](../components/BO-56.md#design) · [discovery](../../studies/skills.md#rule-discovery)<br>The advertised release needs verification → [/aiur-release](#aiur-release)

### /aiur-tools audit
Find work an agent can skip · [BO-42](../../studies/skills.md#find-work-an-agent-can-skip) · [discovery](../../studies/skills.md#rule-discovery)<br>The native alternative depends on the active session → [/aiur-tools route](#aiur-tools-route)

### /aiur-tracker issue
Interpret provider facts about one issue · [BO-07](../components/BO-07.md#design) · [ticket-id](../../studies/skills.md#rule-ticket-id)

### /aiur-tracker events
Explain mirror freshness or a missed update · [BO-17](../components/BO-17.md#design) · [ticket-id](../../studies/skills.md#rule-ticket-id)<br>A replay may duplicate a delivery → [/aiur-events bus](#aiur-events-bus)<br>Two readers can advance the same event checkpoint → [/aiur-component-test formal](#aiur-component-test-formal)

### /aiur-usage quota
Interpret provider availability and the reset window · [BO-23](../components/BO-23.md#design) · [windows](../../studies/skills.md#rule-windows)

### /aiur-usage ticket
Attribute measured usage to a ticket or attempt · [BO-22](../components/BO-22.md#design) · [windows](../../studies/skills.md#rule-windows)<br>The question concerns remaining allowance → [/aiur-usage quota](#aiur-usage-quota)

### /aiur-usage budget
Estimate spend, track usage and pause at an agreed target. Check reservations for a strict cap. · [BO-25](../components/BO-25.md#design) · [windows](../../studies/skills.md#rule-windows)<br>A charge must be attributed to an attempt → [/aiur-usage ticket](#aiur-usage-ticket)<br>Retries or overlapping budgets can double-charge work → [/aiur-component-test formal](#aiur-component-test-formal)

### /aiur-usage choose
Choose an approved model and account in priority order or use expiring allowance · [BO-24](../components/BO-24.md#design) · [windows](../../studies/skills.md#rule-windows)<br>Remaining capacity is unclear → [/aiur-usage quota](#aiur-usage-quota)<br>A project spending cap may apply → [/aiur-usage budget](#aiur-usage-budget)

### /aiur-voice transcribe
Transcribe supplied speech · [BO-72](../components/BO-72.md#design) · [audio](../../studies/skills.md#rule-audio)<br>The chosen speech adapter needs diagnosis → [/aiur-voice adapters](#aiur-voice-adapters)

### /aiur-voice speak
Render authorized text as speech · [BO-73](../components/BO-73.md#design) · [audio](../../studies/skills.md#rule-audio)<br>The chosen speech adapter needs diagnosis → [/aiur-voice adapters](#aiur-voice-adapters)

### /aiur-voice adapters
Check one voice provider and operation. Use /aiur-voice elevenlabs only for the ElevenLabs example. · [BO-74](../components/BO-74.md#design) · [audio](../../studies/skills.md#rule-audio)

### /aiur-voice talk
Inspect a voice turn · [BO-75](../components/BO-75.md#design) · [audio](../../studies/skills.md#rule-audio)<br>Input speech is unclear → [/aiur-voice transcribe](#aiur-voice-transcribe)<br>Playback is the problem → [/aiur-voice speak](#aiur-voice-speak)

### /aiur-work-intake
Clarify the goal and compare it with existing work · [BO-08](../components/BO-08.md#design)<br>A follow-up may only change existing scope → [/aiur-work-intake delta](#aiur-work-intake-delta)<br>The tracker search is incomplete → [/aiur-tracker issue](#aiur-tracker-issue)<br>Another machine may hold the proposed work → [/aiur-work-start claim](#aiur-work-start-claim)

### /aiur-work-intake delta
What changed in this request? · [BO-08](../../studies/skills.md#what-changed-in-this-request) · [intent](../../studies/skills.md#rule-intent)<br>The approved scope is disputed → [/aiur-research-spike decisions](#aiur-research-spike-decisions)

### /aiur-work-start claim
Check exclusive ownership of work · [BO-03](../components/BO-03.md#design) · [ownership](../../studies/skills.md#rule-ownership)<br>Two tracker identities may refer to the same issue → [/aiur-tracker issue](#aiur-tracker-issue)<br>Ownership or access can change while a write waits → [/aiur-component-test formal](#aiur-component-test-formal)

### /aiur-work-start ticket
Explain ticket state, simultaneous holds and eligibility · [BO-09](../components/BO-09.md#design) · [ownership](../../studies/skills.md#rule-ownership)<br>The holder is disputed → [/aiur-work-start claim](#aiur-work-start-claim)<br>Tracker facts disagree → [/aiur-tracker issue](#aiur-tracker-issue)<br>The writer may have missed a review comment → [/aiur-agent-messages delivery](#aiur-agent-messages-delivery)<br>A remote resume can race a second pause → [/aiur-component-test formal](#aiur-component-test-formal)

### /aiur-workflow
Explain the next workflow step or recover a wait · [BO-19](../components/BO-19.md#design)<br>The previous session outcome is missing → [/aiur-agent-run run](#aiur-agent-run-run)<br>A prerequisite changed while the worker waited → [/aiur-work-start ticket](#aiur-work-start-ticket)<br>A wake may have been lost or repeated → [/aiur-events trigger](#aiur-events-trigger)<br>A completion claim needs independent evidence → [/aiur-component-test verify](#aiur-component-test-verify)<br>A past intervention needs a follow-up check → [/aiur-meta-improve](#aiur-meta-improve)<br>A lesson needs a durable home → [/aiur-workflow distill](#aiur-workflow-distill)<br>Multiple resumptions could consume one remaining retry → [/aiur-component-test formal](#aiur-component-test-formal)

### /aiur-workflow distill
Decide which lessons to keep · [BO-19](../../studies/skills.md#decide-which-lessons-to-keep) · [reuse](../../studies/skills.md#rule-reuse)
