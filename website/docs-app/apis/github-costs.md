# GitHub per-caller costs

## Dashboard attribution

The GitHub usage caller table groups requests made in the Units, Commands, Build,
Features and Analytics page contexts under `dashboard:<page>`. Background
polls keep their own caller names. Page reads use the daemon's shared projections
and issue bodies.

The open-ticket listing deposits those bodies under the same
resource keys and is attributed to `open_ticket_listing`. Queue writes retain
the page that initiated them. Daemon reconciliation has its own callers.

## Changes Aiur makes itself

There is a third path, and it is the cheapest one: a change Aiur makes.

For a draft with current [agent review](/reference/merge-policy#agent-review), Aiur marks it ready at handoff. The GraphQL write is attributed to `agent_review_mark_ready`.

For a no-open-PR no-op or stalled `ci-wait` ticket, recovery checks the branch, then `RecentMergeStore`, then uncached GitHub Search. Stalled CI-wait recovery also looks for closed-unmerged PRs. Search errors trigger bounded retries before generic missing-PR recovery.

Terminal CI-wait handoff uses the shared open-PR listing to check for a replacement. When the worker account is configured, it reads issue comments to find the latest worker workpad. A stalled-ticket recovery caches the destination with its terminal PR evidence for retries.

An accepted blocking decision answer is mirrored to its ticket with a stable action marker, so retries do not duplicate comments. If no agent is running, Aiur keeps the answer pending and includes it in the next session's launch prompt.

Sparse merge events that omit the merger login trigger one `GET /pulls/{number}` in the merge tracker task, attributed to `merge_attribution`. Events carrying the login need no read; failed or unattributed reads retain the critical attribution alert.

Merge state writes appear under `merge_reconciliation` in caller accounting.
When a quota hold interrupts terminal label cleanup, reconciliation retries
the write on a later poll with backoff, including for issues GitHub already closed.

Setting `PUT /api/v1/<ticket>/spend-cap` resolves that issue once through the existing `issue_by_id` read before it stores a repository-qualified tracker identity. Reading or clearing an existing cap is local and adds no GitHub request.

Idle restacks use delivered PR facts and the agent credential file, with cached GitHub helpers cleared. Push propagation uses exact-head leases for fast-forward commits. Each direct dependent’s push advances the cascade; conflicts write rework and a path comment ([restacking](/concepts/build-orders#restacking-after-a-squash-merge)).

Stacked-base checks use held dependency edges without the dispatch-age cutoff and PR facts delivered within 24 hours. Missing evidence restores the integration base; no remote reads are added ([ticket lifecycle](/concepts/ticket-lifecycle#build-queue)). A stale queue [lists open issues](/concepts/build-orders#queue-cost) as `build_queue_open_issue_list`.

Queue progress retains existing CI and merge facts; boot CI heads bind to local PR identity. Watched approval blockers use conditional review reads once per half observation age. Closure uses delivered PR evidence, leaving poll-only mode pending. Missing identity waits for held PR evidence. No new CI polling or saving is claimed.

Pending `--after` Commands use `pending_commands`: one read per blocker at request, one per trigger (that ticket's `pr.merged` or agent `done`/`cancelled`) within one cached minute, and one at boot. No timer reads.

Build queue closure uses `build_queue_observe`. Optimistic blockers use `optimistic_guard_read` after the observation age, grace expiry or a PR event. `optimistic_guard_approval` checks approval on the current head and mergeability; parked dependent labels are confirmed before release.

Adding to a list checks prior members' closure only when none appear in the current open-issue listing. It uses cached closure evidence where available and stops at the first member whose completion cannot be confirmed.

Parking uses `optimistic_guard_draft` and `optimistic_guard_comment`. Failed writes retry from the journal. No saving is claimed.

Build queue writes use `build_queue_label_post` / `build_queue_label_delete`; guard GETs use `build_queue_write_observe`. Writes are paced by `build_queue.max_writes_per_minute` (default 20). Retries schedule reconciliation without blocking the queue.

Withdrawal removes only `agent:todo` after holding dispatch and proving it unclaimed; `agent:queued` remains. See [request costs](/concepts/build-orders#queue-cost); no saving is claimed.

CI-wait recovery uses the [failure digest](/apis/ci-failure-evidence) and Actions attempts (`ci_recovery`). Observed test failures may be retried up to the per-head limit. A same-input pass records suspected-flake evidence through the landing-watch issue recorder.

Landing-watch degraded-runner classification reads failed Actions job logs. When a job has a compile step, it also reads up to five recent successful main push runs and their steps to compare against that job's median. These bounded reads use `landing_watch_runner_degradation` and are memoized per poll; they claim no quota saving.

Drafts are ineligible for recovery. Changes-requested PRs get one attention. Cancellation-only checks and empty check lists use the [workflow recovery policy](/apis/ci-failure-evidence).

The landing watcher uses `landing_watch_cancelled_ci` to check the latest `ci` run for red armed or approved PRs, revalidate the head, and request a whole-workflow rerun when job evidence confirms a timeout.

Failed CI leaves queued or auto-merging approved heads in `ci-wait`. New heads wait with blocking attention until review.

Reruns default on. The limits are `agent.ci_recovery_max_per_head` (2), `agent.ci_recovery_max_per_poll` (5) and `agent.ci_recovery_max_per_hour` (20). Disable with `agent.ci_recovery_enabled: false`. Hourly cap shared across tickets and restarts.

Attempts are journaled before writes; queued PRs are left alone. Recovery does not update the base. A run GET returning 403/404 or a denied rerun POST raises one attention. Failed checks may still route to rework. Cancellation and missing checks stay in CI wait.

Three failed CI/rework handoffs per PR raise one attention naming tests and hold further rework/fallback wakes. The Executor fixes or reruns the current head until all required checks pass, releasing the hold and resetting the cycle count. Acknowledging the alert alone does not release it.

Rework handbacks also read classified PR conversation comments once to catch trusted change requests newer than the last formal review. Automatic end-of-turn handbacks use the same current-head evidence and feedback checks as tool-requested handbacks.

A rerun not observed within ten minutes raises attention. Journaled attention holds avoid repeated recovery reads; normal CI polling continues. No saving is claimed.

Runner-queue reporting reuses the open-PR observations already fetched by the landing watcher and adds only the queued workflow-run listing. At the current queue depth this is one Actions REST page per poll. Caller: `landing_watch_runner_queue`; Actions read required. This makes queue pressure visible; it claims no saving.

The landing watcher reads GitHub Actions check suites for the current queue head merge-group commit once per poll (`landing_watch_queue_head_suites`, Checks read). An overdue head is revalidated before recovery with a fresh PR observation and another suite read.

Recovery mutations are attributed to `landing_watch_queue_head_dequeue` and `landing_watch_queue_head_auto_merge`.

A rework handback with no commit since the blocking review reads the PR body's GraphQL `lastEditedAt` once, attributed to `rework_body_edit`, so a body-only fix can pass the [rework guard](/concepts/ticket-lifecycle).

The read costs one GraphQL point per handback attempt and never runs on a poll. Handbacks with a new commit skip it; a failed read counts as no edit.

When handoff evidence is stale, the daemon may apply a validated workspace-staged PR body through `agent_handoff_body`, then re-reads the PR to confirm the stored body and head before allowing handoff.

Orphan-claim recovery reads mergeability and reviews before revalidating the issue. One label-set write replaces the orphan phase and updates an explicit `status:in_progress` when returning the ticket to ready. Aiur verifies GitHub's returned labels before commenting or waking the Executor.

Before an approval sends an orphan to `ci-wait`, recovery reads the cached issue timeline (caller `orphan_release`). A rework label added after the latest approval keeps the ticket in `rework`.

Terminal cleanup uses the normal issue comment write to warn about large
workspace outputs before retention. See [Closed workspace trash](/concepts/workspaces#closed-workspace-trash).

The write response supplies this state without another read. Two consequences:

| Situation | What happens |
| --- | --- |
| Feature membership changes | CLI or agent joins write `feature:<slug>`; leaves remove it. Calls, including label creation, use `build_queue.max_writes_per_minute` and a 200/hour cap. Human labels become journaled joins/leaves through History without extra reads. Imports are exempt; backfill joins wait for explicit release even after CLI confirmation, including when projection first observes the join after confirmation. |
| A view is showing the resource | It updates from the write, with no API call of its own, and before any webhook for that change could arrive. |
| The webhook for that change arrives | It is recognised as already handled and wakes nobody. An agent is never re-woken by its own comment or its own review reply. |
| A label or a close is delivered | It reconciles state rather than waking anybody, so an orchestrator label write cannot wake the agent that state belongs to. |

Suppression here is per resource **and per version**, as above. A later edit of that same comment moves its `updated_at`, so it wakes the agent normally.

Where GitHub's answer cannot name a version — the label endpoints return the label array and nothing else — Aiur keeps the state but suppresses nothing. The resource's next genuine change is never swallowed.

Such a write still records the marker of the snapshot it was applied to, rather than recording nothing. That is what keeps "a delayed delivery carrying older state is refused" true afterwards: staleness is judged against the marker on the record, so a record left unmarked would accept every late delivery instead of refusing the old ones.

A label write also corrects the labels on the issue Aiur already holds, and does so as one indivisible step. Reading the issue, changing it, and writing it back as separate steps would let a delivery that landed in between be overwritten by the older copy — including its `open` or `closed` state.

A write that fails records nothing.

Main watch debounces base Actions deliveries for two seconds. At the default 120-second cadence, commit lists use GitHub ETags (unchanged responses are free `304`s); push and merge_group run censuses continue. Run fingerprints reuse completed checks until changed, while run and commit dates bound pagination.

Landing-watch failure classification reuses completed base-run jobs for two
minutes per head and attempt, then revalidates them with GitHub's ETag. A new
attempt or updated run fetches its own evidence. The daemon keeps extracted
test paths by completed job ID, so later polls can reuse them without another
log download.

Flake issue comments are read for open candidates with comments
or an unknown comment count. The daemon revalidates those lists per issue.

CI recovery reads an in-flight rerun only when fresh failure checks can affect
the recovery outcome. Those reads back off for a minute per head and run and
revalidate with the run's ETag. Rerun writes still check the current GitHub state.

Main-watch matches push or merge_group runs to the landed SHA and queue base. In single-page listing fixtures, the cold 20-SHA census uses 43 reads, and one changed SHA uses five. Startup uses one permission probe. Reconciliation caps transport calls at 64, including [additional Actions pages](/apis/github-polling#poll-cadence).

Incomplete reads retain the last known state and mark it unavailable.

Failure events carry tests, flake classifications and suspects. Evidence uses existing CI callers. Associations use `main_watch_suspects`, App permission checks use `main_watch_permissions`, and canary reruns use `main_watch_canary`.

When filing or updating a fixer, main-watch also reads failed-attempt jobs and
logs, merged PR files and repository contents. These reads share the 64-call
reconciliation cap. Job listings use `ci_recovery`; logs, PR files and contents
use `main_watch_fixer_evidence`. Incomplete reads are reported as unknown.

An incomplete ticket gets one evidence retry on a later reconciliation.
Evidence collection reserves eight calls for the ticket write and label setup.

The watcher caches App permissions for its lifetime. A PAT rerun with GitHub's explicit token permission refusal raises `system.github.actions_write_unavailable` and pauses reruns for 15 minutes. The next eligible rerun can renew the pause or resolve the attention. Other HTTP 403 responses keep their usual classification.

Main-watch reruns failed jobs once per commit when one test fails and its path was untouched. Digest evidence and Actions write permission are required; incomplete or changed paths skip it. Callers: `main_watch_commit_files` and `main_watch_single_test_rerun`. A pass feeds same-commit recovery; a failed rerun stays red for the fixer. No saving is claimed.

An idle completed head or any active watched run suppresses canaries; an eligible cancellation without write permission raises one persisted attention. Status distinguishes a running, unavailable or absent watcher and shows retained SHA and completed-run age after errors or poll crashes.


## Experiment window evidence

`aiur experiments events` reads merges, releases, tags, incidents and Actions through telemetry's quota-accounted transport as `experiment_window_events`. Errors and page caps mark GitHub incomplete; frozen reads are local until refresh or window/source changes.

Each of five sources permits ten pages: at most 40 GraphQL page requests and 10 REST page requests, before transport retries. GraphQL points depend on the query; `rateLimit.cost` supplies the actual charge.

Measured on aiur-team/aiur, 2026-10-12, with a 48-hour merge/Actions range: eight GraphQL pages cost 12 points (176 merges, nine releases and 137 tags across repository history, zero incidents); four REST pages returned 311 runs. This read-only census used the shipped query shapes; no saving is claimed.

Delivery-speed lifecycle metrics use the same caller. Three searches cover the creation cohort and older tickets that are open or closed since window start. Each search permits ten pages.

Aiur reads issue timelines in batches of ten with at most four concurrent reads and a 60-second limit on starting detail reads. Failed or capped reads and timelines that disagree with current labels or issue state mark coverage partial.

## Daemon local merge queue

Opted-in repositories use open-PR observations and uncached merge facts before
testing and again before landing. Decision requests use `local_merge_queue`.
Native auto-merge withdrawal uses `local_merge_queue_withdrawal`.

A tracked PR must pass a conditional ticket-state read before Aiur requests
live merge facts. Each facts read permits up to 16 requests. A poll starts
up to four candidates across free lanes. A held candidate waits five minutes
before the queue reads it again.

The daemon reads the base and legacy check summary with Contents permission
and active rules with Metadata permission. It accepts the private-plan limit
only after confirming an unprotected base. Gates use local CI report intake.

The daemon fetches pinned Git refs and fast-forwards the tested base with an
exact Git lease. See [local queue configuration](/reference/merge-policy#local-merge-queue).

## Operator PR merge command

`aiur pr merge` uses the operator's stored `gh` credential in its standalone process; it never sends that credential to the daemon. Its direct GitHub reads are outside the agent guard ledger. No quota saving is claimed.

Before and after premerge checks it reads the PR, current-head check rollup, linked-ticket labels, paginated paths and reviews, applied rules, protection and base ref. Incomplete observations fail closed.

Reviews use each reviewer's latest decision. An approval must match the current head; changes requests refuse for every identity. A requested operator approval is pinned and reread.

A merge-queue rule routes the pinned head through GraphQL enqueueing; it never authorizes a direct bypass merge. Without a queue, squash merge pins the reviewed head. The ledger distinguishes enqueueing from observed merges.

The daemon independently verifies the configured repository, PR head, base and merge SHA against GitHub before publishing `system.pr.merged`; caller-supplied actor data is replaced with GitHub's merge attribution. See [the command reference](/reference/cli#pr-merge).


## Change-class approvals

The landing watcher classifies the paginated PR file listing it already has.
For an eligible class, it validates file modes and blob SHAs against the head
tree and rechecks the base and head before approval. It verifies the
reviewer identity and posts approval under `landing_watch_exempt_review`.

The daemon credential reads merge facts and
enqueues the expected head under `landing_watch_review_policy`.
See [automatic approvals](/reference/merge-policy#automatic-approvals-by-change-class).

## Label catalogue

`label_catalogue_refresh` lists the repository's labels (`GET /repos/{owner}/{repo}/labels`, 100 per page) once at boot and hourly after that. Features rows take their names from these descriptions, including features whose tickets have all closed. That costs about one Core point an hour for repositories with up to 100 labels.

## Measured feature epics

The feature worker uses the quota-accounted transport as `experiments_auto`:
one labelled-issue page hourly (100 rows; a full page is incomplete),
and one `/issues/{number}/sub_issues` page per tracked epic hourly. Merge and
membership deposits can bring the member refresh forward, bounded to five minutes.
ResourceStore labels discover epics between polls.

Closed completed members
missing RecentMergeStore evidence use a bounded linked-PR GraphQL read for merge
time and SHA. Incomplete or refused reads preserve state for retry. No saving is claimed.

## Agent conversation starts

On-demand and triggered conversations look up their request marker as `agent_conversation_find` when the local start receipt is missing. Triggered lookups use a creation-time boundary from the schedule window or event receipt. If no ticket matches, they create one as `agent_conversation_create`.

Start receipts supply the ticket identity on retries and let the normal dispatch authorization path verify daemon-created conversation tickets.

[Private held starts](/concepts/conversations#private-held-starts) create a neutral issue as `agent_conversation_create`. Release uses the guarded state writer to apply `todo` after the local receipt records admission.

## Experiment analyst tickets

Analysis requests create issues as `experiment_analysis_create`, with dispatch labels and a nonce marker in the same POST. Label definitions are ensured first.

Uncertain writes reconcile as `experiment_analysis_reconcile`, using pages of 100 open and closed issues. The window begins at the first creation attempt minus five minutes for clock skew. Older journals use the original request time.

GitHub's [`since` filter](https://docs.github.com/en/rest/issues/issues#list-repository-issues) filters update time. Results sort by creation time descending; a bounded scan ends at the first row created before the window, a match, or the last page. It can pass page ten. Legacy lookups without a usable time window retain the ten-page safety limit.

Failed or incomplete reads never authorize a POST. After backoff, a complete scan proving absence permits creation with the same request and nonce.

Attached-ticket failure detection uses the daemon's complete, fresh open-issue label snapshot through the tracker facade. It adds no per-ticket poll. The listing must have begun after the request's latest revision; its completion time cannot prove closure. Missing observation provenance also cannot prove closure. No quota saving is claimed.


## Corrective Command tickets

Post-merge Command overrides create corrective issues through the governed transport as `command_override_create`. Their marker lookup uses `command_override_reconcile`, paging the repository issue listing rather than GitHub search so reconciliation does not depend on search indexing.

The lookup shares the creation-time window and incomplete-read refusal described under [Experiment analyst tickets](#experiment-analyst-tickets). A read failure never proves absence or authorizes another create.

Missing or stale source PR evidence first checks issue closure through the conditional resource cache (`build_queue_observe`, five-minute freshness). Successful unresolved observations wait five minutes before another reconciliation; ordinary 30-second store ticks do not each trigger a remote read.

When recovering an earlier override's corrective ticket, reconciliation checks whether the issue remains open through the same conditional closure cache before reuse; the current override's own marker is reused directly without a closure read.

For a closed source ticket, `command_override_merged_pr` performs one governed GraphQL read of closing PRs and merge SHAs, outside dispatch. It is bounded to 100 references and rejects incomplete results. A complete result with no merged PR in the configured repository records a final journal fact, retained across restart.

Linked corrective tickets observe only the delivered PR cache, including when no PR exists yet. They do not fetch issue labels or closing PRs on each reconciliation. Errors retain durable exponential backoff capped at one hour. These are read-cadence contracts; no measured production saving is claimed.


Normal queued overrides route from the cached PR observation. Only an admitted
recovery candidate reads the recorded PR and head branch through the governed
REST transport as `command_override_recovery`. Recovery observations wait at least 60 seconds between reads. Failed reads
back off to one hour; the journal retains retry state across restart.

A failed fresh read defers recovery without adding a dependency to normal T2
resumes. Capacity waits and active workers make no recovery reads.

A missing branch or closed unmerged PR uses the corrective marker lookup and
creates a parked successor. The old PR receives `superseded by #M`
(`command_override_supersede`), reusing that comment on retries, then is closed
and read back before the successor becomes dispatchable. No saving is claimed.
