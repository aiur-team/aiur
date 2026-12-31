# Build can still label an ended attempt as Running

December 31, 2026 at 20:08 UTC · [Aiur v1 at 6c9f10f6](https://github.com/aiur-team/aiur/tree/6c9f10f6215b9e0688885f994f05a81debc269ac) · [Dashboard #9906](https://github.com/aiur-team/aiur/issues/9906) · [Run Snapshots #9183](https://github.com/aiur-team/aiur/issues/9183)

**The same row, accessible label and screenshot came from two different histories.** In the first, work had reached 78% with no terminal record. In the second, the attempt had a terminal record without a numeric exit code, and a matching output check had passed. Both rows read “Running” and the live summary counted one running worker. The result repeated when the terminal record had neither a digest nor an exit code.

This is a local integration finding. The events and host are fixtures. The installed Build list and Run Snapshots functions are real. The test does not establish how often a live host supplies such a receipt.

## What the operator saw

| Input to the same active ticket | Run evidence | Build list |
| --- | --- | --- |
| Initial read at position 3 | Waiting for a pause, 42%, fresh | Waiting, 42% |
| Reader offline, asks for 7 | Last position 3, waiting, stale and partial | Unknown, no progress |
| Reconnected at 5 | Running, 78%, fresh | Running, 78% |
| Position 6, exit 0, check for other bytes | Verification unknown | Unknown, no progress |
| Position 7, exit 0, matching check | Verified | Unknown, no progress |
| Position 7, no terminal record | Last phase running, no verdict | Running, 78% |
| Position 7, terminal record without exit code | Last phase running, verified | Running, 78% |
| Empty reader with only start confirmation | Start confirmed, activity unknown, partial, position 0 | Unknown, no progress |
| Corrected progress in an earlier position | Replayed instead of resuming, 31% | Waiting, 31% |

At 390 px the state was visible. The progress text was part of the row's accessible label. At 1440 px the percentage and bar were also visible. Hiding expired progress is correct. The list alone does not explain an old wait, an independently confirmed start, or a finished run. Ticket state must remain independent of these observations.

## Where the distinction is lost

1. [Run Snapshots](https://github.com/aiur-team/aiur/blob/6c9f10f6215b9e0688885f994f05a81debc269ac/components/run-snapshots/src/snapshot.ts#L118-L125) keeps the last observed phase. A terminal record with a null exit and no terminal record both return a null exit. Their entire basic snapshots were equal in the example.
2. The [verification reader](https://github.com/aiur-team/aiur/blob/6c9f10f6215b9e0688885f994f05a81debc269ac/components/run-snapshots/src/evidence.ts#L71-L79) could still distinguish the matching output check. A positive check proves neither continued activity nor ticket completion.
3. The [example host mapping](https://github.com/aiur-team/aiur/blob/6c9f10f6215b9e0688885f994f05a81debc269ac/components/dashboard/examples/build/owner.mts#L49-L58) carries position, coverage, freshness, phase, exit and progress. [Build](https://github.com/aiur-team/aiur/blob/6c9f10f6215b9e0688885f994f05a81debc269ac/components/dashboard/src/build-readings.ts#L127-L160) accepts the same fresh, complete input in both cases. Rewording the label alone cannot recover the missing fact.

**Next acceptance check.** The host should withhold live status when a terminal record exists at the displayed position, even if its exit is unknown. Preserve this fact separately from the numeric exit in the owner contract. A later terminal must leave an earlier view unchanged. Test a healthy running attempt first, then a terminal with exit 0, then one without an exit code. Never infer Done. A start confirmation alone should communicate incomplete history. Check whether an authorized detail view can carry the dated wait and verification result without changing the live meter.

## Reproduction

Use the [Build owner fixture](https://github.com/aiur-team/aiur/blob/6c9f10f6215b9e0688885f994f05a81debc269ac/components/dashboard/examples/build/owner.mts), installed planner and installed snapshot reducer. For ticket 5 clear the fixture's ticket pause and keep the run's wait. Pin the snapshot age limit to 1,000 ms. Freeze the board on the original ticket generation. The independent clock starts at the frame's observation time.

- Save the first three events and the stream end as a checkpoint. Ask for position 7 without a source at 20 ms and again at 2,000 ms. Keep the actual position 3.
- Add resume at position 4 and progress 78 at 5, at offsets 2,050 and 2,060 ms. Close the stream through sequence 5. Compare a fresh read to restoration. Confirm the same projection.
- Read through 7 at offset 2,080 ms. Test with no receipt, with exit 0 at position 6 and with that exit set to null. Check another output at 6 and the exact output at 7. Keep the ticket, clock and visible events identical. For the running control remove the terminal only. Compare the active row, live summary, accessible name and full screenshot.
- Exercise a different attempt's check, a later unfinished check, a missing progress event, a replaced prefix, a start-only reader and a disconnect after exit. A deliberate incorrect read using the requested position 7 instead of saved position 6 credited a later pass too early.

Two independent local installations each rendered 15 scenarios at 390 and 1440 px in light and dark, 60 readings per installation. Node 24.22.3 and Chromium 156.0.8078.79. The two structured reports matched. All 24 selected screenshots per installation matched their counterparts byte for byte. For each width and theme the images for “no terminal” and “terminal with missing exit” were identical. Each refresh read the run once and left the input board unchanged.

Only summarized run fields reached the browser. The test used a local clock, simulated readings, a serialized checkpoint and a local browser fixture. No real agents, live services or game sessions participated. No evidence of a production incident. The terminal display was represented by structured fields. Actual terminal UI parity, end-to-end telemetry delivery and the independent recovery check remain open. This exercise does not activate the parked ticket.
