# Architecture decisions to test

**Design proposal · 16 December 2026**. This review uses [Aiur 9fa063c](https://github.com/aiur-team/aiur/commit/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd). It builds on [ten investigations](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/docs/research/2026-12-15-aiur-v1-component-review/studies/README.md), the [product decisions](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/docs/research/product-decisions.md) and [earlier alternatives](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/docs/research/2026-12-15-aiur-v1-component-review/studies/alternatives.md).

This study ran the source census, Git race and package checks locally. The other experiments are proposals. No production fleet, OGM build, paid provider session or delivery benchmark ran for this study.

**Start with a single delegated task.** Give the caller a durable result and a way to check it independently. Add coordination when two callers could change the same thing. Keep direct delegation available throughout. Compare from the original request to the same verified outcome, including setup, waiting and unsuccessful attempts.

## Choose the smallest path

| Task | Minimum proposed path | Add only when needed |
| --- | --- | --- |
| Ask one agent to produce a patch | Native agent and a verifier. Use BO-01 when the caller needs recovery or limits beyond that session. | An isolated workspace, a specific role or a second provider |
| Work on an existing shared ticket | Look up related work, claim its scope, run and verify the result. | GitHub integration for remote effects. A local experiment needs no ticket. |
| Deliver a reviewed change | Read current policy, verify the exact revision and let the repository land it. | A Request for a decision beyond the worker's authority |
| Manage competing queues | Choose locally among eligible jobs, reserve scarce resources and claim the chosen work. | A shared arbiter only for a resource that must have a strict global limit |
| Recover a stalled change | Inspect the last known effect, refresh its owner and continue the first incomplete step. | A user or optional Executor when the outcome or decision remains ambiguous |

These paths can share libraries and fixtures. A BO identifier tracks a responsibility. Several responsibilities can ship in one package, and a procedure can live entirely in a skill.

The [earlier map](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/docs/research/2026-12-15-aiur-v1-component-review/archive/responsibilities.md) grouped 54 responsibilities into 12 areas. Keep its separate owners for running, deciding and landing. Change the default for a solo task. A native session that supplies sufficient evidence can replace a dedicated supervisor.

The [existing rollout decision](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/docs/research/product-decisions.md#L57-L71) keeps the Gas City trial on hold and puts shared lease safety before changing the live ticket lifecycle. A standalone run or a read-only comparison can proceed independently.

## A recoverable attempt

### Execution and the parent process

**BO-01, BO-13, BO-20, BO-65.** The [current runner](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/agent_runner.ex#L22-L41) takes an Issue and asks a lease watcher before entering the worker path. [Resume](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/agent_runner/session_resume.ex#L11-L37) uses a local provider handle.

The [Codex TypeScript SDK](https://github.com/openai/codex/blob/b0e2a7c8fc160e6bd1fead67665ae899b671854f/sdk/typescript/README.md#L34-L105) can already stream events and restore a thread. [Symphony](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/SPEC.md#L36-L65) accepts a workflow handoff as a possible end of a run. Neither contract alone proves a requested file passed its tests. [Gas City](https://github.com/gastownhall/gascity/blob/7b8fe12c52201372714904511380f9d423a01ca2/internal/runtime/runtime.go#L557-L574) also distinguishes a running session from a live agent process.

Use native execution first. For a caller that can disappear, have a short-lived independent supervisor persist acceptance before launching one provider attempt.

Give it a workspace at a known revision, instructions, output criteria, account reference, deadline and enforceable limits. A ticketed caller supplies the claim separately. Keep the supervisor alive only for the run. Preserve these facts independently.

| Fact | Writer | What a reconnecting caller may conclude |
| --- | --- | --- |
| Accepted intent, operation key and input digest | Operation owner | Repeating the key retrieves the same intent. Changed input under that key conflicts. |
| Attempt ID, provider handle and first event | Runner | A missing first event distinguishes a startup problem from a later interruption. |
| Final message, exit status and termination reason | Runner | A zero exit records process success. Output can still be absent. |
| Artifact reference, revision and digest | Producer, checked by the receiving host | The expected bytes arrived. Keep the evidence outside the worker's writable tree. |
| Test identity, tested digest, result and time | Independent verifier | Only matching evidence satisfies the original acceptance criteria. |

A native session may recover everything a single caller needs more cheaply. Run the same disposable file task directly and through the supervisor. Kill the caller just after acceptance, again after file creation, then return zero without the file.

Recover by key from another process. Reject any second launch, invented success or lost cap. If native recovery passes with equal or lower latency and intervention, omit the supervisor for that provider. Cross-host resumption still needs a portable result, even when a thread can reconnect locally.

### Workspaces and warm starts

**BO-26, BO-27.** [Git worktrees](https://git-scm.com/docs/git-worktree) already isolate tracked edits while sharing Git data. Aiur [maintains a compiled base](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/repo_base.ex#L1-L14) and [invalidates path-sensitive outputs](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/workspace/seeded_build.ex#L1-L20).

Start with a provider checkout or worktree for trusted jobs. Require an actual isolation boundary for restricted jobs. Reject an unsupported boundary before launch. Preserve outputs before cleanup, including declared files outside Git, a lesson from [lost workspace outputs](https://github.com/aiur-team/aiur/issues/7481).

A warm copy can reduce repeated builds but also copy stale paths. Key it by repository, revision, lockfiles, recipe, platform and toolchain. Compare two simultaneous clean builds with two private copies. Change the lockfile for one, interrupt the shared build and edit an ignored file in the other.

Drop prewarming if the copies leak state, run the wrong revision or fail to improve verified completion. The crossover at higher concurrency is still unknown.

### Discovery and native capability detection

**BO-04, BO-20, BO-44–46, BO-53, BO-67.** An [Aiur capability report](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/capabilities.ex#L1-L46) has a boot ID, revision and age. An [MCP tool listing](https://modelcontextprotocol.io/specification/2025-06-18/server/tools) describes callable tools. Either can go stale.

Let a package declare its operation ID, input and output schemas, supported transports and required grants. Let the target confirm them for this project, provider, account, session and installed version. Refresh on a changed identity, boot, version or permission. Never infer authority from a name.

Use the smallest supported native path. Add a bridge only for a missing guarantee. If an operation was refused, stop. If an accepted write lost its reply, reconcile at the original target before switching paths.

A direct CLI, typed SDK, optional MCP binding and view should call the same handler. Keep the proposed MCP Builder as authoring guidance until hand-written bindings repeatedly diverge.

A generic registry can cost more than static imports. Start with one saved graph reader. Remove its optional UI, install an unrelated writer, then change the session's grants during discovery.

The reader must still work offline and the writer must stay unavailable. If native discovery passes, discard the extra index at runtime. How reliably each harness signals a grant change remains open.

### Small contracts and distribution

**BO-04, BO-43–45, BO-54, BO-77.** The [current contracts package](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/packages/aiur-contracts/src/command-dismiss.ts#L6-L32) includes an HTTP action. Move actions to their owning adapters. Share versioned data only at a proven boundary. The examples below describe proposed results, independent of transport.

| Operation | Minimum input | Expected result | Failure behavior |
| --- | --- | --- | --- |
| `quota.windows` | Authorized account reference and observation time | Window unit, remaining amount, reset time and observed age | Unknown balance stays unknown. A stale sample retains its timestamp. |
| `request.respond` | Project, Request ID, revision, Command and operation key from an authorized responder | Durable receipt with accepted revision and Command ID | Return the first receipt on an identical retry. Refuse stale, conflicting or unauthorized answers. |

Publish TypeScript libraries directly. For Rust executables reuse the [npm platform dependency pattern](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/packaging/npm/aiur-cli/package.json#L48-L63) with version-matched prebuilt artifacts and a typed Node entry. A missing binary should report unsupported platform or incomplete installation without triggering compilation.

Keep an independent version per useful package. A failed npm upload can resume from the same immutable build after checking the existing digest. A published version still needs a separate deployment observation.

A single distribution simplifies version matching but forces unused tools onto standalone callers. Pack one operation and install outside the monorepo without Cargo. Compare success, invalid input and missing optional dependency through Node and the executable.

Try an unsupported platform, then repeat with one channel already published. A consumer needing the whole repository disproves the boundary. Establish the supported OS and CPU set by clean installs before promising parity.

## Shared work without a permanent coordinator

### Intake, duplicate work and repository scope

**BO-07–09, BO-37, BO-40.** [Overlap review is advisory](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/overlap_reviewer.ex#L1-L39), [snapshot coverage varies](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/website/docs-app/apis/github-agent-cache.md#L159-L193) and [ticket consolidation](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/ticket_consolidation.ex#L1-L11) requires a confirmed duplicate. [Gas City](https://github.com/gastownhall/gascity/blob/7b8fe12c52201372714904511380f9d423a01ca2/cmd/gc/cmd_github.go#L276-L309) reuses a repair for one repository, PR and head as failure categories change. Its lookup before creation cannot by itself serialize two independent callers.

Begin with a search skill. Check existing decisions, open issues, PRs, touched paths, recent merges and running work before proposing new scope. Return matches and missing sources. Preserve any added acceptance criteria on the surviving work item.

Reserve exact repeated actions by a stable key before creating anything. Treat semantic or path overlap as a suggestion to extend, split or sequence work. A new ticket number cannot prevent duplicate scope.

Use a tracker instance, stable repository ID, object kind and object ID across caches, claims, receipts and host selections. Display the current repository name. [Project context](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/project.ex#L13-L49) already scopes names and keys.

Validate the explicit target on every write. Link cross-repository dependencies as revisioned evidence. Keep each repository's checks and closure independent.

Exact matching misses paraphrases. Similarity alone can suppress distinct work. Replay two simultaneous reports of one failure, a paraphrase with an extra requirement and an unrelated issue with the same number elsewhere.

Require one repair, explicit handling of the delta and no cross-project writes. If direct search has the same recall with fewer false matches and lower latency, remove custom ranking. Establish the useful history window from missed matches.

### Claims, leases and publication

**BO-02, BO-03, BO-11.** [Beads](https://github.com/gastownhall/beads/blob/4c21ddec803fe9c9c36e23d4605b0eade98af753/internal/storage/issueops/claim.go#L136-L192) conditionally updates the issue row and treats a repeat by the same actor as success. [Live leases are node-local](https://github.com/gastownhall/beads/blob/4c21ddec803fe9c9c36e23d4605b0eade98af753/internal/storage/issueops/lease.go#L884-L906). Syncing two offline histories cannot grant exclusive live ownership.

Preserve the conditional write rule against the existing [GitHub ownership ref](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/ownership/github_ref.ex#L1-L19). Competing workers must name distinct attempts even under the same login.

| Fact | Authority | What to do when unavailable |
| --- | --- | --- |
| Human assignment and work disposition | Tracker and project policy | Display age. Hold new shared starts. |
| Active owner and generation | One claim record per contested scope | Re-read after a timeout. Stop shared effects on loss or uncertainty. |
| Run and local artifacts | Attempt journal and artifact store | Reattach or mark outcome unknown. Preserve the workspace. |
| Permission and result of a remote effect | Destination or its sole authorized publisher | Retrieve the original receipt or hold the action for reconciliation. |
| Approval | Request Service for the specified revision, plus any repository review requirements | Keep the dependent step pending. Continue independent work. |

V0 [defaults ownership off](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/config/schema/instance.ex#L71-L72). Its [30-minute lease](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/ownership/lease.ex#L8-L17) amortizes GitHub writes. Its [fence](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/ownership/fence.ex#L3-L24) can reuse a read for 30 seconds. A check and a later publication are separate effects. A fresh read alone cannot exclude a transfer between them.

Require a destination that rejects stale generations or serialize publication and transfer together through one authorized writer for that scope. Where neither is available, allow preparation only. Admission must cover every cooperating lane, including a direct agent working the same shared queue.

A shared transactional store simplifies exclusion but introduces an availability dependency and still cannot atomically commit an unrelated remote write. Race two machines and two daemons on one host. Pause the winner between validation and publication, transfer the claim, then resume it.

Lose the winning response and retry. Any duplicate accepted launch, stale publication or missing outcome blocks shared rollout. Test manual handback, clock skew and long pauses before choosing a shorter expiry. The [field matrix](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/docs/research/MPG-701-evidence.md#L21-L36) leaves this proof open.

#### Local claim experiment

A local [Git reference transaction](https://git-scm.com/docs/git-update-ref) illustrates why the last step matters. In 12 fresh bare repositories with Git 2.56.1, exactly one of two concurrent create-only writes won each time. After a deliberate transfer, an independent delivery write still accepted the former owner's value in all 12 cases.

Verifying the owner and creating a result in the same transaction rejected all 12 stale attempts. The current owner then succeeded in all 12. This exercise used synthetic object IDs. It tests local Git semantics only. A GitHub API call, a PR merge and a host action each require their own proof.

Run this shell example once per disposable repository.

```sh
set -eu
repo=$(mktemp -d)
git init --quiet --bare "$repo"
cd "$repo"
claim=refs/fixture/owner
delivery=refs/fixture/delivery
a=$(printf A | git hash-object -w --stdin)
b=$(printf B | git hash-object -w --stdin)
git update-ref "$claim" "$a" "" 2>A.log & one=$!
git update-ref "$claim" "$b" "" 2>B.log & two=$!
wins=0
if wait "$one"; then wins=$((wins+1)); fi
if wait "$two"; then wins=$((wins+1)); fi
test "$wins" = 1
old=$(git rev-parse "$claim")
new="$b"
if test "$old" = "$b"; then new="$a"; fi
git update-ref "$claim" "$new" "$old"
git update-ref "$delivery" "$old" ""
test "$(git rev-parse "$delivery")" = "$old"
if printf 'verify %s %s\ncreate %s %s\n' "$claim" "$old" refs/fixture/checked "$old" |
  git update-ref --stdin 2>rejected.log; then exit 1; fi
test -s rejected.log
if git show-ref --verify --quiet refs/fixture/checked; then exit 1; fi
printf 'verify %s %s\ncreate %s %s\n' "$claim" "$new" refs/fixture/checked "$new" |
  git update-ref --stdin
test "$(git rev-parse refs/fixture/checked)" = "$new"
echo "wins=$wins old=$old"
```

### One ticket decision

**BO-07, BO-09, BO-17–19.** Re-expanding the 47 rows of [transition policy](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/tracker/state_transitions.ex#L4-L67) into unique source, target and writer triples reproduces the [archived table](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/docs/research/2026-12-15-aiur-v1-component-review/archive/transition-writers.tsv) exactly.

There are 549 permissions, 102 pairs and 33 writer names. Eight can request `todo` to `in-progress`. This counts permissions only. A [single write helper](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/orchestrator/ticket_transition.ex#L1-L12) still lets callers choose competing outcomes.

The [three-state V1 proposal](https://github.com/aiur-team/aiur/blob/e6024c8b6b13ce27dbc0ce7e1b8ebaf67a68ab81/docs/research/2026-12-15-aiur-v1-component-review/implementation/STATE.md) revises the five [recorded dispositions](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/docs/research/product-decisions.md#L87-L107). Keep only `open`, `in_progress` and `closed`. Display Open, Active and Done. Holds and blockers can coexist at either live stage. Materialize `is_blocked` from versioned dependency evidence. Expose unknown freshness separately and refresh before acting.

Follow [Gas City's distinction between blocking and other edges](https://github.com/gastownhall/gascity/blob/7b8fe12c52201372714904511380f9d423a01ca2/internal/beads/beads.go#L847-L874). Require affirmative delivery evidence for a dependency that promises an artifact, since a cancelled ticket can also be closed. V0 [status labels](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/config/schema/tracker.ex#L39-L42) are optional and single-project. Avoid writing a second lifecycle during a trial.

BO-09 evaluates current tracker facts, policy, holds, claims and evidence once. BO-07 applies only the requested tracker mutation against a current revision. A webhook, timer or operator can ask for the same evaluation.

| Observed event | Disposition and next action | Retry or escape |
| --- | --- | --- |
| Eligible, waiting for capacity | `open`. Record the limiting resource. | Recheck on a resource change or deadline. No worker attempt consumed. |
| Claim and confirmed launch | `in_progress`. Follow the same attempt through review and CI. | Release the compute slot while waiting. Reconcile a lost launch before retrying. |
| Required input or blocker outstanding | Preserve the live state. Show a derived blocker. Name the missing fact and its owner. | Refresh on change and at a bounded deadline. An authorized answer can release it. |
| Explicit hold | Preserve the live state. Show a hold. Retain reason, owner and expiry or manual release. | Resume only on an applicable release or expiry. Recheck eligibility. |
| Final merge, verified no-change or authorized cancellation | `closed`. Record distinct outcomes. Intermediate merges and incomplete epics stay active. | Release the slot. Retry cleanup independently. Reopen only with new authority. |

More lifecycle states can make queues easier to scan. Keep CI, review and landing as separately timed observations. Replay [a delayed dispatch mistaken for missing work](https://github.com/aiur-team/aiur/pull/8868), an intermediate merge and a final merge followed by stale rework.

Require zero false rework launches and exactly one final closure. Compare the next action against current behavior in read-only mode. If the three dispositions hide a decision, identify the missing fact before adding a state.

### Storage and offline reconciliation

The [database comparison](https://github.com/aiur-team/aiur/blob/e6024c8b6b13ce27dbc0ce7e1b8ebaf67a68ab81/docs/research/2026-12-15-aiur-v1-component-review/implementation/STORAGE.md) recommends no mandatory database for one run. Prefer local files, SQLite for demonstrated transaction needs and one shared authority for contested effects.

**BO-16–18, BO-29, BO-32, BO-38, BO-39.** [Gas City](https://github.com/gastownhall/gascity/blob/7b8fe12c52201372714904511380f9d423a01ca2/cmd/gc/init_storage.go#L70-L121) separates its work ledger from local SQLite session and messaging data for eligible configurations, with an explicit exception for remote sessions. Aiur already has [optional PostgreSQL tables](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/instance/lease_store/postgres.ex#L6-L46), [outbox synchronization](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/intent/sync.ex#L1-L10) and an [order-independent reducer](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/intent/reconciler.ex#L1-L58).

Keep local durable receipts beside each run. Derive the fleet view from dated observations. The [existing Rust policy](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/gateway/reconcile_policy.rs#L37-L64) already withholds a single owner when peers disagree at the latest generation. Store only the shared intent needed for takeover where the next owner can read it. Keep prompts, raw logs and sensitive answers out of shared issue summaries.

A disconnected host may finish permitted local calculations. Hold contested starts and writes. On reconnect, apply outstanding pauses and revocations, refresh project identity and claim generation, then look up each unresolved effect at its original destination.

Replay only safe missing effects. A global pause can report which machines acknowledged it. An immediate global guarantee would require live admission for every shared action.

A central database makes global ordering easier but can stop unrelated projects during an outage. Disconnect one peer, pause project A, issue two conflicting queue edits, duplicate an event and restart during reconciliation.

Demand the same resolved order on both peers, visible age and uncertainty, no premature restart of A and continued local work on B. If one invariant cannot hold, specify it before adding shared storage. Keep strict shared budgets separate from eventually consistent preferences.

### Scheduling across machines and accounts

**BO-22–25, BO-28–30.** The [existing capacity policy](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/capacity/policy.ex#L1-L36) separates hard limits, reserve and fallback. Its [reservation ledger](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/capacity/ledger.ex#L3-L38) subtracts holds before the next reading. A local ledger on each machine cannot independently promise the last unit of a shared account.

Use the [single-scheduler approach](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/SPEC.md#L48-L65) within each machine. Coordinate only contested resources across machines. Reuse the [Rust placement policy](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/gateway/placement_policy.rs#L30-L57) as the baseline. It ranks eligible hosts by priority, free slots and input order.

1. Filter by readiness, host limits, provider support, allowed account and task effort floor. Report why a candidate was excluded.
2. Give a free slot to the eligible initiative furthest below its requested share of recent occupied slot-time, breaking ties by queue order and wait age. Lend idle slots when another queue is empty. The share applies across ready work, without a fixed percentage per machine.
3. Deduplicate account aliases. Check each applicable reset window and outstanding reservations. Reserve once per dispatch key, then acquire the work claim. Release unused reservations on a known loss. Reconcile uncertain outcomes before release.
4. Settle once per run using measured usage. A forecast may rank permitted routes. Only an enforced bound can support a hard cap. If strict shared enforcement is required, use a provider limit, disjoint preallocated allowances or one transactional authority. Decline autonomous work when those guarantees are unavailable.

Local ranking can diverge from a global order and starve a low-share queue. Replay two equal-speed hosts with two continuously ready queues at 2:1, then empty the first. Give both hosts aliases for the same account with one remaining unit.

Require at most one commitment, no lower effort, and borrowed slots without transferring protected quota. Reverse the priorities across a reset and measure actual slot-time, wait tails and unused capacity. Choose explicit placement until the acceptable share error and maximum wait are agreed.

### GitHub reads and budget pressure

**BO-02, BO-06, BO-17.** GitHub recommends [webhooks, conditional reads and rate-aware retries](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api). Aiur already [reconciles missed events](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/website/docs-app/apis/github-webhooks.md#L3-L18) and has [standalone cache fixtures](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/packages/gh-access/test/standalone_test.py#L102-L122).

Start with direct reads for a single consumer. Coalesce identical safe requests by visibility scope, repository, query and revision when callers overlap.

Invalidate affected entries after writes. Read live claims, merge decisions and required verdicts from their authority. Keep a reconciliation poll and alert when previously active deliveries fall silent.

A shared cache can delay changes and cost more to operate than the calls saved. Simulate two dashboards reading the same issue, repeat under a different visibility scope, mutate the issue, drop one webhook and request two merge verdicts.

Expect one upstream read for the first pair, isolated scopes, eventual repair within the configured poll interval and two live verdict reads. Compare actual [Core requests and GraphQL points](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/website/docs-app/apis/github-budgets.md#L72-L78), stale answers and time to fresh data at equal load. The real fraction of overlapping eligible reads remains unmeasured.

## Human decisions and agent communication

### Optional Executor and Request

**BO-15, BO-36, BO-78.** An agent opens a **Request**. A user or authorized Executor answers with a **Command** bound to its revision.

The proposed Request Service owns `request.open` and `request.respond`. The Request Widget, CLI, conversation and `/aiur-request` skill refer to the same ID. BO-08 Request Intake handles proposed work separately.

Retain the [existing serialized decision writer's persist-before-notify rule](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/decision_store.ex#L1-L29). Use one authority per Request across clients. Separate accepting a Command from executing it. Keep the responding identity, scope, revision, content digest and receipt.

A superseding revision invalidates earlier authority for that change. If required decision history is unavailable, hold that handoff, as in [the prior store outage decision](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/docs/research/product-decisions.md#L77-L85). Never consume a worker retry for that refusal.

Use an ordinary agent session and a coordinating skill for the Executor. List unresolved actions by owner, evidence, deadline and next permitted step. A listener can continue routine work from durable facts. The [existing wake inbox](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/executor_wake_inbox.ex#L18-L50) helps recover notifications, while the owners hold the recoverable state.

An always-present supervisor can interpret ambiguous requirements earlier. Disconnect it after delegation, complete one ordinary change and race a user and an authorized Executor on a second Request.

Lose the successful response and retry from another client. Require one accepted Command, a visible conflict, no repeated effect and continued ordinary work. Compare human minutes with a continuously staffed session. Delegable decision classes still need explicit project policy.

### Khala, notifications and proof of consumption

**BO-16, BO-18, BO-35, BO-49–51, BO-66.** Use native in-session messaging when it targets the right session. Reuse Khala for a shared human and cross-provider history. The [listener package](https://github.com/aiur-team/khala/blob/8976644782a667ea4f0872ab1a8b45724b703ba0/packages/listener/README.md#L10-L16) and [settings](https://github.com/aiur-team/khala/blob/8976644782a667ea4f0872ab1a8b45724b703ba0/docs/settings.md#L24-L36) describe direct pings in Async and silence in Mute.

The [user guide](https://github.com/aiur-team/khala/blob/8976644782a667ea4f0872ab1a8b45724b703ba0/docs/user-guide.md#L96-L102) describes Async differently and [excludes per-message read status](https://github.com/aiur-team/khala/blob/8976644782a667ea4f0872ab1a8b45724b703ba0/docs/user-guide.md#L139-L141). Treat actual wake support as a property of the installed harness.

Preserve [Aiur's mode selection](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/agent_queue.ex#L25-L47) and [event retention classes](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/website/docs-app/concepts/message-bus.md#L36-L49). Keep the message at its origin. Track a stable message and recipient separately from each attempt to deliver it.

A channel acceptance, a wake, a provider acknowledgement, a confirmed turn that consumed the instruction and a completed action are distinct observations. Show unknown where the provider cannot supply proof. A chat reply never grants a claim or supplies an approval by implication.

Tracking every chat read is intrusive and expensive. Require consumption evidence only for actionable handoffs. Send a changed requirement, drop its acknowledgement, switch accounts and reconnect with Mute active.

No second delivery to a new identity, unwanted wake or inferred completion is acceptable. Repeat with a direct ping in Async. If native receipts cover the cross-provider case, remove that delivery adapter. Determine which backends can actually identify a consuming turn.

### Roles and skill delivery

**BO-01, BO-40–42, BO-55.** Use the [Agent Skills progressive disclosure format](https://github.com/agentskills/agentskills/blob/83021e2be457a9b6679148719c1f6074f0ad975e/docs/specification.mdx#L216-L224). Generate the proposed `/aiur` directory from installed operations, with action descriptions, requirements, an example and a link to the component skill.

Keep research, planning and diagnosis as focused instructions where native tools suffice. Direct use needs no role. A role selects guidance for one step and grants no permissions.

The [current gate](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/agent_runner/skill_gate.ex#L3-L30) lists overflow on demand and skips its local check on remote workspaces. [Delivery tracking](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/agent_skills/delivered.ex#L17-L41) remembers names. Verify required content at the target using the active role, session and content digest.

If unavailable, explain the exact item and hold only that step. Check actual output separately using the tested revision. Treat a role change as a change of inputs.

Automatic inclusion improves discovery but consumes context and can stall work, as [the preload issue](https://github.com/aiur-team/aiur/issues/8832) illustrates. Compare direct delegation, a short index and a focused skill on one duplicate report and one required QA step.

Resume on a different host with a changed file under the same name. Count discovery, complete delivery, task success and input tokens separately. Drop optional guidance if it adds cost without correcting an observed miss. The minimum useful role set is unresolved.

### Configuration, policy and execution

**BO-21, BO-54, BO-62.** V0 [chooses a project file or a user file](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/config/provenance.ex#L1-L29) and [retains a valid configuration on rejected reload](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/workflow_store/reload_rejection.ex#L1-L15). A repository-wide workflow file like [Symphony's](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/SPEC.md#L23-L28) works for a whole service. Independent packages should accept typed options directly.

- The component owns its defaults, validation and enforcement. Project policy names mandatory review and capabilities. Host permissions and spending limits can only tighten what a run may do.
- A selected configuration loader resolves ordinary preferences from component defaults, shared profile, project and run, in increasing precedence. Keep machine-only settings separate. Preserve unused sections. Reject invalid active keys and conflicting declarations.
- Record the effective configuration digest and each value's origin. Show desired and applied revisions separately on resume. Keep secrets as references. An optimizer can recommend a change for a measured trial. Applying a permanent change requires the policy owner's authority.

A central schema finds more typos in one pass. Offer whole-project validation separately. Run prewarming alone with invalid unrelated provider options, then try a malformed active option and an override above a machine cap.

Require identical direct and composed settings for valid inputs, rejection of the invalid override and one visible reload error. Add a key only after identifying two workflows that need different choices.

## Workflow, release and measurement

### Composition and recovery

**BO-09, BO-16–19, BO-34, BO-64.** [Today's workflow host](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/workflow_engine.ex#L1-L28) joins project services. [Claude workflow replay](https://code.claude.com/docs/en/workflows#resume-after-a-pause) and [Codex thread resume](https://github.com/openai/codex/blob/b0e2a7c8fc160e6bd1fead67665ae899b671854f/sdk/typescript/README.md#L98-L105) have different semantics, as the [interoperability study](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/docs/research/2026-11-29-native-workflow-interoperability.md) records.

Delegate a complete step to a native workflow when it preserves its limits and evidence. Compose only real prerequisites, independent branches, joins, decision waits and explicit rework. Skip a general script translator.

Pin a recipe revision. Key each logical action by project, subject, purpose and input revision. Keep delivery IDs and attempt numbers separate. Persist intent before the effect.

An accepted action with no observed result waits for a destination lookup. One owner budgets retries per step, with bounded backoff and a deadline. A changed requirement creates a new revision and invalidates only affected downstream outputs.

| Interruption | Smallest recovery | Failure that reopens the design |
| --- | --- | --- |
| No first event | Check the existing provider handle and startup deadline. Group repeated failures by host, provider and account. | A second launch while the first is live, or all healthy accounts paused |
| Two checks finished before a restart | Restore both receipts by revision. Resume at the outstanding Request. | Either completed check runs again or the approval is assumed |
| Timeout after a queue edit | Compare the intended revision with the destination. Return the observed receipt. | The edit is applied again or an unknown outcome silently disappears |
| Stale completion after rework | Retain it on the original attempt. Re-evaluate only dependent work. | A stale success advances the new revision |

[Temporal activities](https://docs.temporal.io/activities) are an alternative when long-lived distributed recovery dominates. Try the two-check restart with a native workflow and saved receipts first. Keep the simpler route if it passes.

Reconsider durable orchestration only when real waits exceed the provider's retention or require cross-host ownership that the receipts cannot preserve.

### Review, merge and deployment

**BO-06, BO-10, BO-11, BO-14, BO-34, BO-43, BO-57.** Retain the [TypeScript review rules](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/priv/workflow_engine/review_policy.mts#L28-L57) and [head-specific pre-PR checks](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/pre_pr_evidence.ex#L1-L30). Local evidence [can currently be a simple pass field](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/agent_runner/required_evidence.ex#L37-L65). Pin the tested head, scope, verifier and artifact digest before accepting it across hosts.

Preserve required human review, explicit changes requested, branch protections and mandatory checks. An agent can suggest a diagnosis. It cannot waive a required check.

The [retrospective](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/docs/research/2026-12-03-aiur-retrospective/10-what-worked.md#L20-L29) credits automatic conflict updates with reducing manual work. Keep that path where policy permits it. A changed head must still pass current checks.

Prefer the [repository merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue). Verify the target and landed commit after a timeout. A previous green [can remain visible during an incomplete observation](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/main_watch/state.ex#L12-L21). Show its revision and report the new tip as unverified.

A final merge frees the ticket slot. A delivery that includes deployment still needs the expected build observed on its target and a passing smoke check.

A local queue can serve repositories without native support. Have one writer per target. Move the head after approval, cancel a required check, then lose the response to a later valid merge.

Require fresh evidence, one merge and separate deployment status. A stale deployment must fail the delivery test even if the PR merged. Measure time awaiting review, checks and landing before building queue logic. Slow CI may dominate.

### Observability and analytics

**BO-05, BO-22, BO-31–33, BO-61.** Keep [optional telemetry](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/run_telemetry.ex#L1-L9) independent of [durable usage accounting](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/usage_ledger.ex#L1-L10). Import native traces when they identify the provider event and run. Preserve [counter scope and epoch](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/usage_envelope.ex#L26-L53).

Count cumulative readings by their deltas within an epoch. Deduplicate mirrored events. Retain missing values, corrected records, cached-token semantics and the rate table used for estimates.

Record original intake time, unique task, attempts, resumes, queue and setup intervals, verifications, final delivery, retries, interventions and unresolved age. Use one reducer for CLI, SDK and dashboard. Keep elapsed time distinct from summed parallel worker time.

Report unsuccessful tasks in the denominator and still-open tasks at a common cutoff. The [earlier interim analysis](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/experiment-analysis/8716-p1-simplify/README.md#L12-L29) describes 22 after observations with three censored in its table. Treating all 22 as completed would distort interpretation.

A shared analytics service can standardize reporting at the cost of another dependency. Begin with saved observations and an offline reducer. Replay a duplicate usage event, a reset, a truncated stream and one open task twice.

Require identical totals across clients, explicit coverage gaps and no winner for incomparable inputs. If provider exports alone reproduce the same accounting, retire duplicate collectors. The usable coverage of cached-token and intervention data remains open.

## Reuse the dashboard and validate adoption

### Open Game Maker

**BO-40, BO-47, BO-48, BO-58–60.** Preserve the [division of responsibility](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/docs/research/product-decisions.md#L46-L53). Aiur owns ticket data, ordering, selection and shared views. Open Game Maker (OGM) owns game membership, media, its Glass theme and authorized product actions.

**Checks run.** From a clean source export at the review revision, the [host projection tests](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/browser/scripts/build-activity-host-projection.test.mjs) and [packed browser fixture](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/browser/scripts/build-activity-packed.mjs#L15-L115) passed with Node 24.22.3, Playwright from the website and Chromium 156 on Linux.

The synthetic host packed Activity and Ticket Detail, mounted two repositories with ticket 42 and exercised List, Kanban, Timeline, Build Order, paging, stale responses, keyboard focus and dialog width at 390 pixels.

These checks used fixture data and a resized browser. Real OGM integration, mobile hardware and published registry availability remain unverified.

Run from `src/browser` with the repository's browser dependencies installed.

```sh
node --test scripts/build-activity-host-projection.test.mjs
AIUR_ACTIVITY_BROWSER=/usr/bin/chromium npm run test:build-activity-host
```

The [Build Order review renderer](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/packages/aiur-build-order/src/review.js#L12-L28) accepts the document alone. Against the [committed fixture](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/packages/aiur-build-order/fixtures/build-order.v1.json), adding `{ compact: true, selectedTicket: 'BO-001' }` to packed `aiur-build-order` 0.1.0 gave identical output to the default for both `renderReview` and `renderGraph`. A direct import swap would miss that customization.

Separate native views can fit a product better. Compare the same packed dialog first in a plain host, the Aiur dashboard and one authorized OGM screen. Require matched selection, keyboard and error behavior.

If game-specific branching leaks into the shared component, keep the controller and supply the view in the host. Pin the old import for rollback. A wrapper mounting a fallback cannot count as adoption.

The [historical OGM worksheet](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/docs/research/2026-12-15-aiur-v1-component-review/archive/ogm-proposals.md) and [integration map](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/docs/research/2026-12-15-aiur-v1-component-review/INTEGRATIONS.md) describe fourteen separate decisions, all subject to consumer review.

| ID and proposal | Proposed owners | Boundary and smallest rejection test |
| --- | --- | --- |
| 01 Ticket Detail | BO-59 | Pilot the controller and themed dialog. Switch projects while the first read is delayed. Reject a stale title or lost focus. |
| 02 Activity views | BO-58 | Keep card media and review actions in host slots. Retain the existing board until grouping and phone paging survive. |
| 03 Combined activity | BO-58 | Aggregate only authorized project results and preserve unticketed jobs. Revoke one membership mid-page. Remove only its rows. |
| 04 Build Order | BO-40 | Add controlled selection only if the host cannot supply it. Verify compact display and selected node before deleting a copy. |
| 05 Conversation | BO-60 | Adapt the host to [the mute callback](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/packages/aiur-conversation/src/composer-controller.mjs#L218-L233). Test mute, cancel and a reconnect during send. |
| 06 Request | BO-15 | Keep a themed adapter over the sole responder. Race answers across two clients and require one accepted Command. |
| 07 Typed client | BO-44 | Replace backend-specific expressions with typed calls. Swap the backend and replay a cursor without extra rows. |
| 08 Change delivery | BO-50 | Exchange an instruction ID and consumption receipt. A lost acknowledgement must never become an invented read. |
| 09 Decision history | BO-15 | Keep game decisions in OGM and link authorized Commands. Close a ticket with one unresolved choice and preserve the question. |
| 10 Evidence and release | BO-43, BO-11, BO-57 | Match the artifact served to the reviewed digest. Fail a rollout and verify the previous build still works. |
| 11 Consumer upgrades | BO-77, BO-43 | Pin per consumer. Upgrade only one of two fixtures and roll back without changing the other. |
| 12 Project setup | BO-54, BO-77 | Reuse staging and clean installation outside the workspace. Generate an unrelated project without game dependencies. |
| 13 Embedded reviews | BO-60, BO-15 | Require an approved design revision. Replace a pending preview and reject the old answer after reconnect. |
| 14 Fork and contribute | BO-17, BO-11 | Leave the playable fork and merge rules with OGM. Move the target during preview. Recheck before accepting and keep a decline harmless. |

Rows 09 and 11 need public representative fixtures. No OGM proposal adds a factory prerequisite. Run the independent Configuration and Workspace Prewarming experiment separately from the UI pilot.

### Terminal access, documentation and artifact handoff

**BO-52, BO-56, BO-63.** Keep the terminal's [refocus behavior](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/pane_manager.ex#L237-L254) for live conversations. Let an offline reader open saved results without attaching to a session. Preserve [product-specific search](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/website/docs-app/.vitepress/config.ts#L19-L38) and show the package version required for each operation.

A single hosted viewer makes updates simpler but blocks offline review. Try opening the same result from a terminal and its documented example with live panels unavailable. Require identical evidence and no new agent process. Keep a plain file reader if it suffices.

The [artifact handoff study](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/docs/research/2026-12-15-aiur-v1-component-review/studies/round-2-skill.md#L129-L144) highlights ambiguous timeouts. Prefer a native link or a one-shot skill. Lose the reply after a destination changes. If the original revision cannot be checked, stop automatic retries and expose the uncertain outcome.

### Small screens, speech and hardware

**BO-66, BO-68–76.** Preserve the [standalone relay](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/packages/aiur-push-relay/README.md#L1-L6), [voice receipt distinction](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/voice_conversation/receipts.ex#L1-L16) and [Stream Deck sidecar](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/packages/streamdeck/README.md#L1-L14). Prefer native notifications and speech where interruption, language, privacy and timing requirements are met. Enable an optional provider only for an observed gap.

A device can show a dated summary or hand off to the full review. A user confirms a write against a fresh project and revision. Separate pairing, notification, playback and action authority. Revocation applies to the individual device. Network acceptance and a spoken draft cannot establish consent or delivery.

A dedicated watch client may shorten urgent responses. Revoke a paired device while an answer is pending, then correct an interrupted voice instruction and switch the selected project before pressing a hardware key.

Require zero stale effects. Defer the dedicated client if a native deep link completes the same task as quickly with equal evidence. Test on actual hardware before claiming parity.

## When is a shell enough?

**Bash can implement a V1 component.** For BO-52 and BO-65 compare a Bash terminal command with the existing native path. Use Bash for bounded operations such as BO-26 checkout or BO-77 install checks. Keep shared decisions and receipts at the typed owner. Compare all 78 options in the roadmap.

In 40 local blocks, inspecting a detached tmux pane took 8.78 ms median with Bash, 8.36 ms with Rust, 55.08 ms with fresh Node and 5.56 ms inside Node. Prefer direct calls from an existing process. Exact matching requires validating the returned session identity even on exit zero.

The [eleven-repository study](https://github.com/aiur-team/aiur/blob/b542417a692f5a172622d430c5eaba68d5b7be59/docs/research/2026-12-15-aiur-v1-component-review/studies/shell/README.md) found that files declaring Bash accounted for 4.42% of measured source lines in gstack, 1.56% in Gas Town, 1.07% in Gas City and 0.05% in Symphony. These counts include tests. They miss shell embedded in other languages and sourced fragments without an interpreter declaration.

Aiur measured 1.35% by the same rule. Its launcher alone has another 9,663 lines of shell fragments. A shell entry point can hide substantial work.

In a [local test of 600 Git calls](https://github.com/aiur-team/aiur/blob/b542417a692f5a172622d430c5eaba68d5b7be59/docs/research/2026-12-15-aiur-v1-component-review/studies/shell/launch.md), a compiled Rust forwarder saved a paired median of 0.30 ms over Bash. Direct Git had the lowest median. Measure the full request before adding a binary for launch speed.

[Git preserved interrupted edits](https://github.com/aiur-team/aiur/blob/b542417a692f5a172622d430c5eaba68d5b7be59/docs/research/2026-12-15-aiur-v1-component-review/studies/shell/worktree.md) and refused ordinary removal of a dirty checkout. Before unattended cleanup, require proof of ownership even for a clean directory at the expected revision. Prefer TypeScript for a portable caller and Rust for missing native process guarantees.

## Guardrails against growth

**BO-12, BO-77.** The earlier [size reconstruction](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/docs/research/2026-12-15-aiur-v1-component-review/archive/architecture.md) used a different revision. At the reviewed SHA, counting newline bytes over the files returned by `git ls-files src/lib` produced 482,834 across 3,296 files. Of these lines, 64,953 are under `src/lib/aiur/orchestrator/` and 55,353 under `src/lib/aiur_web/`.

A 90% cut to that tree leaves roughly 48,283 lines. Keeping the entire web tree unchanged would already exceed that budget. The web tree includes APIs and channels. Preserving dashboard behavior alone may cost less. The scope excludes packages, tests, assets and scripts, so it cannot establish a repository-wide saving.

The [V0 manifests](https://github.com/aiur-team/aiur/tree/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/components) declare 67 IDs and 306 unique directed `requires` relationships. Counting only that field, 39 entries require configuration. The [runner](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/components/agent-runner.json) requires ten directly and reaches eleven in total.

Four groups contain cycles when each member can reach every other member over required edges.

| Group | Candidate cut | What would rule it out |
| --- | --- | --- |
| Orchestration and workflow engine | Have the workflow emit a requested action to a host adapter. | The step cannot recover without importing orchestration state. |
| Sandbox and workspace | A caller supplies a prepared path and a required isolation policy. | The sandbox must create the workspace to enforce that boundary. Keep that path integrated. |
| Control CLI and launcher | Publish the operation in its owning package. Let a thin launcher select it. | The installed command cannot diagnose a missing runtime without loading the entire factory. |
| Event bus, identity, signal and web kit | Pass typed facts and actor references through the host. Render only in the view. | Headless delivery loses an authorization check or durable evidence. |

These counts describe declared dependencies. Reproduce the census from a clean checkout of the reviewed revision with Node.

```js
import { readFileSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const files = execFileSync('git', ['ls-files', '-z', 'src/lib'], { encoding: 'utf8' })
  .split('\0').filter(Boolean)
for (const root of ['src/lib/', 'src/lib/aiur/orchestrator/', 'src/lib/aiur_web/']) {
  const paths = files.filter(file => file.startsWith(root))
  console.log(root, paths.length, paths.reduce((n, file) =>
    n + readFileSync(file, 'utf8').split('\n').length - 1, 0))
}
const graph = new Map(readdirSync('components').filter(name => name.endsWith('.json'))
  .map(name => JSON.parse(readFileSync('components/' + name, 'utf8')))
  .map(row => [row.id, new Set(row.requires)]))
const edges = [...graph.values()]
const reach = (name, seen = new Set()) => {
  if (!seen.has(name)) {
    seen.add(name)
    for (const next of graph.get(name)) reach(next, seen)
  }
  return seen
}
const groups = new Set()
for (const key of graph.keys()) {
  const group = [...reach(key)].filter(peer => reach(peer).has(key)).sort()
  if (group.length > 1) groups.add(group.join(' '))
}
console.log(graph.size, edges.reduce((n, row) => n + row.size, 0),
  edges.filter(row => row.has('config')).length,
  graph.get('agent-runner').size, reach('agent-runner').size - 1, [...groups])
```

Start with the existing [file ownership](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/scripts/check-components.py) and [size checks](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/scripts/check-file-size.py). For each extraction, name the consumer, required guarantee, replaced writer and removal condition. Test the real package outside the workspace.

Count remaining legacy code, wrappers, maintained implementation and scripts across languages. Report generated, third-party and test size separately. Distinguish deliberate feature removal from equivalent coverage.

Too many rules create another approval queue. Report growth and suspected duplication for review. Reserve hard failures for conflicting owners, new forbidden cycles and broken contracts.

Replay one file split, one second writer and one useful feature. Reject the check if it credits a move as deletion, misses the conflicting writer or blocks legitimate independent work. Remove checks that add delay without catching relevant regressions.

## First evidence to collect

1. Measure time without progress while eligible work and a free slot coexist. If close to zero, investigate review and CI waits before rewriting scheduling.
2. Recover one supervised standalone run after caller loss. Use it on the next isolated V1 task only after the same verifier passes without the initiating session.
3. Demonstrate a safe handback between two machines with one delayed publication. Until that passes, keep shared effects on the currently authorized path and use the new decision function in observation mode.
