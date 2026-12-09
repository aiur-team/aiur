# How a ticket flows

For a visual happy-path timeline, see [Ticket lifecycle timeline](/concepts/lifecycle). This page remains the label and lifecycle reference.

A ticket moves from being filed, to a labelled queue, to an isolated agent run,
to a draft PR, through CI and review, and finally to a merge that closes the
issue. This page is the full end-to-end lifecycle: what the operator does at
each step, what the agent is given, and where tickets get stuck. The label
lifecycle drives everything.

Aiur checks each state change against the current tracker state, the requested state,
and the part of Aiur making the request. A refused transition raises an attention.
GitHub state changes preserve unrelated labels. Withdrawing a queued ticket returns
it to the backlog by removing its sole `todo` label.

## The label lifecycle

`aiur status`, the Build ticket details, and the focused Stream Deck ticket
show the ticket's Beads status when the tracker observation supplies it.
The statuses are `open` (active), `in_progress` and `blocked` (work in
progress), `deferred` (frozen), and `closed` (done).

On GitHub, Aiur can write the status of each open issue as one label:
`status:open`, `status:in_progress`, `status:blocked` or `status:deferred`.

The writes are opt-in and work in single-project mode only: set
[`tracker.github.status_labels`](/reference/configuration-tracker) to `true`
and restart the daemon. Turn it on only after every daemon that reads these
issues writes the labels too; an older build would read a stale status.

Each state or hold-marker write then queues a correction for a paced
background sync, which also labels older issues and issues filed outside Aiur.
Turning the key off leaves the written labels, which readers still prefer, so
delete the four `status:*` labels from the repository at the same time.

Aiur leaves closed issues, and issues owned by another workflow prefix,
unchanged. The `agent:*` labels still drive dispatch.

Aiur derives the status from the issue's state and hold labels:

| Labels | Status |
| --- | --- |
| `todo`, `rework` | `open` |
| `in-progress`, `ci-wait`, `human-review`, `merging`; `todo` or `rework` with an `executor:<owner>` hold | `in_progress` |
| `error` | `blocked` |
| `budget-exhausted`; any state with `parked`, `queued`, `paused`, `needs-triage` or `human:todo`; no state label | `deferred` |

Other markers and reason labels (`watch`, `conversation`, `ci-red` and the
like) do not change the status.

An open ticket can still have unresolved dependencies. The readiness flag uses
the most recent bounded GitHub dependency observation.

When a ticket is selected three times without starting, Aiur raises an attention
with the last dispatch decline and lets other tickets proceed. It skips the
ticket for the next three candidate passes. A changed workflow state or label
set allows immediate reconsideration.

The CI, review, and merge-queue phases retain their own names and timing.
The following labels continue to drive dispatch and handoff.

Aiur runs a label-based state machine on trackers that support labels. The
**state label** is the single dispatch signal, and everything else — the
markers, the provenance rules, the optimistic writes — exists to keep that one
signal trustworthy.

### State labels

There are **ten** workflow state suffixes:

```text
todo  in-progress  ci-wait  human-review  rework  merging  done  error  cancelled  budget-exhausted
```
| Label | Meaning |
| --- | --- |
| `agent:todo` | Queued and dispatchable. |
| `agent:in-progress` | An agent run is active. |
| `agent:ci-wait` | Code complete; waiting for terminal CI. Active for polling but **never dispatchable**. |
| `agent:human-review` | CI passed; the PR is ready for human review. The landing watcher applies the configured `merge_policy.review_policy` after its current-head review, required-check, and command gates pass; ticket state alone does not decide the landing action. |
| `agent:rework` | CI or review requires another run. |
| `agent:merging` | An accepted PR entering merge. Active for polling but **never dispatchable**. |
| `agent:done` | Work complete. Terminal. |
| `agent:error` | The agent hit an execution failure. In neither the active nor the terminal set, so it is never auto-redispatched — an operator (or bounded auto-resume on transient causes) must clear it. A passing CI rerun moves an unpaused error ticket with a linked PR to `agent:rework`; with `pr_health.enabled`, a blocking `CHANGES_REQUESTED` review at the current head also moves it to rework once per review. |
| `agent:budget-exhausted` | The ticket reached its configured USD spend cap. Aiur persisted the exhaustion fence, stopped its agent, and closed the ticket. This is terminal and distinct from failure or cancellation. |
| `agent:cancelled` | Terminal cancellation. Historical `agent:canceled` labels read as `cancelled`. |

The built-in terminal states are `done | cancelled | budget-exhausted`
(`Aiur.GitHub.StatePolicy`). The two `@no_agent_work_states`
— `merging` and `ci-wait` — stay active for polling and fence purposes but are
never dispatchable (`Aiur.Orchestrator.DispatchPolicy.IssueStates`).

The [standalone Mix example](https://github.com/aiur-team/aiur/tree/main/packages/elixir/run_consumer)
uses this state gate and runs a backend session without booting the daemon.

### Markers are not states

**`agent:paused` is not a state label.** These suffixes are **markers**,
deliberately kept out of the state machine so the orchestrator never treats
them as dispatch states (`src/lib/aiur/github/labels.ex`):

```text
watch  paused  parked  queued  premise-changed
```
| Marker | Meaning |
| --- | --- |
| `agent:watch` | Opt-in PR-watch marker: Aiur watches a PR for comments. |
| `agent:paused` | Per-issue pause override: suppress Aiur work while preserving the current state. |
| `agent:parked` | Operator-held: no dispatch and no comment-driven rework. |
| `agent:queued` | Build queue membership; does not authorize or trigger dispatch. Before downgrading to a release without this marker, run `aiur queue clear --remove-markers --yes` and wait for success. It keeps `agent:todo`; budget-held writes resume on retry. Older releases can misread the marker as a conflicting state. |
| `agent:premise-changed` | A decision listed on the ticket's `Premises:` line was revised, superseded or mooted. Aiur sets it on open tickets and wakes the Executor with the old and new answer; the Executor removes it after reviewing the ticket. |

**UI tickets wait for an approved design.** A `todo` ticket labelled `area:ui`
or `role:ui` is not dispatched until its body has a `Design:` line naming the
Claude Design export in the repo and a human has added `design:approved`.

`aiur resume` reports `ticket_design_required` for such a ticket. Tickets past
`todo` are not held. See
[UI work starts from Claude Design](https://github.com/aiur-team/aiur/blob/main/docs/design/README.md).

Markers **survive state swaps** (`GitHub.IssueState`): they overlay a state
rather than replacing it.

Operator-applied `agent:paused`, `agent:executor:<owner>`, and
`agent:conversation` holds expire 24 hours after the label was applied.
Aiur posts a reminder about one hour before expiry. When it first finds an
already expired hold, it gives the operator an hour from the reminder before
removing the label.

Remove and reapply the label to renew it for another 24 hours. If Aiur and
an operator share the same PAT account, apply
`agent:paused` from a distinct operator account to enable expiry. See
[GitHub polling](/apis/github-polling#poll-cadence).

### Who writes each transition

Not every transition comes from the orchestrator — the agent moves itself
through the review half of the lifecycle. (`shared-agent-instructions.md` is
`src/prompts/shared-agent-instructions.md`.)

| Target | Written by | Where |
| --- | --- | --- |
| `ci-wait` | orchestrator | `src/lib/aiur/orchestrator/ci_lifecycle/transition.ex:63-81`, callers `ci_lifecycle/outcome.ex:40,141` |
| `in-progress` | orchestrator on CI pass / fallback re-wake / guarded rework dispatch claim; **also the agent itself** at turn start | `ci_lifecycle/outcome.ex:254-261`, `ci_lifecycle/wait_rewake.ex:342-348`; `dispatcher.ex`; `shared-agent-instructions.md:44,49,120` |
| `rework` | orchestrator: CI failure, comment-driven wake, human-review rejection; a merged PR whose remaining open PR carries unresolved review findings | `ci_lifecycle/outcome.ex:294-301`; `comment_wake.ex:950`; `human_review.ex:144-147`; `merged_ticket_reconciler.ex:130-202` |
| `todo` | orchestrator: human-review revert with no open PR; error-latch reset | `human_review.ex:149-152`; `pause_resume/tracker_control.ex:307` |
| `human-review`, `merging` | **the agent itself**, via the `aiur_set_ticket_state` tool; the orchestrator on merge when a remaining open PR merely awaits review | `shared-agent-instructions.md:44,49,120`; `merged_ticket_reconciler.ex:130-202` |
| `done` | orchestrator on merge when the PR carries closing evidence and no blocking open PR remains; pending outcomes do not hold dependents | `merged_ticket_reconciler.ex`; `comment_wake.ex:46` |

| `error` | orchestrator: retry exhaustion | `retry_engine.ex` |

A workspace ownership receipt store timeout defers dispatch by one configured
dispatch interval and preserves the ticket's current retry attempt.

## Stalled prerequisites

Declare a native dependency when another ticket must finish first. When an
external prerequisite needs confirmation before work can resume, raise a
blocking Command that names the condition. Aiur ends the current run at the
turn boundary and holds dispatch while the dependency or Command is open.

Build and CLI status show a confirmed wait as `deferred`. The wait survives daemon
restarts through its native dependency or Command record. Orphan recovery
retains the claim while the wait is open and can requeue it once it clears.

After 24 hours from the first observation of an open wait, Aiur raises a
ticket attention naming the wait and its age. The age survives daemon restarts.
Set `agent.declared_wait_alert_after_seconds` to change that threshold.
Dispatch stays held until its wake condition is met.

An explicit `Refs #N` merge queues the next round once. If the next worker finds
no open PR and makes no progress, the merged PR is handed to human review for
a verdict. For a final PR, use `Closes #N` and record deployment-only steps as
`Post-deploy check:` lines for the follow-up Command.

If the no-op bound is enabled, a no-op at the turn limit stops the run through
the same handoff or error path as reaching the no-op count.

Commands shows one recovery decision per stalled prerequisite, along with the
number of tickets it holds. A confirmed error, triage park, lifetime dispatch
latch, cross-repository prerequisite, or stalled draft handoff can raise a
Command even when all worker slots are occupied.

The sweep also handles optimistic dependents stranded after their prerequisite
merged.

Healthy prerequisites and manual holds do not trigger reminders. An unattended
run shows the Command in Needs you. The sweep runs while dispatch is unpaused.
Confirmed recovery withdraws the Command. A later stall opens a fresh Command.

The lifetime dispatch budget counts a dispatch when its worker first attempts a
provider turn. Claim releases and startup failures before a turn leave the
budget untouched. The lifetime latch raises an attention with the count and up
to eight recent observed state transitions and parks the ticket for triage.

The recovery Command records the plan to retry, re-plan, split, remove an edge,
or close. Apply the plan through the tracker or Aiur controls. To retry a latched
ticket, first run `aiur reset-budget <ticket>`.

More than five observed flips between `todo` and `in-progress` in 30 minutes
without a worker turn raise one attention and defer claim release and dispatch
for 30 minutes. Aiur retries after the backoff.

## Review and outcome gates

Use `creator-facing` when a ticket needs creator review. When the store is
readable, a `human-review` handoff requires an open Command routed to the
creator. If outcome evidence stays unreadable for ten minutes, Aiur alerts
and allows the next handoff attempt to continue through the remaining PR checks.

For a handoff without an open PR, an open Command on the ticket is required.
Blocking and non-blocking Commands both qualify as soon as the DecisionStore
accepts them. If the store cannot be read, the handoff tool permits one retry
after 30 seconds in that worker attempt, even if the worker starts another turn.

New dispatch holds for up to ten minutes when the blocking Command store or
spend-cap evidence is unreadable. The next dispatch check after the deadline
alerts and proceeds without the unreadable evidence. Tracker backoff still
applies. A successful store read restores normal enforcement.

A worker in `rework` can hand the ticket to `human-review` after its latest
round PR merges. The same creator Command check and outage deadline apply.
Any open replacement PR goes through the normal PR handoff checks.

Use `engineering-only` for engineering review. With readable evidence, handoff
requires an open Command with `audience: executor`. The same outage deadline
applies.

The final closing merge marks the ticket `done`, frees its worker slot, and
cancels scheduled retries and resumes. A `Refs #N` merge returns a ticket
awaiting that PR to `todo` when no other open PR remains. It keeps the review
round unchanged.

Aiur records a pending creator outcome and any post-deploy checks together in
one non-blocking follow-up Command per final PR. Checks also remain available
on `/post-deploy`. If outcome or checklist evidence is unreadable, Aiur alerts
the Executor and still completes the ticket. “Needs changes” becomes follow-up
work.

For an epic, add `epic` and list `Children: #123, #124` plus optional
`Follow-ups: #125` in its body. The epic stays open while any listed issue is
open or has `needs-triage`.

These labels and fields are the OGM contract. Opt in with `creator-facing`,
`engineering-only`, `epic`, or a post-deploy record. Use Command APIs for cards
and outcomes; retry through durable projections. Missing outcomes do not hold
merged work; missing epic relationships keep it open. Create follow-ups
idempotently.


When the no-op turn bound or normal turn limit stops an agent, a newly opened or
moved PR goes to `ci-wait` while checks are pending or unavailable. Once CI
finishes, the ticket goes to `human-review`.

Fresh dispatch, rework, resume, and retry use the same native dependency gate.
When a prerequisite still holds the ticket at the no-op bound, Aiur releases
the worker and keeps the ticket eligible to dispatch automatically after the
dependency clears.

At the no-op bound, verified rework with no new PR head becomes `error`, and so
does a ticket whose open PR fails the handoff freshness check. Kept active,
it would be redispatched into the same no-op turns. Other no-op-bound
tickets keep their state and receive an alert. A normal turn limit
leaves the state unchanged when no PR head moved.

A `ci-wait` ticket whose ready PR has a required check that already failed goes
to `rework` without waiting for the checks still running on that head. The rework
comment lists the failed checks with each one's first error lines. A failure the
CI recovery would rerun as a flake still waits for the run to finish.

Some failures are not about the code and never send a ticket to `rework`:

- A gate job such as `required` that failed only because its upstream jobs were cancelled counts as a cancelled run. Aiur retries once when a job timeout is confirmed. It raises an attention if the retry is cancelled.
- A check GitHub never started, for billing, a spending limit or a `startup_failure`, leaves the verdict pending.

A repository whose CI runs outside hosted Actions sets `agent.ci_failed_rework: false`, and no CI failure reworks its tickets.

Entering rework keeps the current PR checks running. A body edit or review reply
can complete rework on the same head and keep its results. In Aiur's repository,
a new push starts fresh checks and supersedes the previous CI run.

State writes are optimistic-concurrency guarded: they carry an `expected_state:`
that returns `{:error, {:stale_issue_state, ...}}` when the issue has moved
underneath the writer (`issue_state.ex:162-174`), and a state write can never
relabel or reopen a closed issue (`issue_state.ex:118,237,287`).

### The invariant: exactly one state label

Dispatch denies an issue carrying two or more state labels. Agents use
`aiur_set_ticket_state` to make the target the sole state label from a fresh
read (`GitHub.IssueState.swap_labels/4`); naming an old label to remove can race
with an orchestrator transition and leave contradictory labels behind.

For `human-review`, the writer checks review threads and the exact PR head
against `tracker.base_branch`. An approved exact head tolerates overlap-only
staleness. Unapproved stale heads need no conflicts or changed-file overlap
since the merge base, including both paths of renames. Incomplete evidence or
genuine conflicts leave labels unchanged.

A worker's `human-review` handback
goes to `ci-wait` instead when the PR is approved and that approval carries to
the head: approved at the head, or only merge drift since. A rework handback
keeps `human-review`.

While an Executor message such as an `aiur rework --reason` is waiting for
delivery, the state tool refuses writes to `ci-wait` and `human-review` and
tells the worker to read and act on the message. Delivery releases that hold.

Aiur marks eligible [agent-reviewed drafts](/reference/merge-policy#agent-review)
ready during handoff to `ci-wait` or `human-review`. Other PRs require readiness
before handoff, with an exception for a draft blocked from outside the ticket.

The worker passes the cause as `outside_blocker`, the ticket goes to
`human-review` with its PR still a draft, and the reviewer gets a
`ticket.<id>.agent.draft_handoff` alert naming the PR and the cause.

The state tool reports the applied `state` and the
`requested_state` separately. An approval redirect includes
`result.reason: "approval_carries_to_pr_head"`; it does not mean CI is pending
or that the worker must update its branch.

A handback to `ci-wait` or `human-review` must answer the latest blocking
review. This applies while that review has numbered items, even if the worker
moved the ticket to `in-progress` first. Every numbered item in the review becomes an
entry in the rework prompt's checklist, whether or not it names a `file:line`.

The agent passes one `review_findings` answer per item: `fixed` with a commit,
or `disputed` with evidence. An item that names no file may instead be `fixed`
by a PR body edit made after the review.

The write is refused if an item has no answer, and the refusal names each
unanswered item. It is refused if a `fixed` commit is not a branch commit since
the review, or if no such commit changed the item's file. Merge commits do not
count.

A run that stops at `agent.max_turns` or the no-op bound is not handed back
automatically while the review still has findings. The ticket stays in
`rework`. A `ticket.<id>.agent.rework_findings_open` alert lists the items that
remain.

The write is also refused with no commit since the review, unless every item
is disputed or the PR body was edited after the review. A body edit covers a
body-only fix; a `fixed` item still needs its commit.

The write is also refused while GitHub reports the PR conflicting. The verified answers
are posted as a `## Rework checklist` ticket comment for the re-review.

When the stall watchdog kills a worker that made no progress, messages already handed to that session, such as a rework reason, go back to the ticket's queue. The retry, or a later dispatch after a claim release, receives them.

Harmless base movement needs no merge or CI rerun. Workers check before handoff
and after CI. Up to three integrations per handoff
need no approval; each runs local tests and format, size and components gates,
then awaits new-head CI. After the third, emit a non-blocking Executor alert.
Base integration never opens a blocking decision.

A contradictory pair is healed by preferring a label added since the recorded
orchestrator claim. Without claim evidence, deterministic precedence applies
(`agent:todo` wins); a provenance win never promotes terminal `done`.

Zero-label tickets are repaired only with workflow evidence: restore the last
state, or `todo` if only a released claim survives. Parked or untriaged tickets
without it are alerted and left alone. An open workflow ticket with no live
agent or scheduled claim is re-queued and alerted.

Agents use `aiur_set_lane` for local lane overrides, up to 200 ids.
These preserve GitHub labels and record the acting ticket; `backfill: true`
marks an unconfirmed guess.

`aiur_history_export` gives only `history-backfill`
tickets capped, resumable pages from local History; see [History backfill](./build-history#history-backfill). See [lane commands](../reference/build-history-commands#lanes).

### Model labels

A `model:` label overrides complexity routing for one ticket, and aiur reads it in this order:

| Label | Means |
| --- | --- |
| `model:codex`, `model:claude` | That backend, with the model complexity routing names for it, else its default. |
| `model:remote` | Force Claude remote control; selects no model. |
| `model:low` … `model:max` | Reasoning effort; selects no model. |
| `model:claude-opus-4-8`, `model:codex-astra` | That backend, always. A family name resolves to its newest release; anything else is passed to the CLI as an exact pin. |
| `model:opus`, `model:astra` | Any model or family an installed CLI offers. aiur finds the backend itself. |

When a ticket has no `complexity:` or `model:` label, Aiur uses the configured
default backend. If that backend is usage-limited, the ticket waits for its
reset instead of starting an agent that cannot run.

The names come from the installed CLIs, not from aiur, so a model released after your aiur
build works as soon as your CLI lists it. aiur reads each CLI's model list about daily, and
again when a ticket names something it has not seen (at most once every 10 minutes).

For Claude the family alias goes straight to `claude --model`. For Codex a family becomes
the newest matching id the Codex CLI reports.

A bare name that cannot be placed does not block the ticket. It runs on its complexity
route and gets a `model_label_unresolved` attention saying which label, why — not offered
by any CLI, offered by more than one backend (use the prefixed form), or the model list
could not be read — and which model ran instead.

`aiur init` creates `model:<backend>`, the effort labels, `model:remote`, and a
`model:<family>` for each family your CLIs report. It creates no version-specific labels
and never deletes ones a repository already has; those keep working as exact pins.

Codex applies the selected model and reasoning effort when it resumes a saved
thread. To change a running Codex ticket, update its `model:codex-<model>` and
`model:<effort>` labels, such as `model:codex-gpt-5.5` and `model:low`.

Aiur reads the labels and Codex routing again before the next continuation turn
and keeps the same thread. Other backends pick up a label change at their next
session start.

## Build queue

**Stacked pull requests.** A dependent PR may target an open, unmerged direct `blocked_by` blocker's head branch. CI uses held edges and delivered PR facts (valid for 24 hours), independent of dispatch freshness. Missing facts or a merged/closed blocker restore `tracker.base_branch`. Retarget to integration before merge.

**Rework waits on blockers.** An `agent:rework` dependent is held by open blockers the same way as `agent:todo`, so a stacked PR gets no rework turns it cannot act on.

**Optimistic dependents.** An explicit Optimistic start prompt block tells a worker to integrate blocker pushes,
rebase rewritten history, and keep its PR draft until every blocker merges. When its own work is done,
it parks for blocker merge, then restacks onto the integration branch before CI handoff.

Promotion and dispatch follow the same ladder: `pr_opened` (default) → `pr_ci_green` → `pr_approved` → `pr_merged` → `issue_closed`. Later stages satisfy earlier triggers; missing or stale evidence holds dispatch. `agent:queued` marks membership; `agent:todo` requests dispatch. See [Start trigger](/concepts/build-orders#start-trigger).

Item states are projections, not tracker labels:

| Item state | Meaning |
| --- | --- |
| `waiting` | At least one prerequisite is still pending. |
| `ready` | Current evidence permits promotion. |
| `promoted` | Queue-owned `agent:todo`; waiting for a claim. |
| `promoted_unauthorized` | Dispatch declined the promotion for lack of authorization. |
| `claimed` | The orchestrator owns the ticket or it has advanced beyond `todo`. |
| `held` | An item, queue, parking marker or unresolved claim check stops promotion. |
| `overridden` | A competing writer promoted it manually; the queue yields. |
| `failed_prerequisite` | A prerequisite has a known failure. |
| `unknown` | Missing, stale or ambiguous evidence prevents a readiness decision. |
| `completed` | Tracker closure is confirmed as completed. |
| `cancelled` | Tracker closure is confirmed as not planned. |
| `removed` | The membership marker was removed. |

If a promoted item becomes unready, Aiur holds dispatch and checks claims. It withdraws only `agent:todo` from unclaimed items with fresh, known readiness evidence. Unknown evidence retains the hold; claimed non-optimistic work keeps its labels and raises `dependency_changed_after_start` when it becomes unready.

Terminal optimistic blocker failure pauses running dependents, parks them and drafts their PRs; their work is kept. Closed-unmerged PRs get a 600-second replacement grace. Trouble and churn raise info only. The Executor chooses to wait, re-base and resume, or close. Recovery never auto-resumes parked work.

Manual `todo` sets an override. List adds record pre-existing `todo`; fresh unmet prerequisites
withdraw it only after dispatch is held and unclaimed status is confirmed. A later manual `todo`
overrides. Removing `agent:queued` dequeues; writes re-observe races.

Removing queue-owned `todo` creates a hold, unless a pause or parking marker replaces it.
Restoring `todo` clears that hold; `aiur queue release` clears holds and overrides.

Unauthorized detection needs a free dispatch slot; until dispatch can check, the item remains `promoted`. An allowed human must apply the marker or `todo`, or hold the ticket. An unavailable claim probe preserves a recorded decline.

[Queue attentions](/concepts/build-orders#queue-attentions) cover `prerequisite_failed`, `dependency_changed_after_start`, `promoted_unauthorized`, `optimistic_blocker_failed`, `write_failed`, `merged_issue_open`, `inputs_unavailable` and `store_unavailable`.

See [Queueing a Build Order](/concepts/build-orders#queueing-a-build-order) and [Downgrading](/concepts/build-orders#downgrading).
Ordinary queue closed-unmerged prerequisite PR detection uses [webhook evidence](/concepts/build-orders#closed-prerequisite-pull-requests); the optimistic guard also confirms blocker PR state on poll ticks.

## The state diagram

```mermaid
stateDiagram-v2
    [*] --> todo: triaged with agent:todo
    todo --> inprogress: dispatcher claims the ticket
    inprogress --> ciwait: PR ready, code complete
    ciwait --> humanreview: CI passed
    ciwait --> rework: CI failed
    humanreview --> rework: review feedback
    humanreview --> merging: PR accepted
    rework --> inprogress: rework dispatched
    merging --> done: PR merged
    done --> [*]

    inprogress --> error: retry exhausted
    inprogress --> budgetexhausted: ticket spend cap reached
    rework --> error: retry exhausted
    error --> todo: latch reset
    budgetexhausted --> [*]

    todo: agent:todo
    inprogress: agent:in-progress
    budgetexhausted: agent:budget-exhausted
    ciwait: agent:ci-wait
    humanreview: agent:human-review
    rework: agent:rework
    merging: agent:merging
    done: agent:done
    error: agent:error
```

The happy path is `todo → in-progress → ci-wait → human-review → merging →
done`. `agent:rework` is the loop that carries both CI failures and review
feedback back into the pipeline, and `agent:error` is the terminal failure
trap that needs an operator (or auto-resume) to release. The diagram renders
in both the site's dark default and light theme.

## Steps 0–8 and stuck tickets

The step-by-step walkthrough, from taking the Executor role to merge, and where tickets get stuck, is on [How a ticket flows: steps 0–8](/concepts/ticket-lifecycle-steps).
