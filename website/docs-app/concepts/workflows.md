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
| `POST /api/v1/workflows/instances` | Supply `{"type":"mock-review","ticket":"123"}` to start or retrieve an instance. |
| `GET /api/v1/workflows/instances/:ticket` | Returns the instance, keyed by tracker ticket ID. |
| `POST /api/v1/workflows/instances/:ticket/work` | Claims, renews, or completes a work attempt. |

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

The bus emits `ticket.<identifier>.workflow.stage.entered` and
`ticket.<identifier>.workflow.stage.exited` after persisting each transition.
A consumer can deduplicate delivery using `event_key`. Use the inspect
endpoint to recover the latest attempts after reconnecting.
