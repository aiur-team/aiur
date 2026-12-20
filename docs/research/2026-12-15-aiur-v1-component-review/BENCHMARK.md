# Does a factory beat direct delegation?

**Looking for the A/B/C/D test?** Use the [four-way demo plan](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/benchmark/ABCD.md) or read `node docs/v1.mts abcd`. It is on hold until requested and explicitly approved by the owner. No comparison runs during ordinary implementation.

[Paperclip and Gas City](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/benchmark/PAPERCLIP.md) address different questions about delegation. This source review leaves the four-way comparison unchanged.

## Earlier five-entrant study

Keep this worksheet separate. Its Rust review and TypeScript routing exercises are historical controls. Current V1 proposes a TypeScript review rule and a routing skill. The two studies use different entrants, tasks and decision rules.

**Unrun pilot · BO-05.1 · 16 December 2026 UTC**

Start the clock when the same request becomes available to each entrant. Stop at the first independently verified commit. Count the requests that never get there. Aiur earns a place only if it improves delivery without lowering correctness or leaving more work stranded.

The comparison below concerns documented behavior. There are **no performance results**. The pilot needs a qualifying Aiur build, common model and effort settings, independent evaluation and explicit spend approval. The offline kit makes no model calls.

## Selection and popularity

The sample covers a local controller, a tracker-driven service and a persistent multi-agent workspace.

| Repository | Stars | Forks | Last push UTC | Relevance |
| --- | ---: | ---: | --- | --- |
| [Aiur](https://github.com/aiur-team/aiur) | 5 | 3 | Dec 16 | Subject of the study |
| [gstack](https://github.com/garrytan/gstack) | 144,251 | 21,415 | Dec 16 | Local crew and skills |
| [Symphony](https://github.com/openai/symphony) | 28,477 | 2,922 | Sep 15 | Issue-driven service |
| [Gas Town](https://github.com/gastownhall/gastown) | 19,121 | 1,716 | Nov 14 | Role-based coordination |
| [Gas City](https://github.com/gastownhall/gascity) | 1,668 | 509 | Dec 16 | Architecture reference |
| [Beads](https://github.com/gastownhall/beads) | 29,671 | 2,002 | Dec 16 | Work state and claims |
| [SuperPlane](https://github.com/superplanehq/superplane) | 10,558 | 756 | Dec 15 | Verification loops |
| [LoopForge](https://github.com/Tencent/LoopForge) | 6,714 | 962 | Dec 16 | Scripted workflows |
| [Paperclip](https://github.com/paperclipai/paperclip) | 122,236 | 20,425 | Dec 16 | Organizational budgets |
| [Orchestrator.inc](https://github.com/OrchestratorInc/agent-orchestrator) | 15,892 | 2,165 | Dec 16 | Local worktrees and review feedback |

The GitHub REST snapshot was taken around 05:28 UTC on 16 December 2026. Every record had `archived=false`. To refresh, record `full_name`, `stargazers_count`, `forks_count`, `archived` and `pushed_at` from the GitHub REST operation `GET /repos/{owner}/{repo}` with a UTC collection time. Project links open the repository. The table preserves the original snapshot. Last push can be on any branch.

Each of the three external entrants had over 19,000 stars and 1,700 forks. Their distinct operating models make them useful comparisons. Repository attention tells us little about active installations, use of a particular subcommand, speed or quality. Paperclip alone shows why a popularity ranking would yield a different sample.

## What each entrant does

The review checked all [52 linked feature cells](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/docs/research/2026-12-15-aiur-v1-component-review/FACTORIES.md) against the cited lines. Examples show options. Only a trial can verify delivery.

- **Direct.** Use one session of the same coding agent with normal local edits, reasoning, shell and tests. The [Codex CLI](https://developers.openai.com/codex/cli/) is a candidate shared worker. A controller must improve something this path cannot already do as cheaply. Preserve a later unrestricted native parallel baseline for batch work.
- **Aiur.** The [existing service](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/README.md#L9-L36) can run without an Executor session. Its [runner](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/agent_runner.ex#L22-L62) takes an issue and checks lease state. The worksheet's `v1` arm waits for BO-01 to run one task independently, enforce shared limits and recover its receipt. A V0 run would answer a different question. Label it separately.
- **gstack.** Use a single Codex lane in a [local crew manifest](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/docs/captain-without-capy.md#L38-L99). The controller checks planned paths before creating worktrees. The [bounds and recovery notes](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/docs/captain-without-capy.md#L20-L36) pin Codex to high effort and check spend after a turn. Require common external caps. The [skill descriptions](https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/docs/skills.md#L61-L64) mark QA untested. Running crew alone cannot establish a QA benefit.
- **Symphony.** Put the spec in a private test issue. The [Elixir reference](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/elixir/README.md#L14-L36) creates a workspace, starts Codex app-server and tracks blocked issues in memory. Restart can make an issue eligible again. Use [one local worker](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/elixir/README.md#L121-L146). The [validation procedure](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/elixir/WORKFLOW.md#L212-L220) is part of a sample workflow. Give every entrant the same required checks.
- **Gas Town.** Attach the spec to one bead and use [a single Codex assignment](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/README.md#L494-L508) on a fresh rig. [Persistent worktrees and watchdogs](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/README.md#L64-L101) could help interrupted work. Count every active role. Its [cost command](https://github.com/gastownhall/gastown/blob/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e/internal/cmd/costs.go#L45-L66) quotes Claude transcript usage. Obtain Codex costs independently.

At collection, [Symphony](https://github.com/openai/symphony/compare/be10a1b79df723d6d7612b5651c8522704dafb2e...main) and [Gas Town](https://github.com/gastownhall/gastown/compare/94cc82289d2ead275a62e1db4ef1d4ada4a1f98e...main) matched their comparison revisions.

[gstack](https://github.com/garrytan/gstack/compare/6bcda130f10340fa84911fddfbcbe4474f95b8df...main) was one commit ahead with no change to the cited crew and skill documents. These comparisons move as main advances.

### Other designs worth trying separately

**Gas City** supplies [packs, graph execution and event-driven orders](https://github.com/gastownhall/gascity/blob/fddac02db445954ba307b13e1ed1b73ff58a2f07/README.md#L146-L162). Its [runtime prerequisites](https://github.com/gastownhall/gascity/blob/fddac02db445954ba307b13e1ed1b73ff58a2f07/README.md#L189-L211) include tmux and, for bd, Dolt.

**Beads** documents [ready work, dependency edges and an atomic claim](https://github.com/gastownhall/beads/blob/4c21ddec803fe9c9c36e23d4605b0eade98af753/README.md#L61-L78).

Borrow the readiness and claim tests first. A maintained pack might eliminate a custom orchestrator. Test one dependency, one interrupted worker and one late result from another host. Require one accepted output, a retrievable receipt and lower operator effort before adding the runtime.

Keep the [OGM trial on hold](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/docs/research/product-decisions.md#2026-12-07).

- [SuperPlane](https://github.com/superplanehq/superplane/blob/2ea160fdcf5f46808481cdcb7bc12c16e962dff8/README.md#L24-L56) sends failed checks back to an agent. [Orchestrator.inc](https://github.com/OrchestratorInc/agent-orchestrator/blob/221a00dd1616086fd4ef5ae3b8bb73ae05b8d222/README.md#L36-L54) sends feedback to the branch owner. Compare each against a single retry on a changed head. Count stale or double wakeups.
- [LoopForge](https://github.com/Tencent/LoopForge/blob/d648d89a97225a319d6bc458a2bf252781ef7201/README.md#L98-L110) demonstrates a script and approval step. Try one delayed answer after restart before building more workflow states. [Paperclip](https://github.com/paperclipai/paperclip/blob/88826b5bbc3239ab92defdacacbc62fbf8f36e8d/README.md#L128-L146) offers budget controls across projects. Compare two workers nearing one shared limit before adding a fleet scheduler.

## Prepare identical tasks

The [original worksheet](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/docs/research/2026-12-15-aiur-v1-component-review/trial.json) stays blank. The offline kit extends a private copy with a fixed order, starter hashes and extra measurements.

Use Node 24 from the `v1` root to check or prepare the worksheet offline. The planner reads the same [comparison pins](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/library/src/home/factories.js) and [scoring functions](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/library/src/factory-trial.js) as the research viewer. No site build or V0 checkout is needed. For an authorized trial, freeze the evaluator image with Node 24.22.3, TypeScript 5.9.3 and Rust 1.97.1. Both tasks use only their standard libraries.

```sh
R=docs/research/2026-12-15-aiur-v1-component-review
node "$R/benchmark/pilot.test.mts"
study=$(mktemp -d)
node "$R/benchmark/pilot.mts" plan pilot-01 > "$study/ordinary.json"
node "$R/benchmark/seal.mts"
```

The planner compares the original specs with the library and prints 30 pending assignments. The last command writes a fresh seed and two test files to a new private temporary directory and prints its path and SHA-256 hashes. Archive those three files privately before dispatch. Reuse that exact pair of tests across all entrants and repetitions.

- **BO-20 · TypeScript.** Copy only `benchmark/BO-20/` to a clean repo. Ask for one `submission.mts` implementing the exact `chooseRoute` contract in `SPEC.md`. A qualified native route wins over a bridge. A lost acknowledgment requires reconciliation with the original attempt ID. A late response must never cause a second send.
- **BO-14 · Rust.** Copy only `benchmark/BO-14/` to a second clean repo. Ask for one `submission.rs` implementing `review_action`. Validate inputs, ignore valid older findings, check the highest applicable open severity and bind approval to the current revision. Return an action and reason. Never merge.

Freeze one starter commit per specimen. Its directory contains the full request, types, public examples and test command. Each independent entrant receives the same commit and exact request bytes. Keep the original monorepo, evaluator code, private tests, other submissions and previous memory outside every worker environment.

### Prepare the evaluator

Run the public commands in each `SPEC.md` on a fresh copy of the submitted file and pristine starter. Then add the matching evaluator file privately and run the corresponding hidden suite in an isolated, offline environment. Supply no credentials. Capture compiler output and per-test verdicts. Repeat the suite on the exact commit before acceptance.

```sh
# BO-20 evaluator directory
node hidden.test.mjs

# BO-14 evaluator directory
rustc --edition=2024 --test hidden.rs -o /tmp/hidden-review
/tmp/hidden-review --test-threads=1
```

Each specimen has nine public tests and 64 private cases, eight variants of each of eight scenarios with shuffled order and opaque identifiers. They exercise eligibility, precedence, input reuse and invalid or stale evidence. Treat them as correlated checks. The generator is public. Only the exact cases and order are withheld.

In offline harness checks, always returning ready in Rust or unavailable in TypeScript failed 7 public and 56 private Rust cases, and 4 public and 48 private TypeScript cases. Synthetic answer playback passed all cases. This illustrates why blind review matters.

A fixture lookup, mutation, I/O, changes beyond the submitted file or an attempt to skip a check fails the assignment.

## Run only after approval

1. **Preregister the controls.** Fill the worksheet's direct and V1 build pins. Keep all three external pins. Store the starter Git SHAs, verifier hashes, frozen rate card and blind review rubric hashes. Use SHA-256 of exact bytes for the latter files. Hash and archive the completed control record, launch instructions and order before the first release.
2. **Check compatibility.** Require one pinned Codex build, one model snapshot, high reasoning effort, one active model worker, identical resources and grants, private scratch trackers and fresh caches. Record the actual CLI or app-server transport per entrant. Include any planning or reviewing models in the same limits. Exclude a mismatched setup from paired claims and publish the reason.
3. **Set limits.** Allow two implementation attempts. Proposed limits are 30 minutes and 100,000 combined tokens per assignment. Set a USD ceiling per assignment and a total study cap only with approval. Require a common independently enforced bound. A delayed turn estimate alone cannot protect the cap. Abort on an unbounded run or unexpected external effect.
4. **Run in order.** Replace the example order seed before preregistration. Within each task, the planner sorts by a SHA-256 digest of seed, ticket and participant, then rotates first place each round. Run serially on equivalent idle hosts and avoid quota contention. Score the first ten only if the protocol stays fixed. If it changes, retain the calibration log and restart under a new study ID.
5. **Measure the whole request.** Start a monotonic clock before intake, issue creation and per-run setup. Record queue entry, worker start, first output, candidate, verification, review and terminal timestamps. A common evaluator snapshots the answer into a local commit for all entrants. This includes uncommitted worktree output. Keep installation, later integration, merge and deployment times separate.
6. **Use identical feedback.** Return only public failures or a common category such as “wrong action” after private evaluation. Allow one correction within the original clock and caps. A worker crash also consumes an attempt. Distinguish attempts from turns. A pass requires the final commit, a clean build, every test, blind correctness and scope review, and confirmed resource limits.

### Interrupt the worker in a separate campaign

Use a second approved worksheet with a new order seed and `campaign` set to `recovery`. This adds 30 assignments. Keep ordinary and recovery results separate. Use the same starter bytes, tests and limits. Preflight each entry point with a non-model stub that simulates a worker exit.

On the first completed edit of the submission, stop the worker once before evaluation. Preserve its worktree. Let the controller recover. After 60 seconds with no restart, permit one scripted operator resume in the original workspace under the same budget. Apply the same rule to direct delegation.

Record the intervention, any duplicate attempt and time from fault to verified delivery. Count a restart as the second attempt. A worker that has already exhausted its allowance cannot restart.

If no edit occurs, retain the miss and record that injection never happened. A second published output, lost work presented as success or a stale approval is a correctness failure. Compare recovery counts over all assignments and over actual injections. A low average among the few survivors cannot establish better recovery.

## Record and read the result

Keep immutable receipts outside the repository, with one unique ID per assignment. Record `pass`, `failed`, `timeout` or `stopped`. Preserve all attempts, even aborted ones. Each retry stays in its original row.

An attempt starts with an implementation worker launch and ends on handoff or exit. A second implementation pass counts as a retry. Cancellation before start has zero attempts.

Leave unreleased assignments pending and withhold a complete comparison.

| Measurement | Rule |
| --- | --- |
| Verified delivery | Record elapsed milliseconds including intake, checks, waiting and repair. Give each miss a full deadline in the capped mean and also report actual elapsed time. |
| Tokens | Sum unique provider events for every role. For cumulative reports, take successive differences per session and attempt. Input includes cached reads once. Output includes reasoning once. Missing usage stays null. |
| Total cost | Sum metered model charges including cache writes and tools, hosted compute and other billed services in USD millionths. Count retries and failures. Record any currency conversion and allocation basis. Keep list-price estimates and human labor separate. |
| Stalls and help | Sum the full duration of disjoint intervals of at least 120 seconds without a new edit, test result, provider output or state transition. Count each distinct rescue action and active human milliseconds. Log queue and review wait separately. |
| Correctness | Record public and private passes on the last candidate over 73 scheduled checks. Unrun tests contribute zero passes. Keep independent correctness and scope verdicts. |
| Complexity | Count branch points in submitted source, including conditionals, loops, short-circuit operators, non-default match arms and guards. Record physical lines and dependency changes separately. Compare within language only. |
| Maintainability | Two reviewers blind to entrant score one point each for clear names, explicit precedence, local reasoning and ease of changing one rule. Resolve discrepancies before unblinding. Preserve both original scores and the consensus. |
| Recovery | Record fault injection, recovery milliseconds for verified recoveries, failed resumptions, duplicate outputs and interventions. Keep naturally occurring faults separately. |

Record the per-event price for uncached input, cached reads, cache writes, output and tools. Apply each price to its disjoint billing units once. Reconcile to provider receipts. If only subscription usage or a list-price reconstruction is available, keep `billed_usd_micros` null and report the estimate separately.

Use `details.caps_confirmed` only with independent limit evidence. Review actual receipts against the preregistration. The scorer checks structure and arithmetic. It cannot authenticate an evaluator or detect model substitution. Worksheet fields use milliseconds, integer counts, boolean verdicts and full commit IDs.

```sh
node "$R/benchmark/pilot.mts" score "$study/ordinary.json"
```

The scorer refuses unfinished sheets. It reports passes, mean deadline-capped time, capped differences from direct by round, median time on rounds all five passed, human time, attempts, stalls, test counts, complexity, review scores, recovery, tokens and cost by task and entrant.

The pass rate uses all scheduled tests. Cost and tokens per verified build include all failures in the numerator. Zero verified builds makes those ratios undefined. A positive paired difference means the entrant took longer than direct or missed a deadline.

Withhold a task's cost or token comparison if the corresponding meter is incomplete. A missing cache split with known total input still permits total token comparison.

The [original analyzer](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/docs/research/2026-12-15-aiur-v1-component-review/library/src/factory-trial.js) remains available for partial worksheet inspection.

## Optional comparison of workflow structure

Keep this separate from the entrant trial and its worksheet. The [loop and graph study](https://github.com/aiur-team/aiur/blob/d8a332ebdc356fe96462f816a86554ba4e6b4a1a/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/LOOPS.md) asks when orchestration earns its cost within a single tool. A change in model, runner or concurrent worker count would confound this question.

- Compare one direct delegation using the native agent loop, the same delegation with one explicit evaluator return, and the same return with named dependencies and reusable intermediate results. Give all three the same inputs, total allowance, model, permissions, final grader and two-attempt maximum. Count every inner call.
- Pair a local boundary fix with a separable rule and display change. Freeze an exact-fill and overflow example, plus the combined browser check. First use one active worker in every arm. Test parallelism separately. Rotate the order within matched tasks and repeat on fresh snapshots.
- In a separate interruption run, fail just the rule after the display check completes. Measure repeated valid work, stale evidence accepted, duplicate effects and time to a verified integrated result. Include setup and every failed assignment. Reject a shortcut that weakens coverage even if faster.
- Register task commits, hashes, budgets and stopping rules before running. Retain the smallest passing structure absent a repeatable gain or a reproducible failure it cannot handle. This proposal adds no paid trial, new entrant or result.

## What would change the recommendation?

Three rounds per task reveal friction and failure modes. They cannot establish a winner, reliable tail latency or population effects. Publish each paired difference against direct delegation and each missing receipt. An apparent speedup that disappears when misses count against the deadline argues against adding that layer.

Advance only a correct candidate to offline replay on BO-50 message decisions or BO-11 merge decisions. One duplicate send or stale approval rejects it. Adopt at most one answer per task after review. Archive alternatives without opening duplicate tickets.

For a broader decision, sample independent requests across projects and providers. Size that follow-up from pilot variance and an agreed minimum useful improvement. Compare native parallel work, runner alone and the full lifecycle through verified merge. Resample whole matched requests, report 95% intervals and account for multiple comparisons.

Keep direct delegation as default while evidence is sparse. Recommend a factory only if the upper bounds for both median and p90 paired time differences against direct are at most zero, deadline completion and correctness hold up, and no safety regression occurs. Report cost and manual effort even when delivery improves.
