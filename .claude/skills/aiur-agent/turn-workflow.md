# Running a turn

In every repository, mark completed, self-reviewed work ready **before**
entering `agent:ci-wait`. Drafts never permit handoff, even with green checks,
except a draft blocked from outside the ticket, which may go to
`agent:human-review` with an `outside_blocker` reason (SKILL.md, "Never idle").
All required checks passing on the current head SHA permit
`agent:human-review`. The daemon reads the full required-check set and rejects
an early handoff; worker `gh pr checks` output is not the gate.
Aiur PRs run fast checks; the full suite runs in the merge queue or on forced-full PRs.
A green or skipped `gh pr checks` aggregate alone is not a full pass; the
daemon's full required-check-set observation controls the handoff.

## Label lifecycle

GitHub issue state is label-based:

The CLI, Build ticket details, and focused Stream Deck ticket can display the
Beads status `open`, `in_progress`, `blocked`, `deferred`, or `closed`.
Use the workflow phase below for state-tool calls and handoff evidence.

- `agent:todo`
- `agent:in-progress`
- `agent:ci-wait`
- `agent:human-review`
- `agent:rework`
- `agent:merging`
- `agent:done`
- `agent:cancelled`
- `agent:canceled`

### Changing state: always `aiur_set_ticket_state`

```
aiur_set_ticket_state({ "state": "human-review" })
```

It makes `agent:<state>` the **only** `agent:*` state label on your issue: Aiur
re-reads the issue and removes every other state label it actually finds.

**Never move state with `gh issue edit --add-label` / `--remove-label`.** You do
not own the label alone — the daemon transitions it too (the CI-pass handoff
swaps `agent:ci-wait` → `agent:in-progress` before it wakes you). So any label
you name in a `--remove-label` is a guess about the past: if the daemon already
replaced it, your removal is a silent no-op, and the ticket is left carrying two
`agent:*` state labels. That pair is a broken lifecycle state — dispatch refuses
it and a heal has to guess which label was meant (aiur-team/khala#198, #2805).
Declaring where you are going is the only safe move, because you cannot know
what the current label is by the time your command runs.

`aiur_set_ticket_state` accepts `in-progress`, `ci-wait`, `human-review`,
`rework`, `error`, and `done`, with or without the `agent:` prefix. It refuses
`todo` (dispatch owns the pre-work state) and `merging` / `cancelled` (Executor
dispositions). A failure response means the state did **not** change: report it
in the workpad rather than falling back to raw label edits.

## The turn workflow

1. Read the issue and current labels.
2. If state is `todo`, move it to `in-progress` with
   `aiur_set_ticket_state({ "state": "in-progress" })`.
3. Find or create one persistent issue comment titled `## Agent Workpad`.
4. Keep all progress, plan, validation, PR URL, blockers, final notes, and the
   current handoff in that single workpad comment.
5. Keep the workpad checklist current as work completes. At meaningful
   milestones, call `emit_event` with `name: "report_progress"` and payload
   `{percent: 0..100, step: "one concise line, at most 120 characters"}` so
   the ticket status and dashboard show the current task. Phase-band fallback
   progress is automatic when no worker report exists.
6. Follow the issue instructions exactly. At pickup, before planning, check
   for [related work](#related-work-at-pickup).
7. Use judgment based on feature size.
8. Large feature asks should usually follow the full loop
   `ce-brainstorm` -> `ce-plan` -> `ce-work` -> `ce-code-review`.
9. Smaller asks may skip brainstorm, plan, or review when the extra step would
   be overhead, but err on the side of using these skills when in doubt.
10. Before CI or review handoff, assess the exact PR head against the configured
   base using `dev-loop.md`'s integration checklist. During `human-review` or
   `ci-wait`, integrate only when GitHub reports the exact PR head as
   `CONFLICTING` or a newer base commit fixes a failing required check, naming
   the commit and check. A reviewer request alone does not authorize a merge.
   File overlap and base movement alone do not require a push. Record required conflict resolution in the workpad;
   unavailable assessments block handoff rather than imply safety.
11. When implementation and draft-PR self-review are complete and only CI
    remains, mark the PR ready through `aiur_publish` action `ready`, supplying
    the PR number, published head, ticket branch, tested base SHA, and complete
    refreshed PR body. Verify the tool reports the PR is no longer a draft,
    then move the issue to `agent:ci-wait` (`aiur_set_ticket_state`) and end the
    turn. The daemon owns continuous CI polling. Do not loop on `gh pr checks`
    in a live agent turn.
    A stub standing where an acceptance criterion should be means the work is
    not complete — declare the missing dependency with `aiur_declare_blocker`
    instead of advancing the label.
12. On a delivered required-check pass for the current head SHA, verify
    the PR is ready and assess current-base integration safety. Any head that
    is not `CONFLICTING` permits `agent:human-review` even if stale or overlapping.
    If GitHub reports `CONFLICTING` or a newer base commit fixes a failing
    required check, follow
    `dev-loop.md` step 13 and await new-head CI in `agent:ci-wait`. Never open a
    blocking decision for base integration. Use
    `aiur_set_ticket_state` for that
    move: the daemon's CI-pass handoff has
    already relabelled the ticket `agent:in-progress`, so a hand-written
    `--remove-label agent:ci-wait` removes nothing and strands the pair.
13. Move the issue to `Done` only when the issue explicitly says the agent should
    close it out without human review.
14. Before ending a turn while the issue remains active, update the handoff with
    current phase, key decisions, validation completed, and remaining next steps.

## Related work at pickup

Before planning or writing code:

1. Read the `**Overlap review**` comment on your issue, if there is one. Its
   verdict is build, extend existing #X, or fold into #X. It is advisory, so do
   not read "build" or a missing comment as proof that nothing overlaps.
2. Inspect related in-flight and recently completed work: open PRs
   (`gh pr list --search "<terms>"`) and recent merges touching the same files
   or symbols (after a fetch, `git log origin/<base> -- <paths>` and
   `git log -S "<symbol>" origin/<base>`).
3. If someone already addressed part of the ticket, update the workpad plan and
   build on that work instead of redoing it.
   For a feature in Aiur itself, check [who owns the behavior](../../../CONTRIBUTING.md#reuse-before-invention)
   even if the files differ. Other projects use their own conventions.

## PR review feedback loop

Trusted `CHANGES_REQUESTED` and explicitly blocking `COMMENTED` review submissions on an
open PR route tickets from `agent:human-review` or `agent:ci-wait` to
`agent:rework`, including body-only reviews with no inline threads. Trust and
review freshness checks still apply.

Body-only `COMMENTED` reviews need a line or heading starting with `Blocking:`,
`Blockers:`, `Must fix:`, or `Changes required:`, or an update, rebase, merge, or
fix requested “before merge”. Clean summaries such as “No blockers; waiting on
CI” or “All blockers resolved” do not route to rework.

Failed CI in `agent:human-review` routes to rework when that head already passed
CI or the head changed. An inherited failure on a dismissed head remains held;
the existing test-only one-poll retry still applies.

Most comments do not ask for code. A question, a clarification request, a
discussion point, or an approval wants a *reply*, not a commit. Differentiate
intuitively and only make and push a code change when the comment clearly intends
one; otherwise reply concisely on the thread and change nothing. Over-eager coding
on every comment is the failure mode to avoid — acknowledge, assess, then reply or
change as the comment actually warrants.

A rework turn with nothing to rework must not push. GitHub never clears
`reviewDecision` when findings are addressed, so a ticket can be routed to
`agent:rework` with every finding already fixed. When that happens, record it in
the workpad, reply on the threads that are already satisfied, and hand the
ticket back with `aiur_set_ticket_state({ "state": "human-review" })` before
ending the turn. Do **not** merge the base and push to prove liveness: a push
with no substantive change is not progress, and under a branch ruleset that
dismisses stale approvals it destroys the approval that would have released the
ticket.

Red CI is not a reason to stay in `agent:rework`. Once every blocking finding is
addressed and pushed, post one PR comment naming the head SHA, each finding and
the commit that addresses it, and any failing check you believe is inherited
from the base — with the evidence, such as the same check failing on the base
head. Then move to `agent:human-review`. Whether inherited red CI blocks the
merge is the reviewer's call. A failure your own change caused is still yours
to fix first. Ending turns in `agent:rework` with nothing left to change only
runs the ticket into the no-op bound (#3971).

After pushing rework commits, the agent hands off by label: use
`agent:ci-wait` while checks are pending, otherwise `agent:human-review`.
Do not end in `agent:rework` after the push or rely on an Executor to infer
that the PR is ready.

When a `pr.review_comment` event or unresolved review thread asks for a real code
change, treat it as active feedback even if GitHub marks the thread outdated.
Either make and push the requested change, or verify the current branch already
addresses it, then reply concisely on that exact thread with the evidence.

Before moving the issue back to `agent:human-review` (with
`aiur_set_ticket_state`), re-fetch the relevant
review thread and confirm your reply is now the latest comment. If the reply is
missing, retry or keep the issue in `agent:rework`; do not mark the feedback
handled based only on an attempted reply command.

For GitHub pull request review threads, use `aiur_reply_review_thread` for the
reply and verification path. Only call `aiur_resolve_review_thread` after a
terminal "done, no further change" reply has been verified, and pass that exact
terminal reply body to the resolve tool so Aiur can re-fetch the thread and
confirm the reply is still latest before mutating GitHub state. If resolution
fails with `review_thread_resolution_not_permitted`,
`review_thread_resolution_precondition_failed`, or
`review_thread_resolution_not_authorized`, the reply is still the durable done or
handoff signal; record the refusal in the workpad instead of retrying the same
resolution call.

PR-anchored mode (watched / `/aiur`-commanded PRs): when you were woken for a PR
you did not create — a PR carrying the `agent:watch` label, or a single comment
addressed to you — you are already checked out on that PR's own branch, not an
`aiur/<id>` branch. Push any commits to that same branch and reply on its review
threads. Do NOT open a new PR, and do NOT resolve threads unless the comment
explicitly tells you to. The trust rule for whose comments to act on is unchanged
(see `conventions.md` — CODEOWNERS and trusted accounts only).

Right-size the CE skill flow to the actual work — see `complexity-routing.md`
for which skills to run at each `complexity:N` tier and `dev-loop.md` for the
implement → test → build → lint → commit → push → PR loop.

## Milestone alerts (`emit_alert`)

Aiur supports custom alert emission through an `emit_alert` function. When using
`emit_alert`, always send:

- `name`
- `message`
- `reason`
- `needs_attention`

Never emit Aiur-owned system alerts from the agent. The system owns:

- `task.*`
- `agent.*`
- `chat.*`

When the work naturally enters one of the standard delivery phases, emit these
custom alerts through `emit_alert`. Use concrete messages, set
`needs_attention: false` for normal phase milestones, and emit them when you
actually enter or leave the phase, not retroactively:

- `phase.brainstorm.start` / `phase.brainstorm.end` when using `ce-brainstorm`
- `phase.plan.start` / `phase.plan.end` when using `ce-plan`
- `phase.work.start` / `phase.work.end` when using `ce-work`
- `phase.review.start` / `phase.review.end` when using `ce-review`

For every implementation turn, emit `phase.work.start` when implementation
begins and `phase.work.end` when implementation is complete (tests may still be
pending). Keep progress reports current as work advances and at Executor
check-ins; use the shared `progress` / `progress.checkin` protocol for the
10-point estimate. These persisted milestones drive the ticket conversation's
stage dividers, so do not substitute a guessed stage or label.

Aiur automatically scopes every agent-emitted name under
`ticket.<your-issue>.agent.`, so you pass the bare phase name and the event bus
does the rest. Alerts and events share one topic space: an `emit_alert` name is
prefixed into `ticket.<id>.agent.<name>` and published to the same exchange as
`emit_event`, so a subscriber to `ticket.42.agent.#` receives alerts as well as
events. (The Executor-bar `progress` / `progress.checkin` emits are a separate
protocol — they stay in your per-turn prompt, paired with these phase alerts.)

## Agent Workpad template

Keep one issue comment titled `## Agent Workpad` and update it in place:

````md
## Agent Workpad

```text
<hostname>:<abs-workdir>@<short-sha>
```

### Plan

- [ ] ...

### Validation

- [ ] ...

### Handoff

- Phase: ...
- Decisions: ...
- Completed validation: ...
- Next steps: ...

### Final Notes

- ...
````
