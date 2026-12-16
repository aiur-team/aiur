---
name: aiur-command
description: How Aiur Commands work and how to use them, for workers and Executors. Use before raising a question to a human or the Executor, before answering, relaying, deferring or retiring one, and whenever a ticket waits on an answer. Covers when to ask at all, blocking versus non-blocking, authority and audience, options with media, the recommendation, how answers come back, re-raise and moot, multi-question limits and delivery checks.
---

# Aiur Commands

A Command is a durable question with bounded options. A worker raises one; routing decides who sees it first; the
answer comes back to the worker as a replayable message. This skill is the one map of that interface. The details live
in the files it links, so read the linked section before you act on it.

## Ask only what nobody else can decide

1. **Decide first.** Check the scope and the user's instructions. Choose the fastest safe path
   [before opening a question](#blocking-is-the-exception). A missing Executor is no reason to wait.
2. **Executor-answerable engineering and operations questions go to the Executor** (`audience: "executor"`), never to a creator inbox. Omit `audience: "executor"` when the action is `human_required`; the two cannot be combined.
3. **Product, spend, external publication and irreversible actions** go to a human
   (`authority: human_required` with `context.authority_basis`). Classify security by the action: a
   reversible operational security change (such as granting or removing a sandbox permission) stays
   Executor-answerable; an action crossing the human-only security boundary goes to a human.
4. **One question per decision.** Never ask what an earlier answer already settled; Aiur links repeats to the open
   Command or a recent answer.
5. **Make bounded choices clickable.** A question phrased as “A or B?” must produce clickable A/B options; give
   two or three suggested responses with the recommended option first. Use free text alone only when predefined
   choices would genuinely mislead.

## Blocking is the exception

Name the next effect and what it would cost to undo. Check explicit instructions, required reviews,
permissions and the latest applicable project preference. A tiny change can still spend money or
publish private work. A large draft can be safe to preview.

| Choice | What to do |
| --- | --- |
| Decide locally | For an authorized, reversible detail with little value in another opinion, pick the best option, verify it and ship. Note the choice with the work. Do not create a question or wait for an optional Executor. |
| Ask and keep shipping | When feedback would be useful and correction is cheap, **default to `blocking: false`**. Say what will ship, why and how to change it. Proceed immediately within scope. Keep the choice visible as provisional. |
| Wait for the affected action | Use `blocking: true` if approval is required, the user asked to see this first, or a wrong choice would cause material disruption with no safe default. Name the specific action, responsible responder and consequence of delay. Continue independent work. |

If a trivial choice would stall the whole ticket, prefer an authorized default even more strongly.
For example, use the existing button spacing. Show two optional game palettes while shipping the
current one. If the creator reserves character art for review, prepare a preview and finish input
tests while holding that art. Ask a delegated Executor only within its authority.

Never stop the turn or emit `pause.request` for a non-blocking question. Silence is never approval.
An optional opinion cannot authorize a separate required action. Do not unilaterally dismiss an
existing hold. If it was misclassified, show the owner the safe alternative and keep other work moving.

### Tune one preference at a time

Use the current project's instructions or decision record. A useful preference names the user,
project, area, action, default and exceptions. For example, “For Garden, pick menu spacing yourself.
Show me character silhouettes before release.” A direct instruction applies immediately within policy.
Prefer the most specific applicable direction. Confirm a genuine conflict before the disputed effect.

Match the actual repository, product or game, user and action. A comparison
in a ticket title cannot select another project's answers. A team can review
one example in its own guide. Keep personal advice in the user's private
project settings or current brief. Never put taste into a settled-answer
file. If an optional cue vanished on resume, recover the relevant reference
when useful. Do not infer that the user changed their mind.

At an existing review, compare similar decisions for this person in this area. Repeated unchanged
approvals can suggest fewer questions. Count a bulk approval once. Repeated corrections can justify
showing an earlier preview. If another reversal would be expensive, wait at that boundary.
Exclude silence, dismissals, automated replies and unrelated projects from evidence of assent.

Offer a narrow, reversible adjustment with the examples, time lost and cost of corrections.
Let the user keep, change or clear it without interrupting delivery. Record a standing preference
only on explicit direction. Do not turn a pattern into permission, a settled answer or a permanent gate.
Revisit it after the next correction. Count avoided waits alongside rework and time to verified delivery.

### When the answer comes later

Check identity, authority, revision and the actual delivery state before acting. A matching choice
needs no new work. For a different current answer, update the active scope once. If already merged,
check for a corrective ticket first. Reuse it or route one linked follow-up through authorized intake.
Keep the original delivery history. A changed question needs fresh confirmation. A provisional
default is not an answer to supersede.

### V0 limits

A blocking Command can stop the entire ticket worker. Finish safe independent work first when
practical. Leave the exact remaining decision in the handoff. Other tickets can keep running.

An optional flag alone does not record what shipped. V0 can record the recommended option as
`default_applied` on a continuing turn. Keep that recommendation aligned with the work. Check the
actual result and the existing correction before relying on automatic follow-up.

### Existing V0 timers

- A blocking Command wakes the Executor at once, again at 15 and 30 minutes, and alerts the operator from 45 minutes.
  Expired blockers stay answerable but stop gating dispatch.

## Raise one (worker)

Emit `decision.requested` through `emit_event`; never shell out to `aiur command request` from a worker sandbox.
Payload, field rules and a before/after example:
[Requesting an operator decision](../aiur-agent/emit-and-subscribe.md#requesting-an-operator-decision).

- Write for a cold reader: the question first, each option's consequence, every referent named, and
  `consequence_of_delay` starting "No answer:".
- Two or three options, recommended first, with `recommendation.option_id` and a reason.
- Media on the prompt or on each option (absolute workspace path or an allowlisted `https` URL; images need
  `alt_text`): [Attaching media](../aiur-agent/emit-and-subscribe.md#attaching-media-images-clips).
- Classify the action, not the topic: routine reversible choices are `supervisor_allowed` + `reversible`, and
  omitting both means exactly that. Typed kinds `rework_review` and `sequencing` are Executor-answerable.
- A native multi-question ask records every answer in one submission; a partial answer leaves the Command open.
  [Native questions](https://aiur.team/docs/concepts/commands#native-questions).

A review request for your ticket carries the tag `review-round:<n>`; reuse the number to add
evidence to that round's card, and raise it only for a new round of review.

## Receive the answer (worker)

An answer arrives as a message carrying `decision_id`, `action_id` and the answered version. Apply it once, emit
`decision.acknowledged`, and emit `decision.resolved` when the governed work is done:
[Acknowledging a delivered Decision answer](../aiur-agent/emit-and-subscribe.md#acknowledging-a-delivered-decision-answer).
Operator dismissal releases the dispatch gate without an answer. Use your judgement within existing
authority. A separate mandatory review or permission still applies.

## Handle one (Executor)

The full loop (ack, answer, relay, escalate, deadlines, sweeps) is
[the Command decision loop](https://github.com/aiur-team/aiur/blob/main/.claude/skills/aiur-run/references/command-decisions.md). The verbs:

| Need | Command |
| --- | --- |
| List | `aiur commands --filter open\|blocking\|needs-you\|with-executor --json` (never through `head`; when using `--filter open`, compare its count against `status` `DECISIONS open N`) |
| Read one | `aiur commands <decision-id> [--json]` (lifecycle, delivery, version, options) |
| Start handling | `aiur executor-ack <decision-id>` |
| Answer within your authority | `aiur executor-answer <id> --expected-version <n> (--option <id>\|--custom-response <text>\|--answer QUESTION=OPTION\|--answer-text QUESTION=TEXT\|--answers-file PATH) --rationale <text> --idempotency-key <key>` |
| Record the human's words from this conversation | `aiur operator-relay-answer <id> --expected-version <n> (--option <id>\|--custom-response <text>\|--answer QUESTION=OPTION\|--answer-text QUESTION=TEXT\|--answers-file PATH) --quote <verbatim> --relayed-by <executor-id> --idempotency-key <key>` |
| Hand it to the human | `aiur executor-escalate <id> --expected-version <n> --reason <text>` |
| Fix a wrong classification | `aiur executor-reclassify <id> --expected-version <n> --rationale <text>` |
| Retire a moot one | `aiur executor-moot <id> --expected-version <n> --reason-class <class> [--reason <text>]` |
| Ask the human yourself | `aiur command request <question> --option id=label … [--media …] --recommend <id> [--non-blocking]` |

`aiur command request` blocks dispatch by default. Add `--non-blocking` when the answer can arrive while the ticket keeps moving.

Never run `aiur answer` (human-only). You cannot answer your own request or replace a direct operator answer; an
answer of equal or lower precedence can be superseded (`--supersede`), and a correction after a merge becomes a
corrective ticket: [Overriding an answer](https://aiur.team/docs/concepts/commands#overriding-an-answer).

## Keep answers moving

- **Check delivery, not just the answer.** After answering, read `aiur commands <id>`: `delivery` should leave
  `not_dispatched`/`dispatch_pending`. A worker parked in review or CI wait takes no turn, so an answer can sit
  unread; requeue or rework the ticket so the worker wakes and reads it.
- **Before mooting a duplicate,** confirm the other copy is still open: a worker re-raise replaces an expired
  Command and moots the old one.
- **For native multi-question Commands,** answer every question with repeated `--answer` / `--answer-text` flags or
  `--answers-file`; a partial answer is refused and leaves the Command open. Use the dashboard when those flags are
  unavailable. If no supported path can submit the full set, post the answers on the ticket, message the worker,
  then moot the Command with `resolved_elsewhere`.
- **Hosts that embed Commands** (an app's own review screen) mint grants and answer through the HTTP API:
  [Embedded Commands](https://aiur.team/docs/guide/embedded-commands).

Reference: [Commands concept](https://aiur.team/docs/concepts/commands),
[CLI decisions](https://aiur.team/docs/reference/cli-decisions).
