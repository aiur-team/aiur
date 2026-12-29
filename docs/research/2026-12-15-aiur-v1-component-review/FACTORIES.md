# Software factory comparison and trial

**15 December 2026 · Engineering snapshots and proposed experiment**

The comparison uses four pinned revisions. Every feature cell links to the source used for that specific claim. The Aiur column describes the reviewed engineering preview. A feature in one column says nothing about whether another factory lacks it. The [wider survey](studies/alternatives.md) covers other designs, including Gas City. Gas Town is a separate project. Repository popularity only helped select examples. The comparison has no performance winner.

[Later source review · 29 December](implementation/integration/NANOCODE.md) follows one interrupted handoff through Nanocode, Aiur V1 and the three external snapshots below. The original comparison and proposed trial are unchanged.

### Planning & execution

| Feature | [Aiur](https://github.com/aiur-team/aiur/tree/357f7724c1eb47319ac595c15ae6373b71350ed7) | [gstack](https://github.com/garrytan/gstack/tree/6bcda130f10340fa84911fddfbcbe4474f95b8df) | [Symphony](https://github.com/openai/symphony/tree/be10a1b79df723d6d7612b5651c8522704dafb2e) | [Gas Town](https://github.com/gastownhall/gastown/tree/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e) |
| --- | --- | --- | --- | --- |
| Work intake | [GitHub or Linear issues](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/README.md#L36-L45) | [Task prompt or crew manifest](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/docs/captain-without-capy.md#L38-L79) | [GitHub, Linear, Jira Cloud, Asana or GitLab](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/elixir/README.md#L14-L27) | [Beads issues and convoys](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/README.md#L72-L80) |
| Workflow definition | [Build queue with dependencies](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/website/docs-app/concepts/build-orders.md#L1-L20) | [Skills for planning, review and QA](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/docs/skills.md#L20-L32) | [Repository workflow file with hooks](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/elixir/README.md#L121-L146) | [TOML formulas with tracked steps](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/README.md#L82-L85) |
| Coding agents | [Multiple registered backends](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur/coding_agent/registry.ex#L1-L16) | [Two local worker CLIs](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/docs/captain-without-capy.md#L1-L12) | [Codex app server](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/elixir/README.md#L14-L22) | [Multiple runtimes, selectable per task](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/README.md#L494-L508) |
| Parallel work | [Dependency-aware batches](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/README.md#L36-L47) | [Rejects overlapping file assignments](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/docs/captain-without-capy.md#L95-L99) | [Configurable agent limit](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/elixir/README.md#L128-L141) | [Optional worker concurrency cap](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/README.md#L663-L677) |
| Working copies | [Workspace per issue](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur/workspace.ex#L1-L22) | [Git worktree per worker](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/docs/captain-without-capy.md#L38-L51) | [Workspace per issue](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/elixir/README.md#L14-L22) | [Persistent Git worktrees](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/README.md#L64-L72) |
| Across machines | [Two-gateway trial still unverified](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/docs/research/MPG-701-evidence.md#L1-L8) | [Local crew runs on one host](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/docs/captain-without-capy.md#L149-L153) | [SSH workers with host capacity checks](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/elixir/lib/symphony_elixir/orchestrator.ex#L1281-L1318) | [Federated work exchange via DoltHub](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/README.md#L688-L700) |

### Supervision & delivery

| Feature | [Aiur](https://github.com/aiur-team/aiur/tree/357f7724c1eb47319ac595c15ae6373b71350ed7) | [gstack](https://github.com/garrytan/gstack/tree/6bcda130f10340fa84911fddfbcbe4474f95b8df) | [Symphony](https://github.com/openai/symphony/tree/be10a1b79df723d6d7612b5651c8522704dafb2e) | [Gas Town](https://github.com/gastownhall/gastown/tree/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e) |
| --- | --- | --- | --- | --- |
| Progress view | [Build timeline and analytics](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/website/docs-app/guide/gui.md#L25-L37) | [CLI worker status and spend](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/docs/captain-without-capy.md#L134-L141) | [Web dashboard and JSON API](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/elixir/README.md#L296-L311) | [Terminal feed and web dashboard](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/README.md#L565-L612) |
| Human decisions | [Persistent inbox for users and Executors](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/website/docs-app/concepts/commands.md#L1-L38) | [Interactive plan approval prompts](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/docs/skills.md#L78) | [Shows blocked issues in memory](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/elixir/README.md#L30-L36) | [Severity-based escalations](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/README.md#L98-L101) |
| Quality checks | [Configurable CI and review gates](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/website/docs-app/reference/merge-policy.md#L1-L29) | [Browser QA and regression checks](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/docs/skills.md#L61-L64) | [Validation steps in sample workflow](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/elixir/WORKFLOW.md#L105-L128) | [Verifies a batch before merging](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/README.md#L651-L661) |
| Merging | [Watches approved PRs in the queue](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur/landing_watch.ex#L1-L23) | [Ship queue pins the commit](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/docs/captain-without-capy.md#L30-L33) | [Landing skill after human approval](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/elixir/WORKFLOW.md#L101-L116) | [Bisects failing merge batches](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/README.md#L651-L661) |

### Usage & measurement

| Feature | [Aiur](https://github.com/aiur-team/aiur/tree/357f7724c1eb47319ac595c15ae6373b71350ed7) | [gstack](https://github.com/garrytan/gstack/tree/6bcda130f10340fa84911fddfbcbe4474f95b8df) | [Symphony](https://github.com/openai/symphony/tree/be10a1b79df723d6d7612b5651c8522704dafb2e) | [Gas Town](https://github.com/gastownhall/gastown/tree/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e) |
| --- | --- | --- | --- | --- |
| Usage reporting | [Model tokens and run cost](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/README.md#L44-L48) | [Worker spend, estimated for some runs](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/docs/captain-without-capy.md#L149-L153) | [Token deltas and rate limits](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/elixir/lib/symphony_elixir/orchestrator.ex#L170-L186) | [Claude Code cost by role and project](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/internal/cmd/costs.go#L45-L66) |
| Capacity controls | [Picks accounts by remaining quota](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/website/docs-app/concepts/headroom-dispatch.md#L1-L30) | [Worker spend and time limits](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/docs/captain-without-capy.md#L25-L29) | [Limits jobs per worker host](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/elixir/lib/symphony_elixir/orchestrator.ex#L1281-L1339) | [Claude Code account rotation](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/internal/cmd/quota.go#L35-L60) |
| Evaluating changes | [Before/after and A/B cohorts](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/website/docs-app/concepts/experiments.md#L1-L11) | [Evaluation plans and model comparisons](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/docs/skills.md#L94-L96) | [End-to-end integration tests](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/elixir/README.md#L319-L343) | [Exports operational metrics via OTLP](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/README.md#L702-L715) |

## BO-05.1 · Same-spec trial

**Proposed. No benchmark results are available.** Can a factory build a verified component faster than a direct agent, and how many tokens does it take?

The trial belongs to [BO-05 Experiments](area-08.md#bo-05). It compares direct execution, a supervised Aiur V1 runner and three external factories across two specimens. Three matched rounds per specimen yield 30 assignments. That is a small pilot for these two tasks. It cannot rank the factories across software development.

### Entrants

- **Direct agent**  Hand the spec to the same coding agent with no factory.

- **Aiur V1**  Use the supervised BO-01 path with a frozen runner build. Exclude the component under test.

- **gstack**  Submit one local crew manifest with the spec as its task. Use the open-source controller.

- **Symphony**  Put the spec in a private test issue. Use the reference service with the same worker model.

- **Gas Town**  Attach the spec to one test bead. Assign it to a clean rig under the same worker limits.

### BO-20 · TypeScript

Implement chooseRoute(request, routes) as a pure function. A route must reach the target with permission, the required delivery guarantees and a reply path. Prefer a qualifying native route, then a bridge. Break ties by input order. Return the chosen ID or unavailable. If submission is uncertain, return reconcile with the original attempt ID and never send.

**Tests**  Two valid routes, wrong target, missing permission, no return path, bridge fallback, no eligible route and a lost acknowledgement. Confirm no side effects.

**Consumer check**  Run the selected implementation in shadow mode against recorded BO-50 Message Delivery decisions. Verify that a late reply never triggers a second send.

### BO-14 · Rust

Implement review_action(revision, findings, approval, threshold) as a pure function. Severity runs from 1 to 5. Ignore findings from older revisions. Invalid input requires human review. An open finding at or above threshold requires human review. Lesser open findings return fix. With none open, return ready only for approval of this revision, otherwise request_review. Return the reason with the action. Never merge.

**Tests**  At and below threshold, mixed severities, resolved and stale findings, obsolete approval, invalid severity or threshold and a clean current approval. No repository writes.

**Consumer check**  Replay the selected implementation against sanitized BO-11 Merge Queue decisions before enabling any live gate. A stale approval must never advance work.

### Controls and measurement

1. **Before dispatch**  After scope and spend approval, freeze one language-specific spec per ticket, public examples, toolchain, dependency lock, empty starter commit and hidden verifier. Each participant gets identical bytes, fixtures and output requirements. Only the launch instructions differ.

2. **Fresh start**  Use separate private scratch repos, isolated trackers, fresh sessions and empty caches. No previous Aiur implementation, shared branches, cross-run memory, other submissions, live PRs or publishing. Keep the verifier outside the writable workspace.

3. **Equal resources**  Pin model build, effort floor and actual effort, worker limit, host image, permissions, account conditions, time and token caps. Include the coordinator and reviewers in the allowance. If a factory cannot match these controls, report it separately. Never silently swap models.

4. **Run order**  Randomize the order within each ticket and round before starting. Rotate first place, use equivalent idle hosts and avoid competing for one quota window. Run one block per ticket first. If the protocol changes, discard that calibration from the scored sample and record why. Repeat unchanged to three rounds.

5. **Clock and pass rule**  Start when the spec is released, before intake. Count setup, queueing, retries, tests, review, fixes and human wait through the first independently verified commit. Require the clean build, public and hidden tests, no scope violations and blind review. At the deadline record a miss. Keep later integration and time to merge separate.

6. **Count every token**  Aggregate unique provider events for planning, workers, tools that call a model, reviewers and retries. Use input including cached reads plus output including reasoning, each once. Store cached reads as a subset. Deduplicate cumulative updates by run, attempt and event. Missing or estimated counts stay unknown.

7. **Read the result**  Pair by ticket and round. Show pass counts including failures, median elapsed time on rounds all five passed, and total measured tokens divided by verified builds across complete rounds, failures included. Incomplete usage suppresses the comparison. Report retries and human minutes. Three rounds are exploratory. No overall winner or speed claim.

8. **Use the work**  Review anonymized patches for correctness, simplicity, dependencies and maintainability. After approval, integrate at most one implementation per ticket, archive alternatives and check the downstream consumer. Keep the direct path if Aiur adds delay. Retest any improvement against fresh tasks.

BO-05 owns assignment and verdicts. Start with raw runner receipts. BO-22 reconciles usage, BO-33 displays results and BO-61 checks uncertainty later. Those tools are consumers of the trial, never prerequisites.

### Use the worksheet

The [blank worksheet](trial.json) records assignments and controls. Open the [review library](https://github.com/aiur-team/aiur/blob/main/docs/research/2026-12-15-aiur-v1-component-review/library/README.md) and navigate to the experiment’s factory trial to load a completed copy. [The analyzer](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/2026-12-15-aiur-v1-component-review/library/src/factory-trial.js) checks assignments, receipts and paired rounds. Keep raw run records and private scratch repositories out of this public tree. Verify the actual builds and spend cap before starting any trial. A missing or incompatible runner is an unresolved prerequisite.
