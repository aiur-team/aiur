# From a misleading Build row to a verified repair

December 31, 2026 · [V1 at 6c9f10f6](https://github.com/aiur-team/aiur/tree/6c9f10f6215b9e0688885f994f05a81debc269ac) · [Tickets #10234](https://github.com/aiur-team/aiur/issues/10234) · [Build Queue #10235](https://github.com/aiur-team/aiur/issues/10235) · [Intake #10236](https://github.com/aiur-team/aiur/issues/10236)

**A desktop pass can coexist with an open repair.** After the same problem appeared on a phone, the installed desktop check said `holds`. The repair correctly stayed `open` with `phone` missing. A caller using the first answer alone would have closed the repair too soon in every ordering tested.

This local rehearsal joined browser observations to ticket closure, recovery, a real queue reorder and notification receipts. It preserved the original closure. No production ticket, deployment, priority or message changed.

## What the browser tested

The [Build replay](V1-BUILD-REPLAY.md) found a terminal record with no numeric exit that still looked active. Before this exercise the check was fixed to require genuine progress, a genuine wait, recovery after reconnect, and no live state or meter on disconnected or ended readings. Each run checked the row and its accessible name across seven situations and both themes. The desktop width was 1440 px and the phone width 390 px. The phone was a browser viewport.

| Local controller revision | What the host supplied | Observed result |
| --- | --- | --- |
| 7 | Test control withheld a live sample only when the source already had a terminal record at the cutoff | Desktop passed. This established the earlier proof. |
| 8 | Current example mapping | Both failed. Two kinds of ended run still showed Running in both themes. |
| 9 | Same test control as revision 7, remeasured | Desktop passed first. Phone passed later. |
| 10 | Current example mapping again | Both failed again. The desktop failure alone was submitted for the next occurrence. |
| 11 | Negative control withheld every reading | Failed. It hid real progress and waiting. |

The controls change a local host input. They demonstrate the precision required of a future fix. No product implementation changed. In the controller model the check was independent. The same lead prepared and ran this local rehearsal, so it supplies no independent field attestation.

## What the operators would see

1. A merged ticket stayed open with the switch off, missing evidence, a stale revision, the wrong build or audience, an author check, or an unsettled second promise. Changing the decision during closure produced uncertainty and zero writes. One matching check closed the original once.
2. The desktop failure and a confirmed phone report arrived phone first, desktop first, or concurrently. Their wording and source differed. Both observations survived. Reading a report twice added nothing. A reminder requested status. A second caller recovered after the first dropped its reply. A caller whose permission had ended could not file. Four competing calls produced one linked repair with two needs and both outcomes.
3. Only after finding that open ticket by the exact repair key did the host project its reference and generation into Queue. While held, or when given a stale generation, it did not move. Closing the repair prematurely and reconciling reopened the same ticket. With the hold released the order changed from `A X B Y repair` to `A X repair Y B`. X and Y belonged to another project and stayed in place. Four retries after a lost reply caused no second move. B's prior priority setter received the notice in the local simulation when submission took place.
4. In the two runs interrupted after submission, retries kept one submission. The receipt stayed unknown until delivery evidence arrived. Only evidence from the exact recipient turn changed it to consumed. In the run interrupted after reservation but before submission there were **zero submissions**. The receipt remained unknown through retries. A person could still miss this change.
5. An older pass and an unrelated target left the repair open. Revision 9 desktop alone left the phone pending. Both current checks restored the result, preserved the original proof and closed that repair. A delayed request to create it again had no effect. Revision 10 received a new repair. The standing operator order took precedence and remained effective on replay. There were two priority decisions and **one actual move**.

## Where the integration lives

The test used the installed [Tickets decisions](https://github.com/aiur-team/aiur/blob/6c9f10f6215b9e0688885f994f05a81debc269ac/components/group-tickets/examples/ACCEPTANCE.md), [Intake and Tracker host](https://github.com/aiur-team/aiur/blob/6c9f10f6215b9e0688885f994f05a81debc269ac/components/group-intake/test/packed-repeat.test.mts), [Queue raise](https://github.com/aiur-team/aiur/blob/6c9f10f6215b9e0688885f994f05a81debc269ac/components/group-queue/src/raise.ts) and [Message Delivery](https://github.com/aiur-team/aiur/blob/6c9f10f6215b9e0688885f994f05a81debc269ac/scripts/packages/cases/priority-notice.handoff.test.mjs). The original Intake example counts a simulated raise. The separate [Queue example](https://github.com/aiur-team/aiur/blob/6c9f10f6215b9e0688885f994f05a81debc269ac/scripts/packages/cases/repair-raise.handoff.test.mjs) starts with a fixture slot. In this rehearsal the host obtained the repair reference and generation from Tracker, indexed it, then called Queue using the original regression key and a fresh Tickets decision under the same SQLite lock.

**What still needs an owner.** A production host must persist and wake the work between reservation, filing, indexing, lifting a hold, applying priority and reconciling notices. The driver explicitly called each stage. It supplied the grant and policy, a common clock, example queue neighbours, the judgment that the phone report was the same fault, and the local receiving endpoint. The local store serialized writes. There was no remote tracker, real rollback, human confirmation, physical phone, OGM deployment or automated scheduler. A missing recipient receipt must stay visible. All linked tickets retain their current state.

## Reproduction record

Use Node 24.22.3, Playwright 1.62.1 and Chromium 156.0.8078.79. Install the ten local archives with scripts disabled. They are Dashboard, Build Activity Board, Run Snapshots, Telemetry, Intake, Tracker, Work Claims, Tickets, Queue and Message Delivery. Recheck the original ticket, observed failure times, revision and exact run start for every proof. Use independent processes on the same local store. Replay all three report orders and compare the saved records after each restart.

The check definition has SHA-256 `6962b14133f2eab872548a2ef2bae16090b59d7b4e9d4465a8255a66f949b647`. The receipts include actual local run times and differ across installations.

Two isolated installations produced the same 112 browser readings each, excluding per-run times and receipt IDs. Each ran 249 fresh caller processes, including 44 submitted in races. Both decision reports were byte-identical with SHA-256 `e4f40e25d8326596f54ee75b585cd8454a66484995f4a81aedc48e1faa98e69d`. Concurrent calls ran through a serial database lock. These results do not estimate the frequency of failures in a live host.
