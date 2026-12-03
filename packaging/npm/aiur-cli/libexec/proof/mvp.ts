import { allZero, check, command, dispatchedAfter, duplicateFree, number, ownershipSoak, record, rows, same, text, timestamp, transfer } from "./checks.ts";
import { sameContent } from "./gateways.ts";

export const mvp = [
  check("A1", "Simultaneous dispatch has no duplicates or ownership holds", (r) => ownershipSoak(r, 1) && allZero(r, "ownershipUnknown")),
  check("A2", "One daemon runs two projects, including the sandbox probe", (r) =>
    rows(record(r.status).projects).filter((row) => row.state === "running").length === 2 &&
    same(r.probeDaemon, r.mainDaemon) && r.sandboxStateIsolated === true),
  check("A3", "Ten minutes of samples respect the configured fleet and project caps", (r) => {
    const samples = rows(r.samples);
    const times = samples.map((sample) => timestamp(sample.at));
    return samples.length >= 20 && times.at(-1)! - times[0] >= 570_000 &&
      times.every((time, index) => index === 0 || (time > times[index - 1] && time - times[index - 1] <= 35_000)) &&
      samples.every((sample) => number(sample.a) <= 4 && number(sample.b) <= 4 && number(sample.a) + number(sample.b) <= 6) &&
      samples.some((sample) => number(sample.a) + number(sample.b) === 6);
  }),
  check("A4", "Lower priority fills idle capacity and higher priority takes the next slot", (r) =>
    r.highReadyBefore === 0 && number(r.lowRunning) === number(r.lowAvailableSlots) &&
    number(r.lowRunning) > 0 && r.nextDispatch === "high" && allZero(r, "stoppedAgents")),
  check("A5", "Surviving gateways dispatch their probes during each outage within ten minutes", (r) =>
    ["localDown", "peerDown", "storeDown"].every((key) => {
      const outage = record(r[key]);
      return duplicateFree(outage) && allZero(outage, "foreignRuns") &&
        number(outage.firstDispatchMs) <= 600_000 && (key !== "storeDown" || dispatchedAfter(outage));
    })),
  check("A6", "Offline ownership remains reserved until an explicit transfer", (r) =>
    number(r.windowMs) >= 600_000 && allZero(r, "offlineOwnedRuns") && same(r.ownerGateway, r.offlineGateway) && transfer(r) &&
    command(r.earlyTransfer, 64, "owner is online") && command(r.unknownTransfer, 64, "liveness unknown")),
  check("A7", "After reconnect, both queues agree and the signed-in human move wins", (r) =>
    sameContent(r.localQueue, r.peerQueue) && (r.localQueue as unknown[])[0] === text(r.humanMoved) &&
    number(r.convergenceMs) <= 120_000 && number(r.maxOrderFlips) <= 1 && allZero(r, "newOutboxRows")),
  check("A8", "Restart adopts running agents without changing provider PIDs or sessions", (r) => {
    const handoff = record(r.handoff);
    const adopted = rows(handoff.adopted);
    return adopted.length > 0 && adopted.length === number(r.runningBefore) && rows(handoff.fallback).length === 0 &&
      adopted.every((row) => number(row.provider_pid_before) === number(row.provider_pid_after) &&
        same(row.session_id_before, row.session_id_after));
  }),
  check("A9", "Delegated work and its review wake reach the new owner alone", (r) =>
    transfer(r) && same(r.ownerLabel, r.expectedOwnerLabel) && allZero(r, "oldOwnerRuns", "oldOwnerReviewWakes") &&
    r.newOwnerReviewWakes === 1 && command(r.newOwnerClaim, 0) && command(r.oldOwnerClaim, 1, `is claimed by ${text(r.newOwnerExecutor)} until`) &&
    command(r.unsupportedRepo, 64, "does not run")),
  check("A10", "Dashboard and gateway pages load under three seconds with a peer unreachable", (r) =>
    [r.homeLoadsMs, r.gatewayLoadsMs].every((sample) => Array.isArray(sample) && sample.length === 3 &&
      sample.every((duration) => number(duration) < 3_000)) &&
    r.screenshotShowsUnreachable === true && number(r.peerAgeMs) > 0),
  check("A11", "Local, fleet and project pauses affect only their targets", (r) =>
    number(r.windowMs) >= 300_000 && allZero(r, "localPausedRuns", "fleetPausedRuns", "pausedProjectRuns") &&
    number(r.peerRunsDuringLocalPause) > 0 && number(r.otherProjectRuns) > 0 &&
    r.localFleetOutcome === "paused now" && r.peerFleetOutcome === "paused now"),
  check("A12", "Offline peer reconnects paused and dispatch stays held until fleet resume", (r) =>
    r.offlineOutcome === "will pause on reconnect" && r.reconnectedPause === "fleet" &&
    number(r.windowMs) >= 300_000 && allZero(r, "runsBeforeResume") && command(r.resume, 0)),
  check("A13", "Daemon boots during a store outage and dispatch resumes after restoration", (r) =>
    command(r.boot, 0) && allZero(r, "adoptionsDuringOutage", "runsDuringOutage", "foreignRuns") &&
    number(r.firstDispatchMs) <= 80_000 && r.ownershipUnknown === 1 && r.resolved === 1 && duplicateFree(r)),
  check("A14", "A store restart preserves live agents and dispatch resumes", (r) =>
    sameContent(r.pidsBefore, r.pidsAfter) && allZero(r, "duplicateLeases", "orphanLeases") &&
    r.ownershipUnknownLocal === 1 && r.ownershipUnknownPeer === 1 && r.resolvedLocal === 1 && r.resolvedPeer === 1 &&
    number(r.firstDispatchMs) <= 60_000 && duplicateFree(r)),
];
