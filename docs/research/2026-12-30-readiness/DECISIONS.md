# Ten decisions from the owner review

> **Updated December 31.** The [second review](SECOND.md) reconciles each request below. Keep OGM's existing writer. Accept the measured display delay for that view. Keep verification work parallel and defer the broad productivity comparison until an end-to-end result exists.

[Forecast](README.md) · [One ticket](JOURNEY.md) · [All operations](OPERATIONS.md) · [What to measure](MEASUREMENT.md)

The [December 30 handoff](https://github.com/aiur-team/aiur/blob/0774eb688ca34ac4666a75f7ae874805697c5ccc/docs/product-review/2026-12-30-v1-readiness-handoff.md) sets the questions. Each answer below names the next observation that could change the decision. A recommendation does not turn on a permission.

## 1. Preserve intent when scope changes

The [OGM audit](https://github.com/aiur-team/open-game-maker/blob/04b4d01c6ea85b89fb76fce980487cc075a41ff6/docs/research/2026-12-29-request-audit/README.md) found that 40 of 48 unfinished bugs or features already had a ticket. Filing more issues alone would have missed those cases. Intake keeps one record per outcome. Match by meaning, retain an authorized reference and send an unrelated screenshot finding to the appropriate owner. The person doing the original work should still know what to finish.

- **Capture** · [#10232](https://github.com/aiur-team/aiur/issues/10232) exercised four installed packages. Test a second login, changing scope and an unrelated finding. A count of matched words cannot establish intent.
- **Keep the promise** · [#10233](https://github.com/aiur-team/aiur/issues/10233) tracks the exact condition for resuming work. [#10234](https://github.com/aiur-team/aiur/issues/10234) tracks evidence of completion. [An external close](https://github.com/aiur-team/aiur/pull/10375) can leave the outcome open. [#10366](https://github.com/aiur-team/aiur/issues/10366) covers the identity of evidence across real and replayed inputs.
- **Correct a repeat** · [One bounded increase](https://github.com/aiur-team/aiur/pull/10387) protects the user's priority choice. The [neighbor case](https://github.com/aiur-team/aiur/issues/10236#issuecomment-8239126351) still needs a test of what the user sees. Keep [#10235](https://github.com/aiur-team/aiur/issues/10235) and [#10236](https://github.com/aiur-team/aiur/issues/10236) open.
- **Audit cheaply** · Under [#10238](https://github.com/aiur-team/aiur/issues/10238) and [#10239](https://github.com/aiur-team/aiur/issues/10239), check absent evidence, long silence and changed decisions first. Sample apparent successes too. Give Meta Improve only approved excerpts and compare the desired outcome with the result. Count missed cases, false alarms, tokens and review time. Use Request only where the answer changes the work.

## 2. Let Executor leave

Use Executor for conversation, priorities and ambiguity. A host must still run the queue, event reader, listener and authorized launcher when every agent exits. A worker can ask directly. In [#9346](https://github.com/aiur-team/aiur/issues/9346) close Executor, hold one step under [#10237](https://github.com/aiur-team/aiur/issues/10237), let unrelated work continue and answer the original decision twice. Expect a single authorized resume. Reconnect a silent gateway and check ownership and prior effects before replacement. This remains a test of a running system.

## 3. Prove the worker received its context and both sides can resume

The [worker and reviewer trace](JOURNEY.md) separates the trigger, authority, attempt, message and read receipt. Recheck a changed role, fresh guide revision and required tool in the actual receiving session. Record what advice the worker used and how the result differs without it. A role is a choice of guidance. Access still comes from the authorized host.

[Locked-store recovery](https://github.com/aiur-team/aiur/pull/10389) narrows a failure at pickup. Test reviewer admission [#10378](https://github.com/aiur-team/aiur/issues/10378) and partial fixes [#10379](https://github.com/aiur-team/aiur/issues/10379) independently, then install both for [#10380](https://github.com/aiur-team/aiur/issues/10380). Run the uncertain post in [#10381](https://github.com/aiur-team/aiur/issues/10381) alongside them. A reader must find the same effect after losing the acknowledgement. A green writer test alone cannot close [#9095](https://github.com/aiur-team/aiur/issues/9095) or [#9133](https://github.com/aiur-team/aiur/issues/9133).

## 4. Allow proportionate delegation

Keep the configured account order, effort and version rules in the existing routing path. Choose a low-cost eligible route for routine work. Compare native delegation with a separate worker against the same requirements for messaging, history, isolation, stop and recovery. A helper with no direct user channel cannot take a ticket that promises one.

When complexity changes, record the reason, old route, new route and limits checked. An agent can change within explicit project authority. Ask before exceeding it. No silent switch to another payer. No universal spending threshold was selected. An estimate can guide a recommendation. Only a host that actually enforces a cap may promise a hard limit. See the [operation map](OPERATIONS.md) and [worker checks](JOURNEY.md).

## 5. Keep a progress report separate from consent

| Situation | Expected behavior | Check |
| --- | --- | --- |
| Long step | Show a configurable percentage, short activity, authorized screenshot, time and source. Share the artifact reference by ticket and worker. Mark stale or unknown progress. | The [progress request](../../../components/group-runner/src/session.ts) accompanies the next ordinary turn. Test a long silent command when no new turn starts. Start with existing observations. Measure time saved and extra calls before adding wall-clock polling. |
| Decision | Show one summary, recommendation, alternatives, optional detail and images. Chat, inbox and the game wrapper read the same revision. | In [#10295](https://github.com/aiur-team/aiur/issues/10295) exercise thumbs up, thumbs down, notes, revise and reject all. Leave selection empty, then change options while a reply is in flight. Reconcile a lost receipt. The 132 synthetic responses do not prove the real UI. |
| Preference | Let a person set interruption preferences by project and area, including opting out of routine prompts. Repeated feedback can suggest a rule. | Test delegated observation and response under [#10237](https://github.com/aiur-team/aiur/issues/10237). Require explicit standing authority. Keep protected approvals, spending and image choice with the authorized person. Silence grants nothing. |
| Later answer | Permit a reversible default only by policy, leave the question visible and hold only the consequential step. | Race the changed answer with landing. Update current work. After merge, use one linked correction, reusing an existing one when possible. Preserve the original completion. Deliver the decision revision, prior context, shipped revision and new check to the next worker. Repeat the answer after a lost receipt. Check [#10234](https://github.com/aiur-team/aiur/issues/10234) and [#10238](https://github.com/aiur-team/aiur/issues/10238). |

Exercise inbox behavior and reader position separately under [#9906](https://github.com/aiur-team/aiur/issues/9906) and [#10296](https://github.com/aiur-team/aiur/issues/10296). Use the [existing wait rules](../../../components/request/examples/WAITS.md) for responsibility.

## 6. Dispatch at the rate the project can finish

Read arrivals, landings, checks per landing, oldest open PR and conflicts for the actual target. Confirm whether its native queue is enabled. Keep the same [landing observation](../../../components/merge-queue/src/observe-landing.ts) for a direct or managed queue. Under [#10235](https://github.com/aiur-team/aiur/issues/10235) compare normal dispatch, finish-first routing and a last-resort hold on new work for that target. Use capacity for orphan review, local checks and one batched repair. Refresh near the head. Preserve hosted requirements, independent projects and protected approvals. Compare repeated runs, waiting, branch churn and delivery time. A workflow file by itself cannot prove which route ran.

## 7. Measure the outcome and the cost

Use [#10248](https://github.com/aiur-team/aiur/issues/10248) to identify actual calls. [Telemetry](../../../components/group-telemetry/examples/invocations.mts) records each observation. [Analytics](../../../components/group-delivery/examples/activity.mts) reads a fixed scope. Experiments defines a comparable cohort. Optimize proposes changes. [The measurement plan](MEASUREMENT.md) keeps incomplete work, manual relays, cost, quality and playable delivery visible. A faster merge can still leave a creator waiting.

## 8. Put consequences behind a checked transition

Ask what happens if the agent overlooks one sentence. Use judgment for interpretation, decomposition and tradeoffs. Put ownership, authority, deadlines, idempotency and confirmation in the receiving operation. Start with the [four review boundaries](JOURNEY.md#4-who-owns-each-transition-in-review). For each, omit the instruction, duplicate a delivery and change the recipient's authority. Only add a new check when the earlier boundary cannot prevent a material failure.

Keep the present languages through end-to-end acceptance. A component-specific Rust comparison later needs the same caller, failure cases, deployment size, performance and maintenance measurements. A language change alone will not connect the missing triggers.

## 9. Keep a small, legible proof baseline

Use one or two material claims per **public group** as an index. Link each to the precise operation and its assumptions. A skill can state a required human check without suggesting its judgment has a mathematical proof. Start with one accepted attempt surviving a lost launch response. [Verify preview](https://github.com/aiur-team/aiur/pull/10333) and [proof accounting](MEASUREMENT.md) distinguish the model, implementation and observed host. Recheck [#9544](https://github.com/aiur-team/aiur/issues/9544) and [#9553](https://github.com/aiur-team/aiur/issues/9553) against current behavior whenever the reference changes.

## 10. Adopt Aiur in OGM one operation at a time

1. **Build OGM.** Let the existing coordinator compare pinned read-only recommendations with its decisions on actual development tickets. Keep OGM dispatch, review and writing authority. Record whether the recommendation changes anything.
2. **Embed a reader.** Follow the [OGM integration study](https://github.com/aiur-team/aiur/blob/92542918610cea651da3d95be3dd0def96254c2d/docs/research/2026-12-30-build-state/OGM.md). Compare [Build Order](https://github.com/aiur-team/open-game-maker/issues/4797), [ticket detail](https://github.com/aiur-team/open-game-maker/issues/4798) and tasks first. Exercise revoked access, fallback, missed messages and restart before decisions and chat. Keep creator scope, game rules, assets, playability and presentation in OGM. Pin the smallest import. The proposed installer [#9422](https://github.com/aiur-team/aiur/issues/9422) is unnecessary for that reader.
3. **Roll out.** Require proof of invocation, parity and a tested rollback before replacing the old reader. Give a write operation exactly one owner. A separate decision must authorize any writer change. Retire transitional code only after a reversible trial on real inputs. Production is a separate release decision.
