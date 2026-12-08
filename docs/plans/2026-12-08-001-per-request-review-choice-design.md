# Per-request review choice: final result or every stage

Design exploration for [#8762](https://github.com/aiur-team/aiur/issues/8762),
part of Native Workflows ([#8294](https://github.com/aiur-team/aiur/issues/8294)).
Nothing here is built. The first consumer is the `request-ladder` workflow of
[#8761](https://github.com/aiur-team/aiur/issues/8761), read on its branch at
`ea29779d9` while still unmerged.

## Recommendation

Offer the choice. Make it one field set when the workflow instance starts:

| `review` | Requester answers | Other stage gates |
| --- | --- | --- |
| `stages` (default) | Every gate: mock, prototype, implementation | None |
| `final` | The last gate | Still open as Commands, answered by the Executor |

In `final` mode the gates stay in the graph and change owner. At start, each
earlier `product` gate is pinned as `supervisor_allowed`. The Executor, who did
not write the work, approves it or sends it back. The delegated gate also needs
`audience: executor`. Without it, Command routing hands the card to the
requester when the Executor is offline, stalled or late. Send-backs, earlier rounds,
recorded rationale and timing keep working as they do today. The Command stays
the only verdict record.

Rules that hold in both modes:

- The last gate stays `human_required`.
- Gates with a `spend`, `security` or `external_publication` basis are never
  delegated. `review` does not change the authority or routing of Commands a
  worker raises on its own.
- The merge review policy, required checks and verification are unchanged.
  `final` does not turn off PR review.

## Why delegate instead of skip

#8761 already lets a start skip an `optional` stage, and its two earlier gates
are optional, so `--skip mock_review,prototype_review` is accepted. It is not a
safe `final` mode. A skipped dependency counts as complete, and each of those
stages depends only on the gate before it, so mock, prototype and
implementation would all start together.

| Option | Cost | What is lost |
| --- | --- | --- |
| Skip the gates | Scheduler change to keep stage order | Nobody checks the mock before the prototype builds on it |
| **Delegate the gates (recommended)** | Executor attention; the ticket waits while no Executor is running | Nothing |
| Worker reviews itself | None | Independence |

Skipping stays useful for a different question: which stages run. `skip` picks
the stages, `review` picks who judges them.

A delegated gate does not expire while it waits: `workflow_gate` Commands are
exempt from expiry. Whether an Executor is reliably woken for one needs a test.

## Where the choice is made

At request intake: `aiur workflows start <type> <ticket> --review final|stages`
and `"review"` in the start request. OGM sends it from its composer. `start`
returns an existing instance unchanged, so repeating it with a different
`review` must be refused. Changing the mode is a separate operation.

| Alternative | Why not for now |
| --- | --- |
| Ticket label | Mutable by many actors, so a worker could loosen its own review |
| Option on the first gate Command | `final` requesters would still be interrupted once |
| Repository or per-kind default in config | No evidence yet that one default per repository is wanted |
| Account default | Belongs to the consumer. OGM stores it ([OGM #2158](https://github.com/its-everdred/open-game-maker/issues/2158)) and sends the resolved value |

The default is `stages`, which matches the shipped gate behaviour. An omitted
field never reduces review.

## Changing mid-flight

Allow it, for gates that are not yet completed.

- **To `stages` (more review):** any time. A pending delegated gate Command is
  mooted by the engine and raised again as `human_required`. Stages already
  approved stay approved; the requester can send back to them from a later gate.
- **To `final` (less review):** only by the requester. A worker or Executor
  cannot do this. Pending gates are raised again as delegated.

Each change records the actor and time on the instance. The merge review policy
uses the same asymmetry: editable links may only strengthen a gate.

## What the requester sees

The instance should carry `review` and the effective reviewer of each gate
(`requester` or `agent`), so no consumer derives it.

| Surface | `stages` | `final` |
| --- | --- | --- |
| Before starting | "You review: mock, prototype, result" | "You review: result. Agents review: mock, prototype" |
| Commands | One card per gate | One card at the end |
| Build view (#8294 stage markers) | Gates marked as yours | Earlier gates marked as agent-reviewed |
| Final card | Result and its evidence | Same, plus each earlier artifact with the agent's verdict and rationale |
| CLI | `workflows instances` shows the mode | Same |

OGM styles the selector and preview under
[OGM #2159](https://github.com/its-everdred/open-game-maker/issues/2159).
Its controls are an open design question there.

## Prior art

- [Workflow research (#8297)](../research/first-general-workflows.md): Blobs face
  work returned to mocks after three rounds missed what the creator wanted.
  Taste-driven work is where `final` is likeliest to waste an implementation.
  It also found rounds the creator never saw, so the final card should link
  every earlier artifact.
- [OGM #1393](https://github.com/its-everdred/open-game-maker/issues/1393)
  proposed a five-step review-intensity slider; only its mock merged. Intensity
  governs how often agents ask anything. This choice governs only stage gates.
  Keep them separate, and let OGM map an intensity default to `review`.
- The `expedite` workflow and merge review overrides already vary review per
  ticket, each failing toward more review.

## Open questions

1. Is Executor review the right meaning of "agent review", or should an
   unattended installation be able to choose to skip? Recommended: Executor only.
2. `request-ladder` runs `verification` after `implementation_review`, so the
   final result is reviewed before it is verified. Should the last gate move
   after verification? Recommended: yes.
3. Should the last gate and the PR's human review be one action when the merge
   policy requires both? Recommended: keep them separate until it is measured.
4. Should `final` also quiet the non-blocking product Commands workers raise?
   Recommended: no; that is review intensity.
5. Who proves they are the requester when loosening review through the API? A
   write token is shared by consumers and tools, so this needs an actor check
   before mid-flight loosening ships.

## Implementation tickets, if accepted

File after #8761 merges.

1. **Engine: `review` at start.** The start field and CLI flag, pinned gate
   ownership, per-gate reviewer on the instance, docs. Acceptance: a `final`
   fixture raises exactly one `human_required` Command; a `stages` fixture
   raises three; a `spend` gate stays `human_required` in both.
2. **Delegated gate delivery.** Set the Executor audience, and attach stage
   artifacts and earlier verdicts to the final gate Command, which today carries
   only the question and options. Acceptance: a delegated gate wakes the Executor,
   which can approve or send back, and the final card shows those verdicts.
3. **Change mode mid-flight.** Tightening first; loosening after question 5.
   A gate Command is keyed by its attempt ID, so raising it again needs a new
   gate attempt.
4. **Dashboard Build markers**, after a Claude Design pass.

OGM's consumer work is already tracked in OGM #2159.
