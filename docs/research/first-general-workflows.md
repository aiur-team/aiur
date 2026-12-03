# First general workflows for Aiur

Start with **ticket delivery** and **reviewing an outcome**. Together they
exercise CI and human decisions, two ways a stage can send work back, and the
ability to advance authorized work while another lane waits. Add **feature
intake** and **experiments** using the same stage history and handoffs. These
four templates cover work already performed by implementation agents and
Executors. [Native Workflows epic, Aiur #8294](https://github.com/aiur-team/aiur/issues/8294)

The cases below were selected because they record a transition, a stall, or a
repair. They show that the transitions are needed, with no estimate of how
often they occur across all runs. Aiur repository sources were read at
`191c6493d1a7c4baebc673f34583414e4a0131b9` and OGM sources at
`7fa61d30985e238feedf7b99b5c96cadedb2b032`. Local Aiur log paths are
relative to `~/.aiur/repo/aiur-team/aiur/`. The OGM case links distinguish
the core repository from its `open-games` content repository.

## 1. Deliver a ticket

| Stages and gates | Lanes and ownership |
| --- | --- |
| **Frame and plan when needed.** Settle the requested outcome and acceptance, then choose an implementation path. Clear small tickets can enter work directly. | The implementation agent frames and plans. The Executor routes unsettled decisions to the authority that can answer them. |
| **Work and self-review.** Produce the change and local evidence. Make the draft PR ready after checking scope, evidence and the pushed head. | The agent owns the change and the workpad. Direct dependents can prepare independent work or stack when the existing readiness policy allows it. |
| **Wait for CI, review, then land.** The ready PR waits for its required checks at the current head. A trusted reviewer records a verdict. The authorized landing path applies merge policy and queue checks. | CI and review each own their evidence. Reviewers can inspect separate ready PRs concurrently. The implementation agent releases its slot while waiting for CI. |

**Observed returns.** A ticket-local CI failure or an actual conflict returns
to work and then CI on the resulting head. Blocking review feedback returns
to work with the named findings and previous round intact. A response that
already satisfies a finding can go straight back to review with evidence.
In the July Build Order, DASH-009 (#1115, PR #1204) passed CI, then returned
to rework with nine review blockers. BO-011 (#1098, PR #1233) returned with
five findings, then had a ticket-local Dialyzer failure on its replacement
head. In October PR #5172 (#3473) sat in CI wait for about 12.5 hours after a
conflict and needed a manual rework transition. Seven other PRs reached a
green head without a review wake, the oldest sitting for four days.
[July recovery checkpoint](../build-order/executor-handoff/2026-07-17-recovery-checkpoint.md),
`meta/20261019T124306Z-hourly.md`,
[missing review wake, Aiur #5579](https://github.com/aiur-team/aiur/issues/5579).

**What it removes.** The Executor can stop checking whether a ready head
cleared CI, requeuing conflict repairs by hand and matching stale GitHub
review state to the worker's response. The review skill records a sample of
20 PRs marked changes requested, of which 15 had already been reworked.
Keep merge policy, review authority, test selection and code review
methods outside the template. Tickets with explicit post-deploy
acceptance use the outcome verification gate below.
[Agent turn flow](../../.claude/skills/aiur-agent/turn-workflow.md),
[Executor review and merge](../../.claude/skills/aiur-run/references/review-and-merge.md).

## 2. Review an outcome and apply the decision

| Stages and gates | Lanes and ownership |
| --- | --- |
| **Prepare an evidence round.** Attach the target, candidate results, and evidence the reviewer can inspect. Use the level of fidelity the decision needs. | The agent owns the evidence. Independent candidates or tests can run in parallel and join at the evidence round. |
| **Request a decision.** Put the specific choice and its evidence in an actionable Command. Approval authorizes the named next stage. A blocking request holds only the work that depends on the answer. | The creator owns product choices. The Executor can handle delegated engineering decisions. Independent work can proceed where its own gates allow it. |
| **Apply the outcome.** Carry the chosen artifact and feedback into the authorized implementation. Where acceptance requires a live result, verify that exact outcome after deployment before closure. | The implementation agent owns fidelity to the chosen artifact. The named verifier records the production result or hands the failed check back with evidence. |

**Observed returns.** A rejected round returns to evidence preparation at the
relevant fidelity. If the implemented result drifts from the approved
artifact, return to implementation with the approval intact. If the target
itself changes, return to the appropriate earlier review round. Blobs face
work went back to mocks after three prior rounds failed to produce a family
the creator wanted. The resulting issue chain records a mock selection, in-game
implementation against the chosen artwork, then reactive animation
(#1134 → #1135 → #1136). Treat that chain as evidence for separate stage
conditions on one ticket. The parent epic records the open-ticket hold.
The OGM hourly record also shows the creator selecting a recorded Dino
option, followed by a rebuild and publication. The lessons record unseen rounds and approvals that failed to carry
through to the real build. [Blobs mock](https://github.com/its-everdred/open-games/issues/1134),
[implementation](https://github.com/its-everdred/open-games/issues/1135),
[animation](https://github.com/its-everdred/open-games/issues/1136),
[OGM hourly log, 2026-10-30 12:42](https://github.com/its-everdred/open-game-maker/blob/7fa61d30985e238feedf7b99b5c96cadedb2b032/docs/meta/2026-10-30/1242.md),
[prototype lessons](https://github.com/its-everdred/open-game-maker/blob/7fa61d30985e238feedf7b99b5c96cadedb2b032/skills/gm-prototype/references/lessons.md).

**What it removes.** Reuse Commands so the Executor stops copying verdicts
between review cards, tickets and chats. Preserve review rounds and let a
recorded approval unlock its successor while the ticket remains open. The
OGM outcome audit found about 19 human-review tickets without actionable
creator cards. OGM core #904 and #925 also closed at merge while they still
owed production checks. A failed live run returns to the stage that can fix
it. OGM owns evidence media, play links and its fidelity ladder. The
template leaves fidelity rungs optional and closure policy with the existing
outcome and verification gates.
[OGM outcome audit, core #1396](https://github.com/its-everdred/open-game-maker/issues/1396),
[Aiur outcome gate, PR #8171](https://github.com/aiur-team/aiur/pull/8171),
[post-deploy completion, Aiur #8052](https://github.com/aiur-team/aiur/issues/8052).

## 3. Plan and admit a feature to the continuous build

| Stages and gates | Lanes and ownership |
| --- | --- |
| **Scope and decompose.** Research the affected areas, produce ticket contracts and a dependency graph, then validate the pack. Separate actual prerequisites from preferred order. | The Executor owns the feature boundary. Planning agents can research and draft separate technical lanes against shared acceptance criteria. |
| **Approve scope and placement.** Freeze the reviewed pack revision. Record filing authority and the operator's placement when it was unresolved. | The designated approver owns the scope and queue tradeoff. A planning-only handoff can stop with the validated pack. |
| **Promote and reconcile.** Create or reuse tracker identities, write native prerequisites and verify feature ownership, queue membership and effective order before reporting intake complete. | The authorized intake owner reconciles writes. Dispatch uses the existing queue and readiness policy. A held lane leaves other eligible work available. |

**Observed returns.** A scope change before publication returns to the
affected plan lanes and then approval of the revised SHA. The original
Build Order really consolidated BO and DASH under one approved root
(DEC-014) and published with a resumable reconciliation receipt. An incomplete
tracker write returns to promotion using the same identities. Aiur #4625
records a queue member whose marker write failed under a budget hold, then
reported inconsistent membership on retry. PR #4618 and its deployment
record show a new issue queued as pending until observed. October's ranked
build also had a manual correction after f3-exp was put ahead of f4-home.
PR #7580 records the operator's subsequent requirement to ask for placement
when it is unspecified.
[Build Order publication receipt](../build-order/github-publication.md),
[Aiur #4625](https://github.com/aiur-team/aiur/issues/4625),
[Aiur PR #4618](https://github.com/aiur-team/aiur/pull/4618),
[Aiur PR #7580](https://github.com/aiur-team/aiur/pull/7580),
`meta/20261015T1443Z-hourly.md`, `meta/20261016T034118Z-post-reboot-recovery.md`.

**What it removes.** Carry approved scope, position and tracker read-back
through one handoff. Reconcile incomplete intake without rebuilding the
mapping or asking for the same position again. Leave rollout, dispatch and
landing to the continuous build and the individual tickets. Keep the July
root and its archive as historical evidence. New intake uses the feature
collections already described by the current skills.
[Aiur planning pack](../../.claude/skills/aiur-build/SKILL.md),
[continuous-build intake](../../.claude/skills/aiur-run/references/continuous-build-intake.md).

## 4. Run and report an experiment

| Stages and gates | Lanes and ownership |
| --- | --- |
| **Define and register.** Choose the hypothesis, metric pack, windows or cohorts, guardrails and baseline. Freeze the plan before outcome exposure for confirmatory work. Disclose exploratory work as such. | The Executor owns the experiment choice. The spec analyst receives baseline-only evidence. |
| **Collect and assess readiness.** Capture the window snapshots and the events that could affect the result. The registered sample gate can release a confirmatory report, with interim analysis labeled according to the existing policy. | Collection runs alongside the change under study. Waiting for sample size consumes no implementation slot. |
| **Analyze and submit.** Pin the snapshots, account for confounders, submit the report and verify the stored version. | The report analyst owns the statistical evidence. The Executor or designated decision owner acts on the recommendation. Separate analyst requests can run concurrently when the design calls for them. |

**Observed returns.** An invalid design returns to definition. OGM's skill
self-scoring attempt was refused because it lacked a known change timestamp
and matching metrics. Its planning record explicitly disclosed prior data
inspection. Aiur's experiment report contract returns a stale snapshot
submission to analysis for refresh. In the #3804 smoke, both analyst tickets
finished but the parent reached retry exhaustion while waiting for them.
The Executor requeued the parent to collect the results. Use analyst
completion to resume that join with the existing reports. The EXP-X7
optimistic-start baseline preserved guardrails, flagged seven late-linked dependents, and identified
19 of 27 eligible gap observations as sharing one hub release. The #3804
smoke exercised delegation and exposed the join failure in a fixture.
[OGM skill self-scoring plan](https://github.com/its-everdred/open-game-maker/blob/7fa61d30985e238feedf7b99b5c96cadedb2b032/docs/meta/skills/experiment.md),
[Aiur #3804](https://github.com/aiur-team/aiur/issues/3804),
[Aiur EXP-X7, #3755](https://github.com/aiur-team/aiur/issues/3755),
`meta/20261019T194243Z-hourly.md`,
`executor/experiments/optimistic-start-baseline/README.md`.

**What it removes.** Let the existing sample and report events wake the
analyst or resume the request owner. This replaces manual readiness checks
and the Executor's requeue after analyst completion. Leave metric design,
statistical judgment, and the adoption decision with their current owners.
Reuse the Experiments store and respect the installed baseline-only and
sensitivity capabilities.
[Experiments lifecycle](../../website/docs-app/concepts/experiments.md),
[analyst workflow](../../.claude/skills/aiur-experiment/references/workflow.md).

## Shared transition evidence

Use the existing event bus for wakes and keep an auditable record of which
source authorized each transition. An exact-head CI result, a trusted review,
an answered Command, or a corroborated blocker signal applies to a particular
revision and round. A branch push identifies a ref and can trigger
integration in the optimistic-start path. Resuming a paused dependency
requires the explicit readiness signal under the current dependency
contract. This distinction already exists in `stub-then-fetch`. The July
recovery checkpoint shows why it matters: an older turn overwrote newer
rework state on #1098 and #1130, and accepted messages were mistaken for
provider delivery. Preserve prior rounds, scope waits to affected lanes
and reuse the source records that already own the decisions.
[Agent event taxonomy](../../.claude/skills/aiur-agent/event-taxonomy.md),
[dependency handoff](../../.claude/skills/aiur-agent/stub-then-fetch.md),
[July recovery checkpoint](../build-order/executor-handoff/2026-07-17-recovery-checkpoint.md).
