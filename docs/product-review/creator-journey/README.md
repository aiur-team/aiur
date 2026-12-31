# One creator request through two game routes

December 31, 2026 · [Aiur V1 d2faed5f](https://github.com/aiur-team/aiur/tree/d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b) · [Journey](https://github.com/aiur-team/aiur/blob/d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b/docs/research/2026-12-30-readiness/JOURNEY.md) · [Input](input.json) · [Local closure after restart](receipt.json)

**The local controls ticket closed once. The title correction stayed open.** A separate caller got the same closure receipt after the first one committed and exited. The ticket had three requirements. Landing the change met only the first. Independent player reads had to cover both play and practice.

This is an installed exercise with a deliberately small first change. A person supplied the interpretation, the approved scope, the tests and the points at which the host runs. No model designed the game. Neither an OGM user nor a live provider took part.

```text
Use Aiur to build a space combat game.
```

The test treats that sentence as context. The simulated creator asks for the shared controls to land, for a repeated frame to move the ship only once and loss of focus to release fire on both routes, and for a visible title. The [local input](request.mjs) carries those requests. Later the title changes from Courier to Meridian.

## Follow the same ticket

| Step | Observed result | What supplied the next action |
| --- | --- | --- |
| Intake and Tracker | Four released outcomes. The first creation reply was lost. Reopening found the original ticket. Exactly two create calls left two tickets. | The host supplied a split of the request and explicit release decisions. |
| Build Order | Controls `T5` ranked first. Title `T10` ranked second. Both appeared in the same dependency wave. | The host supplied rank and the complete set of prerequisites. No scheduler ran. |
| Work Claims | The controls reservation reply was lost. A fresh call recovered generation 1, with one current lease per ticket. A changed tracker revision did not pass pickup. | The test supplies the same local writer and a fixed owner clock. The two leases demonstrate eligibility and separate reservations. |
| Review and merge | The caller preserved the generated references, ticket generations and claim generations into the local review. Two findings led to one repair and a fresh review. The independent title review advanced first in the cold case. | The host supplied the initial code and review facts. The listener recovered the next operation on each restart. The reviewer and writer are simulated. |
| Publication and play | Main was tested separately. The current package pair survived a lost reply. Real HTTP requests exercised both controls through both local routes. | All publication and controller services are fixtures. The local server ran the installed code and answered over a private socket. |
| Acceptance and closure | The first local pair earned `P3` and `P4`. The tracker changed once. Two fresh processes recovered the same receipt after exit. The separate title ticket was still open with its second outcome version unreleased. | The host collected the observations, supplied the current decision and initiated closure. It did not send the new title to a worker. |

The order comparison matters to [OGM #4797](https://github.com/aiur-team/open-game-maker/issues/4797). My first assertion expected the wave to preserve display order. It failed with `T10, T5`. The [reader](https://github.com/aiur-team/aiur/blob/d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b/components/group-build-order/planner/compareOrder.ts) keeps its ranked rows separate from the dependency analysis. Use the rows for display. Two members of one wave have no hard ordering between them. Taking the first wave member as the creator’s first choice would have picked the title. OGM’s own dispatcher remains the decision maker. This is a consumer check for OGM to repeat on its own build.

## What was sufficient to close

[Twenty-one alternatives and five extra checks](choices.jsonl) · [Review traces](landing.jsonl) · [Release outcomes](../release-replay/results.jsonl)

- Three alternatives met every requirement. Both routes worked on the expected change, the missing deployment ID was recovered from complete history, or a fresh pair passed after a temporary version switch.
- Two had a known failure. The first patch did not serve the landed change. The practice route ran the right build with the wrong input and failed the check.
- Sixteen remained unknown. The previous working candidate returned the expected positions without the landed revision. That combination was inconsistent. Missing, changed or partial controller evidence also withheld closure.
- Removing one route, withholding the complete list or dating one read before the agreement prevented closure. Changing the second route between the first reading and the conditional write prevented both attempted writes.
- On later evidence from the same installation, the play result still held, practice regressed and a repeated read produced the same repair key. A version switch left uncertainty. A fresh stable check held. The original saved result stayed unchanged. No repair was dispatched.

Only the first successful pair was used for the persistent closure. The other decisions are alternatives on separate copies of the same input. A later observation exercises the saved-proof reader independently. The harness replays pre-recorded observations in each comparison. It does not continuously monitor a running game.

## What is joined and what is still supplied

The [input adapter](pickup-host.mjs) reuses the disposable host in the unchanged installed pickup case. [State checks](identity.mjs) read the saved Intake and Tracker snapshot before each listener starts. [The connector](connect.mjs) substitutes the actual two ticket identities in temporary copies of the earlier test hosts, including the sibling’s different generation. It never edits an installed package. The [evidence adapter](proof.mjs) checks the ticket, owner, review head and real landed Git tree and interprets the two local reads. The [closure host](close.mjs) calls installed Tickets acceptance, closure and earned-proof operations.

The host uses a fixed simulated clock for leases and a real local clock for player evidence. A snapshot check at process start cannot keep a concurrent owner from changing state. The tracker owner and review owner use separate local stores. This exercise passes checked identity between them and does not establish atomic coordination. The claim and creation interruptions use a scripted lost reply, save the resulting state and exit. The final caller really exits between a local SQLite commit and return. A second lookup must use the durable decision.

Remaining work includes real start recovery under [#9064](https://github.com/aiur-team/aiur/issues/9064), ongoing dispatch under [#10380](https://github.com/aiur-team/aiur/issues/10380), the real writer stop in [#10413](https://github.com/aiur-team/aiur/issues/10413), confirmed correction delivery under [#10408](https://github.com/aiur-team/aiur/issues/10408), and an OGM creator session. Nobody should mark those complete from this run.

## Reproduce the exercise

Use a clean checkout at the exact V1 revision above and the [build prerequisites](https://github.com/aiur-team/aiur/blob/d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b/TESTING.md#check-a-package). Keep `creator-journey`, [review-restart](../review-restart/README.md) and [release-replay](../release-replay/README.md) together outside it. Use a short temporary path with Unix socket support. Review all scripts and set `EVIDENCE` to the absolute path of this folder.

```sh
work=$(mktemp -d)
bash "$EVIDENCE/replay.sh" "$work/creator"
```

[The driver](replay.sh) packs 22 private libraries, installs offline, runs five existing cases first and starts fresh clients for each interruption. The two review histories, branch and registry outcomes, player reads, acceptance decisions and final receipt are checked against stored results. Exact commit times, source IDs and digests are checked within a run and may differ between runs.

The clean repetition took 90 seconds with Node 24.22.3, npm 11.19.1 and Git 2.56.1. All five existing cases passed. The 41 listener calls, 50 publication callers, 45 player reads and the two normalized recovery receipts matched. The counts describe this controlled test only.
