import { allZero, check, command, number, record, rows, same, text } from "./checks.ts";

function audit(value: unknown, outcome: string, category: string | null, count: number): boolean {
  const entries = rows(value);
  return entries.length === count && entries.every((row) =>
    row.outcome === outcome && row.category === category && text(row.request_id) && row.actor != null);
}

function registration(value: unknown, connectivity: string): Row {
  return rows(record(value).gateways).find((row) => row.connectivity === connectivity && row.registered === true)
    ?? {};
}

export function sameContent(a: unknown, b: unknown): boolean {
  return Array.isArray(a) && Array.isArray(b) && a.length > 0 &&
    a.every((value, index) => typeof value === "string" && value === b[index]) && a.length === b.length;
}

export const gateways = [
  check("G1", "Registration survives loss of connectivity and the last-seen age grows", (r) => {
    const online = registration(r.online, "online");
    const offline = registration(r.offline, "offline");
    return same(online.gateway_id, offline.gateway_id) && same(online.gateway_id, r.peerIdentity) &&
      number(online.age_ms) < 60_000 && number(offline.age_ms) > number(online.age_ms) &&
      Math.abs(number(offline.age_ms) - number(r.sinceCutMs)) <= 30_000;
  }),
  check("G2", "Discovery grants nothing and manual registration works without Tailscale", (r) =>
    rows(r.before).some((row) => row.status === "discovered (not enrolled)" && same(row.gateway_id, r.peerIdentity)) &&
    rows(r.after).some((row) => row.status === "enrolled" && same(row.gateway_id, r.peerIdentity)) &&
    r.tailscaleAvailable === false && command(r.manualRegister, 0) && command(r.manualStatus, 0) &&
    same(r.registryBefore, r.registryAfter)),
  check("G3", "Name and label resolve to the peer, and a wrong identity pin is refused", (r) =>
    same(r.selectedIdentity, r.peerIdentity) && same(r.labelIdentity, r.peerIdentity) &&
    text(r.localIdentity) !== r.peerIdentity && command(r.wrongPin, 77, "gateway identity mismatch") &&
    record(r.wrongPin).stdout === ""),
  check("G4", "Approved agents grant permits pause and resume and records both executions", (r) =>
    command(r.pause, 0) && command(r.resume, 0) && audit(r.audit, "ok", "agents", 2) &&
    rows(r.audit).every((row) => same(row.peer, r.callerIdentity) && same(row.origin_gateway, r.callerIdentity)) &&
    new Set(rows(r.audit).map((row) => row.request_id)).size === 2),
  check("G5", "Unauthorized pause and self-grant are denied with no registry change", (r) =>
    command(r.pause, 77, "category_not_granted") && command(r.grant, 64, "grant changes are local") &&
    audit(r.audit, "refused", "agents", 1) && same(r.registryBefore, r.registryAfter)),
  check("G5-bypass", "The receiver also denies a grant sent directly with a message-only token", (r) =>
    r.httpStatus === 403 && r.error === "grants_are_local" &&
    audit(r.audit, "refused", null, 1) && rows(r.audit)[0].event === "grants_are_local_refused" && same(r.registryBefore, r.registryAfter)),
  check("G6", "Offline agent data has an age and unknown workload; online counts agree", (r) => {
    const online = registration(r.online, "online");
    const offline = registration(r.offline, "offline");
    return same(online.gateway_id, offline.gateway_id) && number(online.agents) > 0 &&
      online.agents === number(r.localAgents) && online.owned_tickets === number(r.ownedTickets) &&
      offline.agents === online.agents && offline.workload === "unknown" && offline.freshness === "stale" &&
      number(offline.age_ms) > 0;
  }),
  check("G7", "Unreachable remote write exits promptly and is never replayed", (r) =>
    command(r.pause, 69, "could not reach remote instance") && number(r.durationMs) < 10_000 &&
    r.pausedAfterRecovery === false && allZero(r, "replayedAuditEntries")),
  check("G8", "Delegated ownership survives an outage and the unreachable write fails", (r) =>
    same(r.ownerBefore, r.ownerAfter) && same(r.ownerAfter, r.peerIdentity) &&
    allZero(r, "foreignRuns") && command(r.message, 69)),
  check("G9", "Legacy instance selection matches gateway selection and mixed selectors fail", (r) =>
    same(r.instanceIdentity, r.gatewayIdentity) && same(r.legacyRegistryIdentity, r.gatewayIdentity) &&
    command(r.mixedSelectors, 64, "use one of --gateway or --instance") && sameContent(r.localBefore, r.localAfter)),
  check("G10", "The fully trusted peer cannot grant to itself or a third peer", (r) =>
    r.selfStatus === 403 && r.thirdStatus === 403 && r.selfError === "grants_are_local" &&
    r.thirdError === "grants_are_local" && audit(r.audit, "refused", null, 2) &&
    rows(r.audit).every((row) => row.event === "grants_are_local_refused") &&
    new Set(rows(r.audit).map((row) => text(row.expression_sha256))).size === 2 &&
    same(r.registryBefore, r.registryAfter)),
];
