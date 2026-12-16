# Aiur Events — Emit and subscribe

## `emit_event(name, message, payload?)`

```jsonc
{
  "name": "progress.tests-green",
  "message": "All 47 tests green on aiur/42",
  "payload": { "ticket": 42, "test_count": 47 }   // optional
}
```

Validates that `name` is in the allowlist (`event-taxonomy.md`). Returns:

```jsonc
{
  "ok": true,
  "name": "progress.tests-green",
  "message": "All 47 tests green on aiur/42",
  "result": {
    "status": "pending",
    "topic": "ticket.42.agent.progress.tests-green"
  }
}
```

`pending` means Aiur accepted the event for keyed background processing. No
event ID exists at admission time; publication assigns it later. A terminal
background failure is written to the daemon run log and does not rewrite
the already-returned tool response.

Legacy `attention.<slug>` events use the same pending admission. If the
attention needs an answer, immediately follow it with
`decision.requested` carrying that `attention_slug`; Aiur serializes the
structured request behind the projection and returns its terminal
`decision_id`, `version`, and status. Use `decision.requested` for new
questions that need an answer; an attention is only a visibility signal. For a
structured question, declare `authority: "supervisor_allowed"` and
`reversibility: "reversible"` for routine engineering choices. Existing
attention-only projections remain Executor-answerable by default for
compatibility. For a human policy choice, use `decision.requested` with
`authority: "human_required"`, matching reversibility and
`context.authority_basis` (`product`, `spend`, `external_publication`, or
`security`).

### Requesting an operator decision

Use [aiur-command](../aiur-command/SKILL.md) to decide whether to ask and
what, if anything, must wait. Set `blocking` explicitly in `decision.requested`.
The example below assumes you can safely proceed with the recommendation.

**Assume the operator has zero context.** They may be answering several
Commands in a row and should not have to open the linked ticket, transcript,
file, test, or PR. A Command fails its purpose if the operator must reconstruct
the problem before choosing.

- The first line the operator reads is the `question`: ask for the decision,
  not a history lesson. Put only choice-relevant background after it.
- In every option's `description`, state what each option causes in the
  operator's system. Name the user-visible or operational effect, the risk or
  cost it accepts, and work it leaves for later; an implementation action alone
  is not a consequence. Use `benefits` and `drawbacks` for supporting detail.
- Name every referent on first use. A path, test, symbol, issue, or PR needs one
  short clause saying what it does and why it matters to this choice.
- Use `consequence_of_delay` to state the default explicitly. Start with
  **“No answer:”** and say whether the agent waits, the ticket stalls, a timeout
  chooses an option, or work continues with a named fallback. Never make the
  operator infer urgency from `blocking` alone.
- Keep the question, relevant context, options, recommendation, and no-answer
  behavior readable in under a minute. Remove chronology and investigation
  detail that do not change the choice.

**Be far more concise than feels natural, and write for a reader with no
knowledge of the code.** Say the product decision and its trade-offs in plain
terms; leave implementation detail out of the Command. The issue and PR
numbers are part of the Command's own data — do not restate them in the
question, options, or context. If an implementation detail does not change
what the operator should choose, it does not belong here.

Before emitting, perform a cold-read check: could someone answer from these
fields alone, without knowing the ticket title? If not, rewrite it.

**Classify the requested action, not the topic around it.** A routine,
reversible operational choice with low-risk options and a recommendation must
normally declare `authority: supervisor_allowed` and `reversibility:
reversible`, even when it concerns credentials, permissions, CI, or another
sensitive subsystem. Reserve `human_required` for the action boundary itself:
irreversible actions, spend, external publication, or product direction and
scope changes. Granting or removing a sandbox permission, lifting or restoring
a PR draft, retrying CI, and recording an operational fact are reversible; do
not classify them as human-only merely because their surrounding topic sounds
sensitive.

**Two Command types are explicitly Executor-answerable, and omitting their
classification is enough.** A Command that omits `authority`/`reversibility`
defaults to `supervisor_allowed` + `reversible`, so the Executor can answer it
directly and the requesting agent resumes without an operator:

- **A re-review request** ("rework is green, CI is clean, `reviewDecision` is
  stuck on a stale review — please re-review to release it") should use
  `kind: "rework_review"`, `authority: supervisor_preferred`, and
  `reversibility: reversible`. The Executor is its intended audience and is
  expected to answer, not escalate.
- **A PR/ticket sequencing question** (how to split work, which PR carries a
  shared change, what to rebase onto) should use `kind: "sequencing"`,
  `authority: supervisor_allowed`, and `reversibility: reversible`.

Because omission now defaults to Executor-answerable, the burden is inverted:
a Command that is genuinely irreversible, involves spend or external
publication, or changes product direction **must** explicitly declare
`authority: human_required` (and the matching `reversibility`) and include
`context.authority_basis` with one of `product`, `spend`,
`external_publication`, or `security`. Requests without that explicit basis are
rejected. Keep `context.short_summary` or `context.long_context_markdown` clear
about the specific boundary; the category alone is not a rationale. Legacy
attention projections remain human-required without this worker-supplied field.

**Name the audience when you know it.** The app's creator answers product
questions; engineering and operations questions belong to the Executor.

- `audience: "executor"`: an engineering or operations question the creator
  cannot answer (an index choice, a flaky check, a rebase target). It never
  appears in a creator inbox (app, phone, watch) and never escalates to the
  creator on a deadline. With no live Executor it waits and alerts the operator;
  the Executor dashboard and CLI still show it. It cannot be combined with
  `authority: human_required`.
- `audience: "creator"`: a question only the creator can answer. It appears in
  creator inboxes at once, even when the Executor could also answer it.
- Omit it to keep routing by `authority`.

An Executor may reclassify an open historical Command only when it has no
human-only basis. Product, spend, publication, or security decisions and legacy
attentions remain human-only. Reclassification increments the version; answer
with that version. Both mutations are Executor actions, not human answers.

Aiur surfaces `human_required + reversible + all-low-risk` Commands as a
classification warning. The store does not silently override the declared
authority: correct it with a newer request version. The Executor floor remains
unchanged and still refuses human-required or non-reversible Commands.
When the ticket's acceptance criteria settle a purely engineering question, keep
it within the Executor floor; reserve human authority for an explicit boundary.

Author `decision.requested` Commands with **2–3 suggested responses** in
`options`, putting the recommended option first and pointing
`recommendation.option_id` at its `id`. Keep labels short and describe each
choice's consequence so phone and watch users can answer with one tap. Group
larger choice sets into meaningful alternatives; do not add dummy choices.

Encode bounded alternatives before emitting an `attention.*` or `pause.request`.
Neither event replaces `decision.requested`; never leave choices only in prose.
Use free text alone only when predefined choices would genuinely mislead. The
current default `decisions.require_suggested_responses: false` accepts a
nonconforming request with an informational warning. When enabled, it rejects
that request with `{:decision_invalid, {:suggested_responses, reason}}`; revise
the options and retry. Native questions and legacy attention projections are
exempt from this rule and retain their own option constraints.

```jsonc
{
  "question": "Which outcome should the system use?",
  "blocking": false,
  "context": {
    "short_summary": "One sentence naming the system and why this choice exists.",
    "long_context_markdown": "Only the observed facts and constraints that change the choice; define every file, test, PR, issue, or symbol mentioned."
  },
  "options": [
    {
      "id": "a",
      "label": "Outcome-oriented label",
      "description": "What changes for the operator or system if this is chosen.",
      "benefits": "What becomes safer, faster, simpler, or complete.",
      "drawbacks": "What becomes riskier, slower, more complex, or deferred.",
      "risk": "low"
    },
    {
      "id": "b",
      "label": "Alternative outcome",
      "description": "The different system consequence this choice produces.",
      "benefits": "What this preserves or improves.",
      "drawbacks": "What this costs now or leaves for later.",
      "risk": "low"
    }
  ],
  "recommendation": {
    "option_id": "a",
    "reason": "Why this is the recommended option."
  },
  "authority": "supervisor_allowed",
  "urgency": "normal",
  "reversibility": "reversible",
  "kind": "operational",
  "consequence_of_delay": "No answer: work continues with option A. Describe how to change it later."
}
```

Populate the summary, long context, options, and recommendation whenever they
apply; do not emit only a question and force the operator to infer the rest.
`context.long_context_markdown` must give the Executor enough evidence to make
the choice without opening the agent transcript: what triggered the decision,
relevant constraints and observed facts, tradeoffs, and what each outcome
changes. Avoid repeating the question or filling this field with generic prose.

#### Before and after: a real Command from sandbox issue #101

The repository's three-ticket event-flow sandbox asked its final agent how to
square an upstream result. The original payload is a useful example of an
internally clear Command that makes a cold operator reconstruct the ticket:

> **Before**
>
> Square the result with `x * x` or `Integer.pow(x, 2)`?
>
> `function_c/0` squares `function_b/0`'s value. Either is correct.
>
> - `x * x` — Direct multiplication.
> - `Integer.pow(x, 2)` — Standard-library power.
>
> Recommendation: `x * x`, because it is cheapest and clearest.

Normally, skip the Command. Use `x * x`, verify the result is 1849 and finish
the demo. Both options satisfy the ticket. If the project explicitly asks
for style preferences, invite feedback without delaying delivery. Explain
what each option changes and what happens if nobody answers.

```jsonc
{
  "question": "Should Aiur's event-flow demo square 43 with direct multiplication or the integer-power helper?",
  "blocking": false,
  "context": {
    "short_summary": "Choose the code style for the final step of Aiur's three-ticket event-delivery demo; both options return 1849.",
    "long_context_markdown": "Sandbox issue #101 defines `function_c/0`, the demo's final function. It receives 43 from `function_b/0`, the preceding ticket's function, and squares it. This choice affects readability and ease of later generalization, not output or meaningful runtime performance."
  },
  "options": [
    {
      "id": "multiply",
      "label": "Keep the square obvious",
      "description": "Use `x * x`; the demo stays immediately readable, but supporting powers other than two later would require changing the expression.",
      "benefits": "Smallest and clearest implementation for the only behavior the demo needs.",
      "drawbacks": "Does not generalize to other exponents without another edit.",
      "risk": "low"
    },
    {
      "id": "power",
      "label": "Make later powers easier",
      "description": "Use `Integer.pow(x, 2)`; changing the demo to another integer exponent later becomes a one-argument edit, but today's single square is less direct to read.",
      "benefits": "Generalizes to other integer powers with a smaller future edit.",
      "drawbacks": "Adds abstraction with no current behavior or performance benefit.",
      "risk": "low"
    }
  ],
  "recommendation": {
    "option_id": "multiply",
    "reason": "The demo only needs a square, so direct multiplication communicates its behavior fastest."
  },
  "authority": "supervisor_allowed",
  "urgency": "normal",
  "reversibility": "reversible",
  "kind": "operational",
  "consequence_of_delay": "No answer: the demo ships with direct multiplication. This is a provisional default. A later choice of the helper changes only this expression."
}
```

This version is answerable cold: the decision is first, both option descriptions
state their system consequence, every symbol is defined, and silence has an
explicit outcome.

If the Executor message says the decision was dismissed and instructs you to
use your best judgement, proceed with the best supported option within your
existing authority. Dismissal grants no additional permission.
After completing that work, emit `decision.resolved` for the dismissed request
using the correlation supplied by Aiur when available; do not keep waiting for
another answer.

Or, on failure:

```jsonc
{ "error": { "message": "`emit_event.name` must match the agent vocabulary: ...", "examples": [...] } }
```

#### Attaching media (images, clips)

Put typed media on the prompt (`media`) or on an option (`options[].media`) in
the same `decision.requested` payload. Every harness, including the
OpenAI-compatible (OpenRouter, DeepSeek) worker, calls it as the `emit_event`
tool:

```jsonc
emit_event({
  "name": "decision.requested",
  "message": "Which prototype should ship?",
  "payload": {
    "blocking": false,
    "media": [{"kind": "image", "mime_type": "image/png", "locator": "/abs/path/in/workspace/shot.png", "alt_text": "Prototype A title screen"}],
    "options": [
      {"id": "a", "label": "Keep A"},
      {"id": "b", "label": "Use B", "media": [{"kind": "video", "mime_type": "video/mp4", "locator": "https://github.com/…/b.mp4", "caption": "B gameplay"}]}
    ]
  }
})
```

Use an absolute local path under the workspace, or an allowlisted `https` URL;
expiring (signed) URLs are refused. Images need `alt_text`. Do not shell out to
`aiur command request`: that is the Executor's CLI and a worker sandbox cannot
reach the daemon. See [Media on a Command](../../../website/docs-app/concepts/commands.md#media-on-a-command).

### Acknowledging a delivered Decision answer

A durable answer message includes a Decision ID, the request version it
answered, and an action ID. Treat the message as replayable and do not apply it
twice. Once observed, acknowledge that exact action:

```jsonc
{
  "name": "decision.acknowledged",
  "message": "Applying the selected option",
  "payload": {
    "decision_id": "dec_abc123",
    "action_id": "act_def456",
    "expected_version": 2
  }
}
```

After the governed work is complete, emit `decision.resolved` with the same
three fields. These two exact names go through the durable DecisionStore, not
the generic event publisher. An exact retry returns `duplicate`; a wrong
ticket, action, or version is rejected. Queue delivery or turn completion does
not acknowledge a Decision for you.

## `aiur_subscribe(topic_pattern)`

Persistent — the subscription survives BEAM restarts. An agent-created pattern
must begin with `ticket.<literal-id>.`, where the ticket identifier is one
concrete segment. Within the rest of that ticket-scoped pattern, use AMQP
topic-exchange wildcards:

- `*` — exactly one segment
- `#` — zero or more segments

Examples:

```jsonc
{ "topic_pattern": "ticket.42.#" }                // everything about ticket 42
{ "topic_pattern": "ticket.314.branch.push" }     // pushes for sibling ticket 314
{ "topic_pattern": "ticket.42.agent.decision.*" } // every decision from ticket 42
```

Returns `{ "ok": true, "topic_pattern": "ticket.42.#" }`.

Aiur refuses agent requests for `executor.*`, `system.*`, arbitrary namespaces,
bare wildcard patterns such as `#` or `*`, and wildcard ticket identifiers such
as `ticket.*.branch.push` or `ticket.#`. Those patterns can observe trusted
control-plane or fleet-wide traffic. Automatic subscriptions below are internal
wiring and are not subject to the manual agent policy.

## `aiur_unsubscribe(topic_pattern)`

Exact-match removal. No-op if the pattern wasn't subscribed.

## Default subscriptions (you don't subscribe to these explicitly)

When you start working on a ticket, Aiur automatically subscribes you to your
own ticket's topics:

| Topic | Why |
| --- | --- |
| `ticket.<self>.issue.commented` | Comments on your own issue. |
| `ticket.<self>.pr.review_comment` | Review comments and review threads on your own PR. |
| `ticket.<self>.ci.passed` | Terminal CI pass. |
| `ticket.<self>.ci.failed` | Terminal CI failure. |
| `ticket.<self>.operator.progress_request` | The periodic check-in ping. |
| `system.<base-branch>.branch.push` | The base branch moved under you. |

This set is deliberately narrow rather than a blanket `ticket.<self>.#`: you are
**not** auto-subscribed to your own `branch.push`, `pr.opened`, or `pr.merged`
(those are consumed by the orchestrator, which owns the resulting state
transition). A watch outside the table needs an explicit `aiur_subscribe` and
must name one literal ticket identifier.

After `aiur_declare_blocker(N)`, Aiur additionally auto-subscribes both
directions of the dependency, idempotently:

| Direction | Topics |
| --- | --- |
| You (blocked) watch the blocker | `ticket.N.branch.push`, `.branch.force-push`, `.pr.opened`, `.pr.merged`, `.agent.decision.*`, `.agent.blocked`, `.agent.unblocked`, `.agent.attention.*`, `.issue.commented` |
| Blocker watches you | `ticket.<self>.agent.blocked`, `.agent.unblocked` |

Dispatch also creates these `blocker:auto` bindings for known blockers; do not
declare an existing edge again just to subscribe. For an **Optimistic start**
prompt block, `branch.push` is an integration signal: follow [the canonical
loop](stub-then-fetch.md#optimistic-start-started-on-an-unmerged-blocker).

Removing the dependency edge removes those automatic bindings; a manually-added
binding on the same topic survives because removal is scoped by the reason it
was created with.

> `ticket.N.branch.force-push` is auto-bound and mid-turn-drain-eligible.
> After `branch.push`, subscribed rewrites detected by GitHub compare emit it
> with `ref`, `sha`, `previous_sha`, and `compare_status`; a 404 sets
> `previous_missing: true`. Compare errors or budget holds emit nothing:
> always check ancestry locally. A delayed verdict carries `superseded: true`
> if a newer SHA was observed. Neither branch event signals readiness.

For a declared blocker, `ticket.N.agent.unblocked` is the readiness signal that
resumes a parked consumer through the mid-turn checkpoint drain, and
`ticket.N.pr.merged` is the second one: the blocker's work can land because an
Executor merged its pull request rather than because its agent announced a
release, and that merge advances the base branch (`system.<base>.branch.push`)
without ever raising `ticket.N.branch.push`. Both topics are drain-eligible, so
either reaches you mid-turn without an operator relaying it. Load
`stub-then-fetch.md`, then use the latest `ticket.N.branch.push` payload only to
fetch and inspect its validated ref (never a guessed `origin/aiur/N`; use
`scripts/resolve-ticket-branch N` when no event ref is available). Do not infer
readiness from `branch.push` alone. Record the concrete inspected reason if the
explicitly-unblocked dependency is still unusable; otherwise remove any
temporary stub and stack on the blocker branch.

A declared blocker is advisory: it never pauses you or holds re-dispatch
unless the Executor confirms it. Keep working against N's branch and don't emit
a dependency `pause.request`.

`aiur_declare_blocker(N)` returns `pending` after the ordered declaration is
admitted, not after GitHub confirms the dependency. Background failures are
terminal in daemon diagnostics. If admission is indeterminate, inspect the
authoritative GitHub dependency state before deciding whether a retry is safe.

`blocked` and `unblocked` are required single-attempt, fire-and-forget emissions:
enqueue each once and continue without waiting, polling, or retrying.

So you only need explicit `aiur_subscribe` for **watch use cases** — e.g., tracking a sibling ticket that isn't a blocker.

## Alerts and events share a topic space

`emit_alert` is not a separate channel. Milestone alerts raised with
`emit_alert` are prefixed into `ticket.<id>.agent.<name>` and published to the
same exchange, so a subscriber to `ticket.42.agent.#` receives alerts as well
as events. Treat `emit_alert` as the Executor-facing variant of the same
namespace, not a private bus — anything you alert on is visible to anyone
bound to your `ticket.<id>.agent.#` pattern.

## Don't do

- Don't bind a pattern just to read it once. Subscriptions are for ongoing watch; if you want a one-time read, `aiur --logs <id>` is the right tool.
- Don't try to bind `#`, `executor.#`, `system.#`, or `ticket.*.#` — broad and
  trusted-namespace patterns are refused for agents.
- Don't pair `aiur_declare_blocker(N)` with `aiur_subscribe("ticket.N.#")` — the blocker declaration handles the auto-subscription already.
