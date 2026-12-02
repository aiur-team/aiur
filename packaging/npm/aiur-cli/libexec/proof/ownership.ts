import { allZero, check, dispatchedAfter, duplicateFree, number, overlaps, ownerHistory, ownershipSoak, record, runs, same, text, ticketId, transfer, uniqueClaims } from "./checks.ts";

export const ownership = [
  check("R0", "Same build, distinct gateways, GitHub ownership, and synchronized clocks", (r) =>
    same(r.localBuild, r.peerBuild) && text(r.localGateway) !== text(r.peerGateway) &&
    r.localOwnership === "github" && r.peerOwnership === "github" && number(r.clockSkewMs) < 1_000 &&
    (r.store === "shared" || r.store === "absent")),
  check("R1", "30-minute soak with six tickets, two per gateway, and no duplicate runs, refs or PRs", (r) => ownershipSoak(r, 2)),
  check("R1b", "Contested tickets have a single epoch-one claim", (r) =>
    Array.isArray(r.contestedTickets) && new Set(r.contestedTickets).size >= 1 &&
    uniqueClaims(ownerHistory(r.owners), r.contestedTickets.map(ticketId))),
  check("R2", "Both gateways dispatch during a store outage without duplicate work or ownership holds", (r) =>
    duplicateFree(r) && dispatchedAfter(r) && allZero(r, "ownershipUnknown", "foreignRuns")),
  check("R2b", "Dispatch after restoration resumes within two poll intervals", (r) =>
    number(r.dispatchGapMs) <= 2 * number(r.pollIntervalMs) && number(r.pollIntervalMs) > 0),
  check("R3", "Online gateway skips offline-owned probes while processing unowned work", (r) =>
    number(r.windowMs) >= 15 * 60_000 && allZero(r, "offlineOwnedRuns", "changedRefs") &&
    number(r.unownedRuns) >= 1 && same(r.ownerGateway, r.offlineGateway)),
  check("R3b", "Explicit transfer advances the epoch and the new owner dispatches", (r) =>
    transfer(r) && record(r.after).reason === "transfer" && (r.oldPrAutoMerge === false || r.oldPrAutoMerge === null)),
  check("R4", "Overlapping rows are detected by the same counter used for the soak", (r) => {
    const log = runs(r.runs);
    if (overlaps(log)) return false;
    return log.some((first) => log.some((second) => first.gateway !== second.gateway &&
      first.start < second.end && second.start < first.end &&
      overlaps([first, { ...second, ticket: first.ticket }])));
  }),
];
