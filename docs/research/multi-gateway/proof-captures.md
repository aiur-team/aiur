# Runbook captures for `aiur gateway prove`

The proof runner checks data from [MPG-109](../MPG-109.md),
[MPG-210](../MPG-210.md), and [MPG-701](../MPG-701.md). Gather inputs on the test
gateways during the runbook's test windows. Schedule this collection around
probe dispatch, outages, recovery, and the tested permissions. Use the
runbook's cleanup and dead-man timers when setting up an outage or a pause.

Pass the resulting JSON object with `--capture FILE`. Use one key per test ID
and include observed values under it. The capture is a local working file.
It may contain identities, addresses, credentials from diagnostic output, and
sensitive topology. Markdown reports contain check IDs, outcomes, and fixed
descriptions. For a complete example of the format, see the
[launcher test captures](../../../packaging/npm/aiur-cli/test/gateway-proof-captures.mjs).

## Common fields

- Times such as `at`, `start`, `end`, `stoppedAt` and `restoredAt` are ISO 8601
  UTC. Fields ending in `Ms` are milliseconds.
- A command result is `{"exit":69,"stdout":"","stderr":"..."}`. Capture its
  actual exit status even when the runbook expects a failure. For a normalized
  count use a JSON number. Record an observed zero explicitly.
- `runs` contains `{ticket,gateway,start,end}` from the MPG-109 transcript
  exporter, or supply `rowsFiles` with two TSV paths relative to the capture.
  Use stable gateway names across the two exports. For a transfer's run rows
  use gateway IDs to join to `owner.json`.
- `owners` contains the raw ownership history records for the probes, or supply
  `ownersFile` pointing at the runbook's NDJSON file relative to the capture.
  Include every epoch through the end of the scenario. `prs` contains
  `{ticket,gateway}` for every PR for those probes in the window. Classify the
  gateway as in MPG-109. `duplicateGatewayLabels` is the number of probe tickets
  with multiple gateway labels in the issue-event export.
- In two-host tests use distinct gateway identities. Use the observed registry
  hashes for equality comparisons. A screenshot or approval alone does not
  satisfy the automated assertions for its scenario.

## Collect transcript and ownership evidence

For a live R1 or A1, set `workspaceRoots` to a mapping of two gateway labels
to their workspace directories. Each directory contains per-ticket
`logs/agent.ndjson` files. Make both roots readable locally, for example by
copying the remote workspace logs to a local directory. Paths are relative to
the capture or absolute. Set UTC `start` and `end`, and optionally pass
`probeTickets` to limit the export to those ticket IDs.

The launcher exports run rows itself and fetches the corresponding ownership
histories from the checkout's `origin` into a temporary Git repository. This
replaces `rowsFiles`, `runs`, `ownersFile`, and `owners` for that scenario.
The same inputs work for R2, A5 outage records, A13 and A14 when their
observation windows are available. Collect PR and label counts separately.
R1 can supply the transcripts for R4 and the owner history for R1b.

## Live peer checks

Supply `--peer NAME` to run status, list, wrong-pin, selector parity and
unreachable write checks. Use a registered peer with its identity pinned.
The wrong-pin and legacy selector checks use temporary registry entries.
The write transport check uses a deliberately unreachable loopback endpoint.
For the G7 recovery and audit assertion, collect the runbook observations on
the actual receiving gateway. The runner never stops a daemon.

## Ownership

| Test | Capture |
| --- | --- |
| R0 | `localBuild`, `peerBuild`, `localGateway`, `peerGateway`, `localOwnership`, `peerOwnership`, `clockSkewMs`, `store` (`shared` or `absent`). |
| R1 | `start`, `end`, `runs`, `owners`, `prs`, `duplicateGatewayLabels` for the soak. |
| R1b | `contestedTickets` and `owners` for the probe claims. |
| R2 | `runs`, `owners`, `prs`, `duplicateGatewayLabels`, `stoppedAt`, `restoredAt`, `ownershipUnknown`, `foreignRuns` for the store outage. |
| R2b | `dispatchGapMs` and `pollIntervalMs` after the store returns. |
| R3 | `windowMs`, `offlineOwnedRuns`, `changedRefs`, `unownedRuns`, `ownerGateway`, `offlineGateway`. |
| R3b | `before` and `after` ownership records, `runs`, and `oldPrAutoMerge` (null when there was no old PR). |
| R4 | Clean `runs` from R1. The runner creates the negative control in memory. |

## Gateways

These keys also apply to the MVP capture. For status use the whole
`aiur gateway list --json` response from each observation. For discovery use
the `gateways` array. Use audit rows from the receiver, scoped to the calls
in the test window.

| Test | Capture |
| --- | --- |
| G1 | `online`, `offline`, `peerIdentity` from the peer identity file, `sinceCutMs`. |
| G2 | `before` and `after` discovery arrays, `peerIdentity`, `tailscaleAvailable` at manual registration, `manualRegister` and `manualStatus` results, `registryBefore` and `registryAfter` hashes. |
| G3 | `selectedIdentity`, `labelIdentity`, `peerIdentity`, `localIdentity`, `wrongPin` result. |
| G4 | `pause`, `resume`, `callerIdentity`, and `audit` rows after the native grant approval. |
| G5 | Denied `pause` and `grant` results, `audit` rows for the receiver denial, and `registryBefore` and `registryAfter` hashes. |
| G5-bypass | `httpStatus`, response `error`, `audit`, and registry hashes before and after the direct request. |
| G6 | `online`, `offline`, `localAgents` from the peer, `ownedTickets` from ownership refs. |
| G7 | Unreachable `pause` result, `durationMs`, `pausedAfterRecovery`, `replayedAuditEntries`. |
| G8 | `ownerBefore`, `ownerAfter`, `peerIdentity`, `foreignRuns`, `message` result. |
| G9 | `instanceIdentity`, `gatewayIdentity`, `legacyRegistryIdentity`, `mixedSelectors` result, `localBefore` and `localAfter` arrays of comparable exit codes and output-shape observations as strings. |
| G10 | `selfStatus`, `thirdStatus`, `selfError`, `thirdError`, `audit`, and registry hashes before and after both requests. |

Use the native grant confirmation on the receiver with
`aiur gateway prove gateways --peer <caller> --grant-step G4 --instance <local-key>`. For G10,
run `aiur gateway prove gateways --peer <other-peer> --grant-step G10 --instance <local-key>` on
each receiving gateway, then confirm there. Open the G4 request before G4
and the G10 requests only when testing the full-trust boundary. Both native
Commands keep dispatch running and require a human dashboard confirmation.

## MVP

Set `runId` to a stable name for the test run using up to 64 letters, digits,
underscores or hyphens. The runner uses it to request at most one Command
per missing A7 or A10 operator step. Include G1–G10 and the following data.

| Test | Capture |
| --- | --- |
| A1 | Same inputs as R1 plus `ownershipUnknown`. |
| A2 | `status` JSON, `probeDaemon`, `mainDaemon`, `sandboxStateIsolated`. |
| A3 | `samples` every 30 seconds for ten minutes, each `{at,a,b}` with per-project running counts. |
| A4 | `highReadyBefore`, `lowRunning`, `lowAvailableSlots`, `nextDispatch` (`high` or `low`), `stoppedAgents`. |
| A5 | `localDown`, `peerDown`, `storeDown`, each with `runs`, `owners`, `prs`, `duplicateGatewayLabels`, `foreignRuns`, `firstDispatchMs`. For `storeDown` also supply `stoppedAt` and `restoredAt`. |
| A6 | `windowMs`, `offlineOwnedRuns`, `ownerGateway`, `offlineGateway`, `before`, `after`, `runs`, `earlyTransfer`, `unknownTransfer`. |
| A7 | `localQueue` and `peerQueue` arrays of effective order by probe ID, `humanMoved` probe ID, `convergenceMs`, `maxOrderFlips`, `newOutboxRows`. |
| A8 | `runningBefore` count, `handoff` from `aiur status --handoff --json`. |
| A9 | `before`, `after`, `runs` as for R3b, `ownerLabel`, `expectedOwnerLabel`, `oldOwnerRuns`, `oldOwnerReviewWakes`, `newOwnerReviewWakes`, `newOwnerClaim`, `oldOwnerClaim`, `newOwnerExecutor` (claimant), `unsupportedRepo`. |
| A10 | `homeLoadsMs` and `gatewayLoadsMs` arrays of three browser timings each, `screenshotShowsUnreachable`, `peerAgeMs`. |
| A11 | `windowMs`, `localPausedRuns`, `fleetPausedRuns`, `pausedProjectRuns`, `peerRunsDuringLocalPause`, `otherProjectRuns`, `localFleetOutcome`, `peerFleetOutcome`. |
| A12 | `offlineOutcome`, `reconnectedPause` (`fleet` during fleet pause), `windowMs`, `runsBeforeResume`, `resume`. |
| A13 | `runs`, `owners`, `prs`, `duplicateGatewayLabels`, `boot`, `adoptionsDuringOutage`, `runsDuringOutage`, `foreignRuns`, `firstDispatchMs`, `ownershipUnknown`, `resolved`. |
| A14 | `runs`, `owners`, `prs`, `duplicateGatewayLabels`, `pidsBefore`, `pidsAfter` (sorted string arrays), `duplicateLeases`, `orphanLeases`, `ownershipUnknownLocal`, `ownershipUnknownPeer`, `resolvedLocal`, `resolvedPeer`, `firstDispatchMs`. |
