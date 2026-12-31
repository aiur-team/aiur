# From a confirmed merge to the game controls

December 31, 2026 · [Trusted V1 d2faed5f](https://github.com/aiur-team/aiur/tree/d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b) · [Factory steps 9.1–9.3](https://github.com/aiur-team/aiur/blob/d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b/docs/research/2026-12-30-readiness/DELIVER.md#L101-L109) · [Start the earlier review](../review-restart/README.md)

**The previous build played correctly. The requested build could play incorrectly.** Both happened in this local exercise. A serving check needs the expected revision, the actual bytes, the route, a result the player can see and evidence that the target stayed stable during the read.

A second local observation matters to [Inbox #10414](https://github.com/aiur-team/aiur/issues/10414). All six completed selections still had both original dispatch rows marked open. A host that counts those rows alone would report twelve unresolved sends after independent confirmation. Keep the original dispatch record and consult exact readback. Waiting for a late reply, a known refusal and a verified effect need distinct treatment.

This is a fixture for [the delivery journey](https://github.com/aiur-team/aiur/blob/d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b/docs/research/2026-12-30-readiness/JOURNEY.md#5-stop-at-the-promised-outcome). No registry, website, OGM build, hosted service or real traffic was changed. It does not qualify [the live Runner](https://github.com/aiur-team/aiur/issues/9064), [a rollback](https://github.com/aiur-team/aiur/issues/9278) or [the fleet](https://github.com/aiur-team/aiur/issues/9343).

## One change through the handoffs

1. **Start with two actual Git projects.** The [review exercise](../review-restart/README.md) used 22 fresh listeners for a cold recovery and 19 for a missing association. Both local main branches advanced to the same tree. The second had no confirmed connection to the tested candidate. Only the first moved forward. Ticket 43 advanced in both. [Recorded decisions](landing.jsonl)
2. **Check the landed branch.** The [host](build.mjs) read the actual committed file and executed the two controls again. A successful queue check alone and the wrong tip each left the push check missing. Partial history or two attempts without a known order left it unknown. A deliberately stricter later check on an older input frame failed. Three observations proposed one repair key via Triggers. Nobody dispatched that repair. The original passing case continued separately. The stricter condition is a synthetic test input.
3. **Build and observe the packages.** Only the controls changed. Planning also selected their player client and excluded the manual. The test packed private npm files and used their actual bytes. Separate child processes ran the installed [release operations](https://github.com/aiur-team/aiur/blob/d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b/components/release-automation/publish.ts) with a local [registry adapter](publish-local-release.mjs) and durable SQLite state. The harness supplies the approvals, channel, observations and writer order.
4. **Read the installed game.** The local [two-route fixture](local-player.mjs) installed the pair recovered after a lost player-package reply. It compared installed code, metadata and source references with the build inputs. A separate [reader process](probe.mjs) requested each route over a private Unix socket. No browser was involved. The player starts at position 4 after frame 7. Frames 7, 8, 8 and 9 must yield positions 4, 5, 5 and 6. The pressed key must be released on blur. Both routes first passed on the earlier H3 candidate. Its code matches the landed squash, but its source and package digests differ.
5. **Compare the evidence.** The [host decision](assess.mjs) follows the [Release Manager procedure](https://github.com/aiur-team/aiur/blob/d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b/components/release-manager/SKILL.md). The [controller facts](serving.mjs) are supplied. The requests, bytes, execution, responses and extra read of the temporarily switched version are real local operations. No production controller is implemented by that Markdown procedure.

## What the retries did

[Full results](results.jsonl) · [Independent count](audit.json) · [Assertions against SQLite and player responses](audit.mjs)

There were 50 fresh publication callers over 15 independent scenarios. Four exited deliberately. The local registry accepted 19 files. The host refused three requests before acceptance. No version was accepted twice within a scenario. Eight scenarios had both intended files. Only six selected the new revision.

| Observed condition | Local outcome |
| --- | --- |
| No approval, wrong approval or different contents already at the same coordinate | No new file was accepted. |
| Unreadable registry or a different version in the reply | Unknown remained visible. No selection. |
| Exit after recording intent and before sending the controls | Two later calls left the reservation intact. The dependent player was refused twice before acceptance. A missing file alone could not settle the original intent. |
| Exit after accepting the controls or the player | A different process found the actual files and completed once. The next two reads were current. |
| Exit after selection | Both fresh reads returned current. There was no second selection. |
| Delivery late or permanently unconfirmed | The late file appeared on the third pass and allowed one selection. A file still waiting after three passes kept the original selection. Neither needed another send. |
| One definite refusal | Two calls to the player adapter, one accepted file. This was the only retry that produced acceptance. |
| Both files present without a conditional update | Selection was withheld. |
| Another writer selected revision 3 first | All three calls for revision 2 returned stale. Revision 3 remained selected. |

The initial driver assumed one new writer number per invocation. A deliberate takeover also advances that number. The failing assertion and the recorded selection led to checking the writer at the start of every pass. The test keeps that takeover as a control.

## What the player actually saw

Across 21 paired scenarios there were three joint matches, 17 single-route matches and one case where neither result could be used. Forty-five fresh HTTP readers include two baseline calls and one intermediate check. Each scenario is chosen to test a rule. These counts do not estimate reliability.

| Scenario | What a simple check would miss | Decision |
| --- | --- | --- |
| Earlier H3 candidate | All four positions and blur worked on a different build. | Hold the affected route. |
| First patch H1 | Both behavior and version differed. | Hold the affected route. |
| Host drops the previous frame | The intended build ran. A repeated frame still moved the ship. | Hold for behavior. |
| Serving version changed and returned | The final reads matched. One extra player saw the earlier candidate during the same interval. The serving counter moved from 42 to 44. | Discard the pair. Two new reads at the stable version passed. |
| Deployment ID lost | Exactly one matching operation appeared on the second page. | Recover the ID and check both routes. |
| No unique operation, incomplete history, different audience or instance, unavailable route, expired evidence or unhealthy end state | Healthy output on another route did not answer the missing question. | Retain independently valid evidence. Withhold the joint result. |
| Shared input changes | Both routes still responded correctly. | Recheck both. |

## Repeat locally

Use a clean checkout of the pinned revision with Node 24.22.3, npm 11.19.1, Git, a short local path that supports Unix sockets and the [package build prerequisites](https://github.com/aiur-team/aiur/blob/d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b/TESTING.md#check-a-package). Put this folder and the sibling `review-restart` folder outside the checkout. Set `EVIDENCE` to the full path of this folder. Read the scripts before running them.

```sh
work=$(mktemp -d)
bash "$EVIDENCE/replay.sh" "$work/readback"
```

[The replay](replay.sh) builds 19 private packages from source, installs offline with scripts disabled, runs the two unchanged installed cases, prepares the temporary host, checks the two landings and compares the normalized observations and counts. The output directory retains exact revisions, evidence, local databases, source packages and response histories. Commit timestamps, digests and probe times can vary across repetitions. Comparison uses outcomes and counts after checking those identities inside each run. A fresh installation took 85 seconds here and matched the two normalized landings, 44 release rows and 17 audit fields byte for byte.

The scheduler, approval, job history, registry and deployment records are controlled by test code. The publisher calls are sequential. The takeover is an explicit change at the conditional write. The only projects affected are the disposable ones. A host must still supply the next reader, deliver a repair and produce trustworthy controller and traffic history. The next OGM check must show the user’s real preview opening, going offline and reopening on the expected revision.
