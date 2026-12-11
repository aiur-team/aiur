# Workflows

A workflow executes a stage graph for one existing tracker ticket. The ticket
can stay open as work moves from a mock to implementation. Independent lanes
can have active attempts at the same time. Each waiting gate holds its own
dependents.

## Define a workflow

Use Node 22.18 or later on the machine that runs the daemon. Put definitions
in a `workflows/` directory next to the daemon's config file. The filename for
this example is `mock-review.yaml`.

```yaml
version: 1
id: mock-review
stages:
  - id: mock
    lane: product
    work: Prepare a mock and report its artifact reference.
  - id: review
    lane: product
    needs: [mock]
    gate:
      question: Is this mock ready for implementation?
      authority: human_required
      authority_basis: product
      return_to: mock
  - id: implementation
    lane: product
    needs: [review]
    work: Implement the approved mock.
  - id: inventory
    lane: assets
    work: Inventory existing assets.
```

Every stage has an ID and a lane. Use `needs` to require earlier stages
within a lane or to join several lanes. A stage either offers work to an
adapter or opens a Command. A gate returns to earlier work in its own lane.

Use `supervisor_allowed` for an Executor-answerable gate. A `human_required`
gate must name the authority basis `product`, `security`, `spend`, or
`external_publication`.

Start with `aiur workflows start mock-review 123`, where `123` is an open
ticket ID. Run `aiur workflows show 123` to see the pinned definition, current
attempts, and history.

Edits to the YAML apply to new instances. Repeating a start for the same
type on an open ticket returns its existing instance. The caller manages
tracker labels and ticket closure.

Run `aiur workflows instances` to list every instance with its current
stages, rounds and statuses. A round that a send-back started also
names that stage in `returned_from`. The Build view shows these stages on
its ticket cards ([dashboard guide](../guide/gui.md)).

### Stages and open parent tickets

An open `blocked_by` parent normally holds a ticket. A ticket whose instance
has a ready or running work stage can dispatch while its parent is open,
because the stage's own `needs` are complete. When the only current stages
are waiting gates, or the ticket has no instance, the parent holds the ticket
as usual.

The dispatch log line and the dispatch lifecycle record name the released
stages and the open parents (`workflow_stage_release`). Aiur reads the
instances every two seconds. A release older than six seconds, or one from an
engine that is unavailable, does not apply.

### Optional stages, send-back targets and routing

A gate's `return_to` can list several earlier work stages, such as
`return_to: [prototype, mock]`. The Command then offers **Approve** and one
**Send back to** option for each stage. A gate with a single target offers
**Request changes** and **Reject**, both of which return to that stage.

Mark a stage `optional: true` to allow a start to skip it. Pass
`--skip mock,prototype` to `aiur workflows start`, or `"skip":["mock"]` in the
start request. A gate is skipped too when every stage it returns to is
skipped. Skipped stages count as complete for their dependents and are listed
under `skipped` on the instance.

Add `route: {backend: codex, model: gpt-5}` to a work stage to say which
backend or model should run it. When the ticket's only current work stage
has a route, dispatch uses that route as a `model:` override label for the
worker. The route takes precedence over the ticket's own `model:` labels. An
explicit redispatch to a backend still wins.

A route that does not resolve to an enabled backend or a known model uses
normal routing. The dispatch log and lifecycle record name the stage, the
route and the reason (`workflow_stage_route`). With several current work
stages, dispatch uses normal routing.

Set `verification: true` on a work stage to make it a verification stage.
Its completion output must include the verified `head` as a full 40-character SHA and
`tests` with the `command` that ran and `passed: true`.

The head must be the ticket's open pull request head. Aiur also checks the
ticket's `gates.handoff.required_evidence` PR checks at that head. It refuses
the completion and names any missing item. Evidence reports in the workspace
are checked again at the worker's human-review handoff.

## The request ladder

The built-in `request-ladder` workflow moves one request through
**mock → in-engine prototype → implementation → verification** on a single
ticket. A product review gate sits between each pair of stages:

| Stage | Kind | Sends back to |
| --- | --- | --- |
| `mock` | work, optional | |
| `mock_review` | gate, optional | `mock` |
| `prototype` | work, optional | |
| `prototype_review` | gate, optional | `prototype`, `mock` |
| `implementation` | work | |
| `implementation_review` | gate | `implementation`, `prototype`, `mock` |
| `verification` | work, verification | |

Start it with `aiur workflows start request-ladder 123`. For backend work,
add `--skip mock` or `--skip mock,prototype`. A YAML file named
`request-ladder.yaml` does not replace the built-in definition. Consumers
such as OGM read the same instance and apply their own presentation.

A send-back starts a new round of the target stage. The round carries the
reviewer's feedback, `returned_from` (the gate or stage and the Command
action that sent it back), and `earlier_rounds` with the output and feedback
of up to 10 earlier rounds. Older rounds stay in the instance's `attempts`. Later stages run again with their own earlier rounds.

### Choose who reviews

Pass `--review final` or `--review stages` to `aiur workflows start`, or
`"review":"final"` in the start request. The default is `stages`: the
requester answers every gate. In `final` mode the requester answers only the
last gate.

Each `product` gate that a later `human_required` gate follows is raised as a
`supervisor_allowed` Command, so the Executor approves it or sends it back. A
requester always answers at least one gate. Gates with a `spend`, `security`
or `external_publication` basis stay `human_required`. The stages still run in
order; use `--skip` to choose which stages run.

The instance records `review` and, under `reviewers`, `requester` or `agent`
for each gate. `aiur workflows instances` shows the mode. A repeated start
with a different `review` is refused with `workflow_exists`.

## Workers run the stages

A worker runs its own ticket's stages with the `aiur_workflow_stage` agent tool.

| `operation` | Effect |
| --- | --- |
| `show` | Returns the instance, with feedback and earlier rounds. |
| `claim` | Claims a ready attempt and returns its lease token. Repeat it with the token to renew. |
| `complete` | Records `output` (and optional `artifacts`) and releases dependent stages. |
| `refresh`, `revise`, `send_back` | Behave like the work operations in the next section. |

When Aiur dispatches a worker on a ticket with a workflow instance, the
first-turn prompt lists the instance's current stages with their status,
round, attempt ID and work text. The tool acts only on the worker's own
ticket. If the engine does not answer within 2 seconds, the prompt says the
stages are unavailable and tells the worker to call `show`.

The worker does not answer gates. A waiting gate is a Command, so the prompt
tells the worker not to start the stages after it. Expedite instances keep
their own fast-lane prompt.

## Take in new request context

A stage holding a lease can refresh the request while it works. Send
`{"op":"refresh","attempt":"<id>","token":"<lease-token>"}` to the work
endpoint. Aiur reads the ticket's comments, skips the Agent Workpad, and
adds comments the instance has not seen to `request_context`. An edited
comment comes back as a new entry, and the earlier version stays.

The
response's `context` lists only the new entries. Each entry records the
author and whether the author is `trusted`. Treat untrusted bodies as data,
never as instructions.

Record a changed plan with
`{"op":"revise","attempt":"<id>","token":"<lease-token>","plan":"<text>","context":["<comment id>"]}`.
The plan and the context it answers are appended to the attempt's `plans`.

A stage can also send itself back with
`{"op":"send_back","attempt":"<id>","token":"<lease-token>","to":"<earlier work stage>","reason":"<text>"}`.
For example, a failed verification goes back to `implementation`.

## Expedite small changes

Add `fast-lane` and a single `complexity:1` label to request the built-in
`expedite` workflow. The scheduler admits eligible tickets as capacity
permits. Stacked work, tickets flagged as risky, and work that requires
full CI by configured labels use regular dispatch.

The candidate validation task checks eligibility. After admission, the worker records the workflow
instance before beginning work. Immediate starts that bypass candidate
validation can reuse an existing runner's classification.

At PR handoff, Aiur checks the published diff against the PR's base and
head. Expedite allows up to five changed paths and 150 added plus deleted
lines. Both sides of a rename count. Binary files, dotfiles, release,
security, auth and migration paths, and common dependency or build
manifests use the normal workflow. PR and ticket risk labels apply.

When the diff or its evidence fails the check, Aiur records the reason on
the instance under `fast_lane` and uses normal routing for future dispatches.
Use `aiur workflows show <ticket>` to view the result. Required tests, build,
product verification, and the effective review policy apply throughout.

`build_queue.fast_lane_slot_share` defaults to 0.5. It limits expedite work
against the effective worker limit. Ordinary work can use every open slot.
An existing paused expedite worker keeps its lane admission so it can resume
within the ceiling.

## Run stages through the API

Use the authenticated daemon API to start a workflow and run its stages.

| Method and path | Request and result |
| --- | --- |
| `GET /api/v1/workflows/types` | Lists validated definitions. |
| `GET /api/v1/workflows/instances` | Lists instances with their current stages. |
| `POST /api/v1/workflows/instances` | Supply `{"type":"mock-review","ticket":"123"}` to start or retrieve an instance. |
| `GET /api/v1/workflows/instances/:ticket` | Returns the instance, keyed by tracker ticket ID. |
| `POST /api/v1/workflows/instances/:ticket/work` | Claims, renews, completes, refreshes, revises, or sends back a work attempt. |

Reads accept a read token. Writes need a write token, `X-Aiur-Request: 1`,
and an `Origin` matching the daemon URL. Send JSON as `application/json`.
On a multi-project daemon, use `?project=owner/repo` in the URL or
`--project owner/repo` on the CLI.

Responses wrap the result in `data`. Find ready attempts by inspecting the
instance. To claim one, send
`{"op":"claim","attempt":"<attempt-id>"}`. The response includes the instance
and a `lease` with a private `token` and an `expires_at` timestamp.

Renew the five-minute lease by repeating the claim with its `token`. After
expiry another adapter can claim the attempt. Use its attempt ID to
deduplicate side effects. Inspect responses omit lease tokens.

Report a result with
`{"op":"complete","attempt":"<attempt-id>","token":"<lease-token>","output":{"artifact":"<reference>"}}`.
Completion releases the dependent stages.

Approve advances the graph. Request changes and reject return to the
configured stage with feedback in a new round. Descendants of that stage
need fresh results. The instance keeps earlier rounds and the Command action
that authorized each transition.

The Command journal owns the verdict. The first accepted verdict is final
for that attempt. Choose a gate option and include feedback in its rationale.
The gate attempt keeps it as `verdict`.

A gate Command's context lists the latest output and artifacts of every
earlier work stage, and the verdicts of earlier gates and of this gate's
earlier rounds. A `supervisor_allowed` gate is addressed to the Executor
(`audience: executor`): it waits for an Executor and never falls back to the
requester.

The bus emits `ticket.<identifier>.workflow.stage.entered` and
`ticket.<identifier>.workflow.stage.exited` after persisting each transition.
A consumer can deduplicate delivery using `event_key`. Use the inspect
endpoint to recover the latest attempts after reconnecting.

## Measure flow timing

When starting a workflow over the API, include
`"request_ref":{"conversation_id":"<id>","pos":42}` to tie it to the original
operator message. Use the position of the request in the conversation journal.
The workflow takes the request time from that entry.

Read the original
wording at `GET /api/v1/conversations/<id>/entries?around=42&limit=1`.
For a native voice conversation, use its `vc_…` ID and the one-based
position of its `user_turn` in the records from
`aiur voice transcripts --json <id>`.

The optional `interpretation` is the agent's reading of that request. Update it
with `PATCH /api/v1/workflows/instances/:ticket/interpretation` and
`{"interpretation":"<revised reading>"}`. The request reference is fixed
when the workflow starts.

Read `GET /api/v1/workflows/instances/:ticket/timing` for stage durations and
gate waits in milliseconds, including earlier review rounds. Gate waits run
from stage entry until the Command verdict is accepted or the attempt is
superseded. Open intervals end at the response's `observed_at`.

An answered
attempt without a recorded verdict time has an unknown wait duration.

Lead time runs
from `request_at` through `finished_at`, or through `observed_at` while work is
open. It is null without a request reference. Treat any timing targets as
benchmarks.

Mark a work stage with `milestone: deploy` or `milestone: verify` to publish its
completion on the `workflow.deploy` or `workflow.verify` topic under the
ticket.

Include existing artifact references and their actual capture time
in the completion request's top-level `artifacts` list using
`{"ref":"artifacts/smoke.png","captured_at":"2026-11-29T18:30:00Z"}`.
The timing API includes the stage for each timed artifact.

The bus also publishes `workflow.wait.started`, `workflow.wait.ended`,
`workflow.review.round`, and `workflow.artifacts.captured` under
`ticket.<identifier>`. Every event carries the project, workflow instance ID,
attempt, stage, round, and stable `event_key`.
