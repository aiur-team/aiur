# Review and recover without a coordinator

December 31, 2026 · [Merged V1 de8ecdf3](https://github.com/aiur-team/aiur/tree/de8ecdf30e0984dbba4ee01a7427ee1c9b991b90) · [Triggers #10380](https://github.com/aiur-team/aiur/issues/10380) · [Earlier joined run](../V1-REVIEW-REPLAY.md)

**The local change survived a coordinator exit. It also completed from a cold start without a coordinator.** Another eligible ticket received a review in every case. A fresh process received just a project directory. It had to find the original attempt, determine what the previous process completed and choose the next action from the stores and Git. No person or parent process supplied the next action, finding, review receipt or Git revision.

The [test harness](check.mjs) still starts each reader. It has a fixed limit of 28 calls per scenario and runs them serially. The [reader](listen.mjs) contains host logic that the installed packages require. The project still needs a real event source, a durable host that runs those passes, independently confirmed actor receipts and a separate qualification under [#9064](https://github.com/aiur-team/aiur/issues/9064). Keep [#9346](https://github.com/aiur-team/aiur/issues/9346) open for the broader release exercise.

## What changed in this run

The earlier driver supplied each next operation. This host starts with two tickets, a local Git repository and controlled failures. When the coordinator runs, it misses the ready event, loses an admission reply, recovers the same review through the mirror and exits immediately after the simulated provider saves the first turn. The replacement reads the existing state instead of starting that turn again. In the cold path only the project fixture runs first.

Both defects caused real test failures in a disposable JavaScript project. Repeating an input frame moves a ship twice. Losing focus leaves a key down. The two findings produce one repair admission, one wake and one queued message to the same writer. The first attempted fix leaves a failing test. Only after the second push and a fresh independent checkout do both tests pass. A previous approval cannot cover the new head. The queue receiver records the accepted change before the caller exits. Another process reads the same queue entry, prepares one squash and exits after pushing to the local bare repository. A fresh observer verifies the tip, parent, saved association, tree and tests.

## Observed outcomes

[Machine-readable results](results.jsonl) · Each run used 193 listener processes for 13 disposable projects. The coordinator and fixture setup processes are separate. Four scenarios produced confirmed local integrations, each with one queue submission and one lookup. Nine held. Every terminal outcome was read three consecutive times. The counts below exclude repetitions of the full study.

| Case | Readers | Observed result |
| --- | ---: | --- |
| `drop` | 20 | The first reviewer ran once. A different ticket continued after coordinator exit. The fresh review and merge finished. |
| `cold` | 22 | No coordinator ran. The reader discovered both tickets, completed ticket 43 first and recovered ticket 42. |
| `reverse` | 20 | Firing was fixed first. Movement held the new review until the second fix. The merged tree matched the other runs. |
| `sibling` | 21 | The caller also lost the independent ticket’s admission reply. Ticket 43 still received exactly one review turn. |
| `no-stop` | 3 | The provider still showed the earlier review running. Nothing was posted or assigned to the writer. |
| `no-page` | 6 | The host could not confirm its original post. Two posts remained, one investigation opened and nothing was sent to the writer. |
| `no-send` | 8 | A reservation survived a process exit before sending. The endpoint remained empty and the receipt stayed unknown. |
| `no-answer` | 13 | The second finding stayed open. No second review or queue admission occurred. |
| `no-decision` | 17 | Both tests passed and the reviewer finished. Without the simulated owner decision the queue remained untouched. |
| `no-entry` | 18 | Loss before the queue receiver saved a record stayed uncertain. No second submission occurred. |
| `no-link` | 19 | The local branch actually advanced. With the candidate association withheld the reader could not claim the change landed. |
| `shared-sweep` | 9 | Only the first finding arrived when two sweep events reused the same observation ID. The second stayed held. |
| `old-sweep` | 17 | A webhook recovered admission but left the original mirror delivery unacknowledged. It was still pending when the head advanced. |

## Two host mistakes found by running it

1. **Do not use the sweep batch ID for every finding.** With one reused ID, the second record disagreed with the first under [the same occurrence key](https://github.com/aiur-team/aiur/blob/de8ecdf30e0984dbba4ee01a7427ee1c9b991b90/components/group-triggers/plan.ts#L51-L52). The host now uses a stable observation ID from the original review and the exact finding and post. Hook and sweep remain separate observations. The same writer still receives a single repair.
2. **Finish the original delivery.** The cold listener initially recovered its first admission through the hook alone. On the next review the [mirror](https://github.com/aiur-team/aiur/blob/de8ecdf30e0984dbba4ee01a7427ee1c9b991b90/components/repository-mirror/src/sweep.ts) first delivered the older event. The example correctly rejected that head mismatch. Draining the original receipt under the original head cleared the outstanding record before advancing. A host first returning after the head has already advanced still needs a way to reconcile that event. Do not acknowledge it on the strength of a different admission.

Both mistakes have dedicated controls. These are findings about how to call the installed packages. Neither requires treating a missing record as success.

## Evidence boundaries

The [project fixture](project.mjs) supplies the current grants, two ready tickets and a fixed scenario. The [coordinator](coordinator.mjs) and every listener are real, short-lived Node processes. The [game project](game.mjs) uses local Git clones, commits, pushes and real assertions. The [landing check](landing.mjs) stores a local queue receipt and expected candidate before the push. SQLite state survives abrupt exits. The [adapter](pair.mjs) and [shared ticket binding](unify.mjs) reuse the two trusted installed examples in a disposable folder. No installed package is edited.

The actors, their account and route, ticket permissions, role receipts, owner decision, PR provider and hosted queue are simulations. The explicit process exits exercise loss of the caller at known boundaries. They do not model machine loss, parallel writes or verified external worker termination. The game is a small test subject. This is separate from actual Open Game Maker usage. No remote repository is written, no external provider is called and nothing is deployed by the exercise.

## Repeat

Review the sources first. Start from a clean checkout of the exact revision above with Node 24.22.3, Git and the [documented package prerequisites](https://github.com/aiur-team/aiur/blob/de8ecdf30e0984dbba4ee01a7427ee1c9b991b90/TESTING.md#check-a-package). Set `EVIDENCE` to the absolute path to this evidence directory outside the checkout. Use a fresh disposable location for output.

```bash
(cd "$EVIDENCE" && sha256sum -c evidence.sha256)
out=$(mktemp -d)
bash "$EVIDENCE/replay.sh" "$out/independent"
```

[The script](replay.sh) packs the private components, installs offline, runs the two unmodified cases, prepares the temporary host, checks all scenarios and compares the aggregate records. The temporary project folders retain the trace, Git repositories and databases for inspection. Raw Git commit IDs can change with commit times. The asserted integrated tree is `c9a2b412bbc1dee9dc16ba2b6540bd78d6d29625`.

The repeat from a second fresh installation completed in 90.464 seconds on December 31. The two original cases passed. The 13 records matched the first run byte for byte. No claim about provider speed or the cost of a live build follows.
