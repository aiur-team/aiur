# GitHub polling

## Repository setup from global defaults

A new run using `~/.aiur/config` bootstraps the current GitHub repository before starting supervision or dispatch. It resolves the repository from `origin` and rejects conflicting explicit `tracker.github.repo`.

Setup uses normal App/PAT/keyring credential resolution after launcher dotenv loading: repository `.env`, then `~/.aiur/.env`, filling only unset variables. Repository GitHub credential groups exclude global credentials.

Setup reads repository labels through the governed transport in pages of 100, bounded to ten pages. It creates only missing workflow lifecycle, marker, and complexity labels through the existing idempotent label API.

No model/effort/alias labels are seeded and existing labels are neither deleted nor changed. Requests are attributed normally; no quota saving is claimed.

Label read/create failures stop startup before agents start and explain the required Issues permissions. Repository-local configurations keep the explicit init flow.


## What Aiur polls
| Poll | What it tracks | Why it exists |
| --- | --- | --- |
| Tracker state | Issue labels, active tickets, blockers, and pull requests | Keeps dispatch and the Units page aligned with GitHub. |
| Agent conversation settings and turns | An on-demand issue-by-ID read for settings and before a turn; settings may also read dispatch authorization | Resolves current labels for the next turn. Clearing needs no GitHub read; an unavailable turn read leaves the message pending. |
| Ticket ledger blockers | For open `agent:todo` issues older than 24 hours, the existing bounded dependency cache refreshes up to 20 oldest blocker lists per listing. Failed or capped reads leave blocker status unknown instead of claiming no blocker. | Distinguishes blocker waits from other idle todo tickets without adding dependency reads for fresh tickets. |
| Ticket ownership (`instance.ownership: github`) | One uncached listing of `refs/aiur/owners/` per dispatch poll after tracker preflight succeeds, using [`ownership_ref_read`](/apis/github-budgets#ownership-callers) | Startup claim recovery waits for a usable local snapshot. A failed listing or one older than three effective dispatch intervals gives unknown ownership. |
| Ticket branches | Validated refs and commits; subscribed known-ref changes trigger async compare (`per_page=1`, caller `ticket_branch_rewrite`) | `behind`/`diverged` or 404 emits `ticket.N.branch.force-push` (404: `previous_missing`). Errors/holds log and count `[:aiur, :events, :branch_rewrite, :error]`; new/unsubscribed refs skip compare. |
| Comments and reviews | Trusted issue comments, PR comments, reviews, unresolved threads, and cached PR approval/merge-queue/ready timestamps | Wakes the correct agent for operator direction or rework; the five-minute Executor sweep reuses these fields and raises durable wakes without its own GitHub request. Agent Workpad comments are parsed for checklist progress at the same comment boundary and publish only percent, phase, checklist counts, and the first unchecked step; they do not wake the agent or add a GitHub read. Webhooks and polling share the comment resource version for deduplication. It looks up findings against cached PR bodies or merge-group entries and reports their cache age; entries older than five minutes (or with unknown age) are marked `unverified` where shown. The PR checks omit cached PR rows older than one hour. Oversized merge-group pages use a compact per-run age index; at the body-byte cap, `ResourceStore.Memory.enforce/2` sheds least-recently-written bodies until they fit. |
| CI | Terminal checks and mergeability while a ticket is in `agent:ci-wait` or `agent:human-review` | Required-check configuration (branch rules and protection) is shared through the repository-configuration cache; CI verdicts remain uncached. A green current head already marked ready and not reviewed moves directly to human review and publishes the ready event; a draft or a head that still needs agent work returns to the agent. Approved landing PRs with current-head PR-caused failures have auto-merge disabled or are removed from the queue, then route to rework with failed job names; inherited and unknown failures stay held. Cancelled required checks stay in CI wait through one bounded workflow rerun. See [CI failure evidence](/apis/ci-failure-evidence) for missing checks and rerun exhaustion. Two consecutive `CONFLICTING` observations on the same PR head move the ticket to rework with instructions to merge `main`; `UNKNOWN` breaks the streak. For a conflict while queued, the landing watcher withdraws the PR and tries an exact-head `update-branch`; a successful update returns it to landing, while a refused update routes to rework. Before enqueue, it checks whether the candidate conflicts with the current queued PRs and routes a conflict to rework immediately. On the primary instance, a PR approved at its current head is left to the landing watcher. |
| Runner queue pressure | Queued `ci` pull-request workflow runs, attributed to the landing watcher's existing open-PR observations | Each landing-watch poll reports queued, approved-at-head, unapproved-at-head, and unattributed run counts, plus oldest queue ages. It does not cancel or rerun workflows. The `system.ci.runner_queue` event reports the census; only the queued-run Actions listing is an additional read. |
| Base-branch CI and release failures (main watch enabled) | Completed watched workflow runs for up to 20 recent base commits, using a successful `merge_group` run for the main SHA when no completed push run exists; completed `nightly-release` and `release-npm` runs on the base branch | Detects CI failures and two consecutive release workflow failures through the existing main watch. The release observation is one additional `actions/runs` listing per poll (caller `main_watch_release_runs`); at the default 120s interval it adds at most 30 calls/hr. Release alerts are retained across restarts and resolve on a later success. Fixer mode is opt-in (`on_red: dispatch_fixer`) and retries a broker timeout once after a logged 1s backoff. The watcher follows up to ten pages each for push and merge-group runs until the commit window is covered or the listing ends. An incomplete census keeps the watcher unavailable and retries on the next poll. The watcher raises one outage attention on the first failed poll at least 15 minutes into the outage. [Fixer dispatch](/reference/merge-policy). |
| Quarantine expiry | Hourly: up to 20 scheduled main CI runs, plus job details for each run | Determines whether expired test-quarantine entries can be lifted or their fix tickets need a priority escalation. |
| Experiment release lines | Boot/hourly warm-clone `git ls-remote --tags --refs origin`; eligible tags are fetched and dated locally. | Creates [release experiments](/concepts/experiments#version-and-release-lines) without GitHub API calls. |
| Repository events | Default-branch pushes and opened, reopened, merged or closed-unmerged pull requests | Refreshes work whose base or review state changed. Merged PR bodies also supply `Post-deploy check:` lines for the Executor checklist. `GithubFirehose.enrich_merged_event/2` and `GithubWebhook.Triples.maybe_enrich_commit_messages/4` share commit-message reads through caller `pull_request_commits`, cached by repository, PR number and immutable head SHA for four hours. `Refs #N`, `issue N`, and similar references remain nonclosing links. |
| Workspace retention | One paginated closed-issue listing per pass. Before moving candidates, refresh a batched open-issue and open-PR veto, including GitHub-linked issues. | Keeps checkouts with open tickets or related PRs. Unavailable tracker state keeps checkouts in place. |
| Analytics facts | Terminal and on-demand backfill PR facts; boot/hourly base history and tags | Body-free `pr_facts` and `analytics/repo-timeline.ndjson`; callers `analytics_facts` and `analytics_repo_timeline`. |

While an active worker refreshes issue state, transient transport and server errors keep its session and claim alive with capped backoff. An outage lasting 15 minutes raises one attention. Auth refusals (401/403/404), rate limits, and local budget holds keep their existing handling.

When an own-branch merge record lacks a closing keyword or an explicit
non-closing reference, the merge reconciler requests the PR body and
same-repository closing issue references through the
`merge_closing_evidence` GraphQL caller.

The reconciler starts up to five evidence lookups per poll. Failed lookups
are eligible for retry after five minutes. A successful
lookup is final while the daemon retains the merge in memory.

If the merge event cannot confirm closing evidence for its own branch ticket
and finds no explicit reference to it, Aiur raises an attention and leaves the
ticket open.

Periodic merge reconciliation and closed-ticket label repair skip foreign
tickets, including tickets whose workflow state labels name only another prefix.
These checks leave `instance.ignored` and the ignored count untouched.

If an operator hold refuses a reconciliation write, the ticket waits five
minutes before the poller tries again.

Every five minutes, the sweep selects up to 20 tickets with new holds or due
actions from the open-issue listing. It uses GitHub label application events
to establish the schedule and saves the next action time in the ticket ledger.
It reads comments when a notice is due and rechecks the issue and label event
before removal.

Reads and writes use the `operator_hold_expiry` caller. An unavailable
listing or timeline defers the action. On a PAT installation with no
configured bot login, the sweep reads GitHub's authenticated user once
per credential to recognize its own notices.

Pause labels applied by a bot or the daemon account are held for explicit
release, even when the local approval journal contains no record. This
also covers operator-applied pause labels under a shared PAT login, where
GitHub records the same actor for the operator and daemon.

At an expedite ticket's PR handoff, Aiur refreshes the ticket labels once
through the tracker. It uses the existing PR observation and computes the
diff of its base and head locally on the worker.

Waiting Command overrides are read from the local Decision journal during candidate
polls. For each waiting ticket, the resume scheduler refreshes its tracker state
and cached PR observation through the existing Tracker reads, off the
orchestrator mailbox.

Missing or unavailable observations keep the request
waiting. There is no separate polling timer. Recovery may create a successor
when a recorded PR is closed unmerged or its branch is gone; see
[recovery reads and writes](/apis/github-costs#corrective-command-tickets).
No quota saving is claimed.

Once per repository and history query version, the daemon reads every issue for build history (caller `build_order_history_backfill`). It starts after a 60-second boot delay, spaces pages by 10 seconds, holds below 20% remaining GraphQL budget and pauses further reads after 300 reported points in a rolling hour.

Rows and the resume checkpoint share the history file; a restart resumes unfinished work and skips a completed walk. This is a one-time read, not a poll or a page-view request.

The predicted cost is about 3 points per 100 issues; `rateLimit.cost` and the daemon attribution ledger report the actual spend. The `aiur usage github` snapshot reports quota windows rather than caller rankings.

Blocker overflow is paged; label and timeline overflow is marked incomplete. A page costing more than 5 reported points is saved, then the job stops with `page_cost_exceeded`, including after restart.

Polling remains the webhook fallback. Delivery-speed cost evaluation resolves eligible merged-ticket identities (`issue_by_id`, plus tracker authorization reads). Review census on 2026-10-12: 526 merged PRs in 14 days, potentially 526 identities per evaluation; these lookups are not polling. Accounting is then queried once for the ticket set.

`observability.capture_github_facts` gates both analytics readers. Missing credentials and non-GitHub trackers disable history capture. Budget holds defer queued tickets; three failed PR reads record unavailable coverage. Other timeline failures back off from one minute to one hour.

Measured on aiur-team/aiur on 2026-10-11: facts cost 4 points before bounding branch candidates to five, then 1 point for #3797 (1,610 nodes). Timeline pages cost 1 point; 146 tags require at least two requests per hourly capture. The daemon attribution ledger records actual costs; no fleet saving is claimed.

The development `scripts/aiurdev --test` and `--test3` harnesses read GitHub issues but authorize only pinned tickets. Each scoped run gets private budget and state directories, and remote agents receive no GitHub credential. Ordinary runs keep normal discovery and remote credentials.

CI batches and landing require all ruleset checks on PR heads. Startup readiness uses operator-only `AIUR_CI_READINESS_TOKEN` (`ci gate` here) and reports unavailable without it. On a 401, main-watch names the applied credential; logs show a token fingerprint, never the token. Missing/skipped checks fail; lookup errors keep green aggregates pending.

Only required checks decide a failure: a red check that nothing requires does not send the ticket to rework. With no required list, every failure still decides.

Canceled runs get one exact-head rerun through the recovery journal. Landing watcher requeues approved PRs for infrastructure, inherited-base, or known non-PR failures. It requeues tests linked to an open flake issue or base failure in 24h; other failures route to rework with job details. It checks attribution and cancels stale groups.

For the configured base, the landing watcher also checks the first queue entry. After 20 minutes of observing the same merge-group commit in `AWAITING_CHECKS` with zero GitHub Actions suites, it verifies the entry and suites again, then tries one dequeue and re-arm of auto-merge per PR head. This uses the shared cap of four automatic requeues per 15 minutes.

Any Actions suite or an unavailable suites response prevents the dequeue. If the head again reaches the threshold, Aiur raises one attention with the PR, entry and merge-group SHA.

Immediately before first enqueue, the watcher rechecks the approved head and requires GitHub to report `MERGEABLE` with a `CLEAN` or `UNSTABLE` merge state. A conflict is handled by the existing rebase-only rework path; an unavailable or unknown verdict holds for the next poll.

Before rework, the watcher tries GitHub's `update-branch` itself for a conflicting PR. This covers a conflict seen by the poll, by the pre-enqueue read, or after GitHub drops the PR from the queue for `merge_conflict`.

It updates only an approved, non-draft PR outside the merge queue. The linked ticket must belong to this instance, have no live worker, and carry no Executor hold. Transitional ticket labels do not prevent recovery. Queued PRs keep the existing queue recovery path.

The call is `PUT /pulls/{n}/update-branch` with `expected_head_sha`, on the agent credential. Each PR head gets at most one call per base SHA (`baseRefOid`). Each call takes a slot of the shared automatic-requeue cap (four per 15 minutes); a full cap holds the PR.

The watcher waits for the merge commit containing the original head and the observed base before restoring auto-merge. In agent-review mode it verifies the prior review and compares the PR contribution across both heads. If the evidence carries, it re-arms at the exact new head. Otherwise it requests a fresh worker review.

Repositories with a managed landing policy keep their configured review and delivery gates. Aiur itself requires a passing pre-PR lint receipt at the new head before auto-merge can be armed. After five failed arm attempts, the watcher raises an attention.

A refused conflict update (HTTP 422) routes to rebase-only rework. A refused stale-CI update stays held. It names the conflicting files from a local `git merge-tree` in `~/.aiur/repo/<owner>/<repo>/conflict-files.git`. That is a git fetch with per-PR refs.

Update candidates get a live PR read before writing. Stale-CI candidates use the Actions run’s recorded base, a commit comparison, and passing checks on the exact current base. See [CI failure evidence](/apis/ci-failure-evidence).

The watcher raises one attention per approved head after 30 minutes of observed `CONFLICTING` or `BLOCKED` state.

GitHub's merge-group checks remain authoritative for the base and queued PRs. A later base or queue change can still make a candidate unmergeable after admission.

An approved, clean PR whose queue head remains `UNMERGEABLE` for 20 minutes, or whose second failed merge-group run is at least 20 minutes old, is considered for one recovery.

The watcher accepts an observed `mergeable: UNKNOWN` while it gathers evidence, but the live queue read must still confirm a clean, mergeable PR and the same `UNMERGEABLE` entry before dequeueing.

Recovery requires evidence that the failure is infrastructure, inherited, or known non-PR; a failure selected by the PR diff is left for rework. Per-head verdicts are cached by workflow run ID: the first classification reads that run's jobs, failed-job logs, and PR changed paths; later polls reuse its stored verdict.

The recovery attention names failing tests and counts completed group rebuild runs for PRs that were behind the stuck head during the observed window.

New flake-recorder issues carry `needs-triage` and the instance's parked label
(`agent:parked` by default); fix work waits for triage. Automatic quarantine
continues independently.

The landing watcher quarantines a flaky test within 24 hours (caller `landing_watch_flake_gate` for the age check):

- **Qualifies:** a failure in two merge groups whose PRs did not touch the test, or one base-branch failure when that commit did not touch the test or its mirrored `src/lib` file.
- **Never counts:** a failure where the failing commit or the group's PRs changed the test file or the `src/lib` file it mirrors; a merge-group failure while the newest base-branch run fails that test (a regression for the main-watch fixer).
- **Layout and actions:** quarantine rows live in one `<ticket>.txt` file per owner ticket under `src/test/quarantine.d/` (ExUnit) and `src/browser/quarantine.d/` (Playwright), so PRs that quarantine or lift different tickets never conflict. Every row in a file names that file's ticket; lifting deletes the file. Each ExUnit row has four tab-separated fields: module, full test name, owner fix-ticket number, and ISO expiry date. The ticket owns that test's quarantine and carries its run links. New rows are clamped to a maximum 14-day expiry; existing longer rows are grandfathered. One auto-merging `aiur/quarantine/` PR and one fix ticket per test module (or browser spec file) add the rows for every test of that module failing together; a later failure in a module whose quarantine PR is still open is appended to that branch; browser quarantine entries remain whole Playwright spec files in `src/browser/quarantine.d/`, as the shared `aiur-test-failure` reporter names them. Approved PRs whose merge group was dropped are requeued. Degraded runner runs with multiple ExUnit timeouts, a partition-bound kill, or a compile step far above its recent same-job median do not file flake tickets. No ticket is filed when every failing run is over 12 hours old or a newer base-branch commit changed the test file.
- **OrchestratorGuard:** the guard names the last test to finish, not the cause, so its failures only add run evidence to one `OrchestratorGuard` flake ticket and skip no test. The intentional-failure browser probes are never annotated.
- **Retries:** decisions come from the landing journal, so a GitHub error retries without new CI reads. Each step (quarantine PR, requeue, scan of a red base-branch commit) backs off from 1 to 32 minutes and stops after 7 failures in 24 hours with `system.pr.landing.quarantine_gave_up`. A retry reuses a quarantine branch that already holds the entry.
- **CI and expiry:** blocking CI skips listed tests. On main pushes the non-blocking `quarantined tests` job and a step of browser smoke shard 4 run them. A merged PR lifts an entry only when it changes the quarantined test or its matching production module, or when a merged non-quarantine PR closes the owner ticket. Quarantine-list-only changes and test skips do not count as fixes. Expiry decisions use per-test failure annotations from scheduled runs: three green runs lift an expired ExUnit row, while a failing run escalates only that test's owner ticket to `priority:1`. Unexpired rows are left alone. The hourly sweep reads up to 20 scheduled main CI runs and their job details. A local run of a quarantined test or spec skips it (browser runs print `Skipped by quarantine`) unless `AIUR_RUN_QUARANTINED=1` is set.

An approved PR that is not landing acts only when every failed required run has a non-PR cause. Infrastructure failures and known flakes are rerun.

A merge ref older than a base fix, a later merge that changed its workflow or a `.github/` or `scripts/` file its job uses, or a job the base workflow dropped is not rerun. Because a rerun reuses the old merge commit, the watcher updates the branch from the base instead.

On main CI recovery, the watcher checks approved auto-merge and unapproved open PRs for failures in the red window. It refreshes stale merge refs; otherwise it reruns that workflow. Reruns use one of three shared slots per 15 minutes.

If the base changed the PR's own files, that refresh routes to rework instead. Other failures route to rework.

Agent pushes and `gh pr update-branch` check ticket labels via REST and refuse in `agent:ci-wait` or `agent:human-review`. Detached pushes use destination refs; `--repo` does not change the ticket. Rework is allowed. Current-branch pushes check queue status via GraphQL and refuse unless the PR conflicts or changes are requested. Failed lookups pass.

Draft PRs remain pending even with green checks. CI wait requires a ready PR. `ci gate` requires fast checks on PRs and full checks in the merge queue, or on policy-forced PRs. Main has no `ci` push run.

`ci-wait` and `human-review` handoffs check drafts against a conditional repo-wide open-PR listing shared per poll cycle. Aiur marks eligible [agent-reviewed drafts](/reference/merge-policy#agent-review) ready at handoff. Pull-request webhooks retire the listing. Pending drafts stay in human review. `aiur status` shows `draft_pr`.

After `agent.ci_wait_rewake_minutes`, a draft or a ticket with no open PR raises `ticket.<id>.pr.draft_ci_wait` and can move to `rework` after an hour. Aiur uses the terminal PR handoff for closed PRs. A merged `Refs #N` PR returns a waiting ticket to `todo` when no other open PR remains.

A worker's own `ci-wait` hand-off requires an open PR whose head is its clean, committed local `HEAD`.

Review polling keeps a per-ticket cursor seeded from its first cutoff. Issue comments cannot advance it; disabled or failed reads retain it.

Polls in `agent:ci-wait` and `agent:human-review` route trusted `CHANGES_REQUESTED` and blocking `COMMENTED` reviews to `agent:rework`, including body-only reviews.

A single-account operator can submit a blocking `COMMENTED` review, and it routes to rework like other trusted blocking reviews. A merge or close then clears stale lifecycle labels.

Closed issues disappear from the open-ticket poll. Terminal verification re-fetches them and replaces stale lifecycle labels with `agent:done`, or `agent:cancelled` when GitHub reports `not_planned` or `duplicate`.

Aiur checks armed and queued PRs on `pull_request:synchronize` and watcher polls. A changed or unreadable diff dequeues and disarms; an identical one keeps the approval. A waiting ticket returns to `human-review` (`stale_approved_pr_head`), or to `rework` under [agent review](/reference/merge-policy#agent-review).

The landing watcher revalidates the PR before routing a stale agent review back to the worker. It also revalidates agent-reviewed PRs before a scheduled retry after a shared budget hold. See [agent review](/reference/merge-policy#agent-review) for the handoff and per-head notification rules.

Aiur retries a failed approval-state read twice, then raises `landing_withdrawal_failed` so an operator can inspect the PR and disable auto-merge if needed.

Trusted `CHANGES_REQUESTED` reviews also disarm auto-merge.

Body-only `COMMENTED` reviews need a line or heading starting with `Blocking:`, `Blockers:`, `Must fix:`, or `Changes required:`, or an update, rebase, merge, or fix requested “before merge”. Clean summaries such as “No blockers; waiting on CI” or “All blockers resolved” do not route to rework.

Failed CI in `agent:human-review` routes to rework when that head already passed CI or the head changed. An inherited failure on a dismissed head remains held; the existing test-only one-poll retry still applies.

This does not recover reviews that an older daemon already skipped before this cursor existed.

The repository events feed does not show a pull request going from draft to ready. Without a webhook, the polls infer it from each ticket PR's draft flag, which the comment poll and the CI poll already read.

A durable per-PR ledger records what they saw:

- `ticket.<id>.pr.ready_for_review` is published once per ready head, whether the poll or webhook sees the transition; a changed head can publish again.
- Webhook transitions seed the ledger; the shared dedup key prevents a later poll from replaying that same head as `initial_sync`.
- A ticket PR first seen already ready costs one issue-events read, once, to tell a former draft from a PR opened ready. A failed read is retried after a backoff, not on every poll.
- First-sight backfill events carry `observation: "initial_sync"`. Observed draft-to-ready transitions carry no marker.
- Like the webhook, a PR opened ready gets no `ready_for_review`.
- The CI poll re-raises a ready PR in `human-review` after `agent.unreviewed_pr_age_limit_minutes` (default 120) when the current head is green and has no review on that head. Any review counts, whatever its state or author, so a bot comment on the head silences it; a `CHANGES_REQUESTED` decision from an older head does not. It repeats with the same interval until the head changes or receives a review; the attention names the PR, ticket, head SHA and age. Its ready timestamp and retry deadline survive daemon restarts.
- Ready events stay on the event bus. Executor wakes come from the human-review handoff, a parked-ready attention, or an overdue-review attention.

The daemon reconciles missed webhook comments using the repository's issue-comment
and inline review-comment endpoints. Each stream starts at most once per minute.
It requests updates in ascending order and follows the next link after a full
page, up to five pages per sweep. The next sweep starts from the newest update
observed, with two minutes of overlap.

An ETag is sent only for the same cursor query and a partial first page. Webhooks
and the sweep deduplicate each comment version, so an edit can wake a worker
while an already processed version cannot. See [Comments arriving twice](/apis/github-webhooks#comments-arriving-twice).

Comment discovery reuses open-PR listing pages for 30 seconds. A complete listing can answer that a ticket has no open PR. When the store refuses a listing page, discovery can fall back to a ticket lookup cached for 30 seconds. Merge and CI decision reads still revalidate the listing.

The CI poll drops from its batch a target a `check_run` delivery already answered since the last read — the read is not bought again. Displacement is per target: a ticket with no delivery keeps its cadence, and only the read is skipped; no verdict is served from the held body. An unmatched check-run id keeps the target polled; polling stays the fallback.


## Build Order membership recovery

Build Order catalogs normally rebuild from stored issue and membership events. A daemon-owned membership reconciliation also reads GitHub in every webhook mode, including healthy and unproven delivery, because activity in other event families does not prove that sub-issue events arrived.

The safety check waits 15 minutes after a completed attempt, coalesces with in-flight reconciliation, and retains the held catalog on failure. Boot, explicit catalog refresh and delivery degradation can request earlier reconciliation.

Reconciliation replaces membership as one complete set. If GitHub returns only the first page of a root's sub-issues, Aiur reports incomplete membership and retains the held set instead of deleting unseen members.

If a membership edge changes while the GitHub read is in flight, the fetched set is discarded and a later scheduled attempt retries. This preserves newer webhook additions and removals without exposing an empty or partially rebuilt membership set.

If the membership store call times out or its owner exits, processing reports a membership-unavailable error instead of confirming the deposit. A timed-out call can still execute later; the error is not cancellation. HTTP admission remains separate and does not promise processing success.

These reads use the existing planning bounds and governed GitHub transport. This recovery adds bounded reads and claims no quota saving.

A stale single-root CLI read can separately refresh that root's graph. It respects provider retry delays and does not imply that catalog membership was refreshed at the same instant.

## Command answers

After a Command answer is queued for a parked ticket, Aiur reads the ticket's
state and uses the guarded state-write path to move eligible tickets to
`rework`. A successful transition requests a dispatch poll. See
[Command durability](/concepts/commands#durability) for the delivery rules.

## Open issue reason label retirement

On startup, Aiur uses its open-ticket listing to remove retired waiting-reason
labels for the configured prefix. If the listing was truncated, it queries
only the retired labels. The pass checkpoints reasons before removal and paces
brokered deletions 30 seconds apart. Each project records completion in its ledger.

A failed pass retries after one minute. The primary instance can also retry
when a fresh open-ticket listing arrives.
If an old fallback marker accompanies several backend model labels, Aiur removes
the marker and preserves the routes without claiming ownership of any of them.

## Closed issue lifecycle labels

Issue sync alerts when it observes stale or conflicting lifecycle labels on a
closed issue and repairs them in the same pass. It keeps one terminal label,
`done` or `cancelled`, and preserves unrelated labels. A webhook reporting
residue on an already closed issue triggers targeted reconciliation.

For historical residue, preview from an operator checkout with
`node scripts/sweep-closed-issue-labels.mts --dry-run OWNER/REPO`. Use
`--apply` to remove the listed labels. Pass the label prefix after the
repository when it differs from `agent`.

The sweep includes the retired
`body-fix` marker on open issues. It uses [gh-access](/apis/gh-access),
spaces label writes at least 30 seconds apart, and stops on a budget hold.
Rerun after the hold clears to pick up the remaining removals.

## Poll cadence

The cadence is per-state-class since #2309: each poll loop resolves its interval by naming the class it serves, and `polling.intervals` overrides `polling.interval_seconds` for one class while every unlisted class falls back to the scalar.

Poll spend still scales inversely with a class's interval, so `polling.interval_seconds` defaults to 120 — and the class that moves the most GraphQL spend is the one to widen, not the cheap tracker poll.

- **`dispatch`** — the tracker poll (open issues, `agent:*` labels). Cheap
  conditional REST (mostly free `304`s) and the dispatch trigger, so it stays at
  the base cadence and is the default for every unlisted class. The
  unlabelled-supply alert uses a background projection of this listing. Dispatch
  checks the cached result when there are free slots and no ready work. It
  makes no additional tracker requests.
- **`ci`** — check state on a pull request with work in flight. Expensive
  GraphQL, but demand-scoped (only read while a PR is in flight) and deliberately
  left at the fallback: a wider `ci` would slow CI detection, which has
  agent-visible consequences.
- **`review`** — comments and review threads. Expensive GraphQL; webhooks cover
  comment *arrival*, so the poll is a safety net and minutes is defensible. The
  widening is enforced: a repo not proven webhook-backed keeps `review` at the
  dispatch rate (see below).
- **`planning`** — Build Order catalog and ticket history. The most expensive
  reads and the least urgent; recommended `0` (on-demand, no timer).
- **`firehose`** — repo events. Already self-regulating via GitHub's
  `X-Poll-Interval`; the class exists so `aiur status` can show its configured
  cadence, not to change its loop. Its loop is not gated on a class cadence — it
  rides the dispatch tick — so it stays at the fallback (`interval_seconds`).

The GitHub auth check runs once per credential, not once per sweep. It is re-run when the token or repository changes, and when a GitHub call answers `401` with the credential it proved — so a revoked token still produces the usual auth diagnostic rather than a raw failure downstream.

An agent retry looks up its own ticket in a background task. If the lookup exceeds 15 seconds, Aiur keeps the claim and schedules another lookup without consuming an agent or tracker retry attempt.

Tracker preflight, the event poll, CI polling, REST candidate listing, and the optional GraphQL supplement each have a two-minute task deadline. A timeout defers that read to a later poll. CI timeout still lets candidate listing run. If the supplement times out, dispatch can use the completed REST listing. The daemon logs the task stack on stall and timeout.

A CI poll failing with a GitHub broker timeout gets one immediate retry. If that also times out, it returns to the configured cadence. Shared-budget holds and other errors keep the normal cadence. Retries check all in-flight targets, adding at most 30 full-target polls per hour at a 120-second cadence.

Comments, reviews, watch-target discovery, strict commit CI reads, and merge-group run lists use conditional REST with `If-None-Match`. Unchanged answers return `304` and reuse only the matching held body; strict reads still contact GitHub on every poll. These requests do not count against the primary REST limit, and validators survive restarts.

When a worker starts or restarts, its bootstrap digest also re-reads the open PR's formal review submissions. This strict read revalidates the held review list with `If-None-Match`; a missing body or changed list is fetched from GitHub.

The digest includes body-only `CHANGES_REQUESTED` reviews and substantive `COMMENTED` reviews submitted after the latest Agent Workpad, subject to the same author trust filter as other GitHub feedback. A later approval or dismissal by that reviewer suppresses their earlier request.

### What a validator may answer

The savings above depend on the validator being the right one for the question asked. Two rules keep a `304` honest.

**A page-1 ETag cannot answer a multi-page question.**

GitHub orders issue timelines oldest-first and issue/PR listings by `created` desc. Changes can land beyond page 1, so a page-1 `304` means "page 1 is unchanged", never "the whole list is unchanged".

A page-1 `304` on a churned ticket cannot self-heal: the change that would refresh it lands on a later page.

Only trust a `304` for a paginated read when the read was single-page (then page 1 *is* the list), or when the validator kept is the last page's rather than the first's. If neither is practical, do not make the read conditional: an unconditional read that is correct beats a conditional one that is quietly wrong.

The shared open PR listing keeps one validator per 30-row page. Each page stores the fields used for branch lookup, CI, ticket links, and overlap review, including the full PR descriptions. A full terminal page is read unconditionally so a new successor page can be discovered.

The listing keeps GitHub's PR node ID for agent-review auto-merge and the base repository name for the pre-PR lint gate. If the handoff row lacks a node ID, Aiur uses the existing conditional single-PR read and still pins the mutation to the reviewed head.

Dispatch authorization keeps one validator per timeline page and revalidates every page. A full last page is always read unconditionally, because a new event opens the next page without changing it. An unchanged timeline then costs no billable request, and a changed one costs one per changed page.

Landing keeps up to five pages per merge-group run status and stores the identifying fields, queue branch and head, timestamps, and result used by its readers. If either listing still exceeds the per-entry cap, Aiur logs the caller and defers requests for that key for 60 seconds. Strict reads report the page as unavailable during that window.

Issue comments and PR changed files drain every page. An oldest-first issue comment list keeps an ETag only when its first page has room for another comment. Single-list readers report `pagination_unexpected` when GitHub returns a next page.

**Incomplete label provenance is retried.** A new issue can carry `agent:todo`
before GitHub has indexed its `labeled` timeline event. Aiur does not cache a missing or malformed event as a final authorization decision. For a `todo`
ticket it defers dispatch and retries on the next candidate poll.

For active and rework tickets, Aiur still denies incomplete evidence. This preserves revocation after an unverified relabel.

Either incomplete result retires the daemon's cached reads for that issue number, including the timeline body. A webhook backed repository's hour-long
read TTL cannot replay the early snapshot.

For a `todo` ticket, a missing or malformed label-event result for the unchanged
issue version is memoized for 60 seconds. This keeps rapid candidate polls from
repeatedly fetching an incomplete timeline and caps the retry delay at one
minute. Rate limits, budget holds and other transient fetch failures are not
memoized; the next candidate poll retries them.

A timeline page-limit result is different. The same unchanged timeline would
exhaust its bounded page budget on every poll, so Aiur memoizes that deferral
until the issue's `updated_at` changes.

This allows a new issue version to be checked immediately without repeating
the full page scan on every poll. Active and rework tickets continue to deny
incomplete provenance evidence. Transport failures remain deferred rather than
becoming authorization denials.

**A validator belongs to the thing it describes.**

A read of one resource earns a validator for that resource; a read of a query earns a validator for that query. Writing a query's validator into a resource's
key means any other writer of that key destroys or corrupts it.

A body change deletes the ETag, and a webhook deposit writes a body-derived validator that is then sent on a URL where it can never match — either way a
later conditional request is answered wrongly. Store a validator where the thing it describes lives, and only answer it against the read that earned it.

The CI batch queries ticket branches for open and closed PRs. Open PRs remain CI subjects. Terminal PRs skip base repair and CI evaluation. A closing merge can route a closed ticket to `done`.

On an open `ci-wait` ticket, unfinished items in the latest worker-authored Agent Workpad route to `rework`. A completed checklist goes to `human-review`. Without checklist evidence, merged PRs and `creator-facing` tickets go to `human-review`, and other closed PRs go to `rework`.

Before a terminal handoff on an open ticket, Aiur checks for an open replacement PR by branch or an explicit body link. A successful handoff raises `ticket.<id>.pr.terminal_ci_wait`. Tickets already in human review keep that state.

GitHub represents merged PRs as `CLOSED` with `mergedAt`; Aiur preserves that distinction. Build history also uses bounded closed-issue catch-up, described below.

The batch previously fetched full comments and threads for every branch candidate. Before the sweep added cached approval, queue, and ready-time fields, a live ten-target measurement cost **11 points** versus **114** for that old shape. These historical figures do not measure the current expanded query.

Spend scales with target count, not with comment volume. The table below is for the **dispatch-class** cadence — the tick every poll loop rides.

A per-class entry in `polling.intervals` scales the same way for that class: halving a class's interval doubles its own spend, and the GraphQL pollers are
the classes worth widening (CI, comments/review threads, and previously the Build Order catalog, now event-sourced).

| `interval_seconds` | Approximate GraphQL spend | Worst-case wake latency |
| --- | --- | --- |
| 30 | ~1,300 points/hour | 30s |
| 60 | ~650 points/hour | 60s |
| 120 | ~330 points/hour | 2m |
| 300 | ~130 points/hour | 5m |

Figures are for a ten-target fleet. A busy repository raises REST request counts rather than GraphQL points, and most of those requests are `304`s.

GitHub also sends a 60-second `X-Poll-Interval` floor on the repo-events endpoint, and Aiur uses the wider of the two.

| Widening | Effect |
| --- | --- |
| Idle fleet (`polling.idle_widen_factor`, default 5.0) | Multiplies the effective interval while no agent is running and nothing dispatchable is waiting — turning the 120-second base into a 10-minute sweep. A live fleet with claimable tickets, or a freshly started daemon that has not yet observed a full idle cycle, keeps the base interval so work dispatches promptly (#2138). |
| Proven webhook repo (`webhooks.poll_widen_factor`, default 2.0) | Multiplies the interval for reconciliation polls. |
| Both active | Compose to `120s × 2 × 5 = 1,200s`; a wider GitHub rate-limit or connectivity floor still wins. |
| `aiur status` | Prints `POLL idle backoff active` with the base, effective interval, factor, and next sweep countdown. |

A queued ticket held by an unreadable decision or spend-cap store can shorten the next dispatch poll to the pending ten-minute outage deadline. GitHub rate-limit and connectivity floors still apply.

Dashboard state derives its staleness from the `dispatch` class (the cadence of the orchestrator snapshot it renders), and the Build Order catalog is event-sourced — its staleness and refresh bounds follow the `planning` class.

ExecutorList promotion uses the dispatch gate’s bounded `blocked_by` reader (15-minute freshness with early refresh on stale evidence). Unavailable or cross-repository edges hold promotion. Orphan recovery checks cached waits, then uses the same reader before releasing a claim. Confirmed waits and failed reads retain the claim.

Executor-confirmed worker declarations hold dispatch independently of the native edge cache. The gate uses existing merge observations, cached issue state and complete open-issue listings with no additional GitHub requests. A PR merge or a listing can release the hold only when it is as recent as the confirmation.

Cached open-blocker evidence may let a `todo` ticket skip validation. Declared links stay advisory until confirmed; planned and confirmed links still gate dispatch. Other candidates validate by priority, with stale evidence last. This path makes no GitHub reads.

`planning` is recommended as `0` (on-demand): daemon reconciliation refreshes the shared view at boot, on webhook degradation, and on its safety interval.

<!--@include: ../.vitepress/includes/github-view-state.md-->

The ticket backlog, Ad Hoc overlay and Build Order catalog reach the page the moment a delivery deposits the changed issue; the sweep's only other steady-state cost is the single divergence-watermark head page on its own cadence, and pack status still reflects an outside change within one sweep.

| Immediate wake | Why idle backoff does not delay it |
| --- | --- |
| First startup sweep | Always immediate, and the first scheduling decision after a restart stays at the base interval (no idleness has been observed yet). |
| Verified label webhook | Wakes reconciliation at once. |
| `aiur --todo`, `aiur set max-agents`, global resume | Admission-changing actions request a fresh sweep, so a ticket is refreshed — and dispatched — before the backed-off timer can hold it up. `aiur --todo` also records the queued identifiers as known demand: the woken poll and one follow-up stay at the base interval even if GitHub has not yet indexed the label, and the command warns on stderr when the daemon did not accept the refresh. |

The asynchronous dispatch poll supplements a successful GitHub REST candidate
listing with one GraphQL todo listing (`dispatch_todo_candidates`). It reads
up to three pages of 50 open issues carrying the configured todo label.
Recovered candidates go through the same authorization and priority order.

The REST snapshot remains usable when GraphQL is unavailable. A partial
GraphQL listing can recover candidates it returned, but cannot prove absence.
Aiur emits one alert per repository when the listings disagree and clears
it when a complete poll agrees again.

Aiur's poll is state-based, so a longer interval delays a wake without losing one; the exception is a comment posted and answered between two polls.

## Newsletter snapshots

`packages/newsletter/collect.py` is an on-demand reader, separate from daemon
polling. It searches open and closed issues separately for each discovered
`phase:*` label, then deduplicates by issue number.

Program and 48-hour merge searches use explicit cursors (100 results per page).
Closing, allocation, and observed telemetry ticket issues are hydrated in
batches by number to attach labels and titles, without timelines. These reads
share the same 40-query ceiling and are included in the snapshot cost.

The daily Backlog to accept list pages through the repository's open issue
connection. It shares the newsletter's query and point limits. A failed read
or incomplete label listing marks the backlog unavailable.

Individual phase or merge searches above GitHub's 1,000-result cap are reported unavailable,
never presented as a complete program.

A run admits at most 40 small GraphQL queries. It reserves two points per
request until its reported cost is known, stopping before the next reservation
reaches 50 points. Source failure still produces a snapshot with reported cost.
See
[Daily newsletter snapshots](/skills#daily-newsletter-snapshots).

Command override push reconciliation reads only held ticket-PR state every 30 seconds.
Branch-push signals are observations, not worker attestations.

It skips terminal closed-without-merge observations. Merge notifications wake the
corrective reconciler, which bounds unresolved remote observations to five minutes
and applies durable failure backoff to PR and ancestry read failures.

At its own handoff, the worker attests its checkout head only when it matches the
pushed upstream and verified PR head, and its commit date follows delivery.
This reads the checkout locally or over its existing worker connection; it adds no GitHub read.

A worker-attested post-delivery commit implements the override only when its SHA is
the merged PR head or an ancestor. A different merged head uses one governed
`/compare/<worker-sha>...<merged-head-sha>` read as `command_override_merge_head`;
an identical head needs no read. A later committer date alone proves nothing.

Provider handoff rechecks held PR state before delivery. These evidence reads
claim no quota saving.

## Work overlap evidence

Ticket intake reuses the candidate poll’s open-issue snapshot and held GitHub
issue records across gateway projects. A cached closure is eligible for fourteen
days after closure, subject to the resource cache’s retention. The live overlap
index supplies branch paths, PRs, and active gateway attribution.

Intake reads these sources without refreshing them. Automatic filers with a
fixed reason, including main repairs and recorded flakes, skip the lookup and
record their reason.

Overlap review uses the existing complete open-issue listing, shared conditional open-PR listing, and the newest recorded merges from the last 14 days. A background scan refreshes this evidence every five minutes. Dispatch reads the local snapshot, and review events reuse it. The reviewer can report unavailable evidence while the source is loading.

Live overlap refreshes about once a minute per GitHub project. It reuses the
shared open-PR listing and reads pushed Aiur ticket refs with `git ls-remote`.

Each refresh diffs up to eight uncached base and head pairs, prioritizing
running tickets. A local bare Git cache fetches missing commits in one batch
and computes paths from each merge base to its pinned head. Path collection
uses zero GitHub REST compare calls.

Worker notices show a bounded path list. If a commit or its merge base is
unavailable, path evidence stays pending until a later refresh.
