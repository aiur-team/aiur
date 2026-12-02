const pc = "pc";
const peer = "nook";
const at = (minute) => new Date(Date.UTC(2020, 0, 1, 0, minute)).toISOString();
const owners = [1, 2, 3, 4, 5, 6].map((ticket) => ({
  ticket: String(ticket), epoch: 1, previous_epoch: 0, gateway_id: ticket <= 3 ? pc : peer,
}));
const runs = owners.map(({ ticket, gateway_id }) => ({
  ticket, gateway: gateway_id, start: at(ticket % 3 * 5), end: at(ticket % 3 * 5 + 3),
}));
const soak = { runs, owners, prs: [], duplicateGatewayLabels: 0, start: at(0), end: at(30) };
const transfer = {
  before: owners[3], after: { ticket: 4, epoch: 2, previous_epoch: 1, gateway_id: pc, at: at(20), reason: "transfer" },
  runs: [{ ticket: 4, gateway: pc, start: at(21), end: at(22) }],
};
const exit = (code = 0, stderr = "") => ({ exit: code, stderr, stdout: "" });
const audit = (outcome, category, extra = {}) => ({
  outcome, category, actor: "private-token-name", request_id: "private-request-id", peer: pc, origin_gateway: pc, ...extra,
});
const grantRefusal = (expression_sha256) =>
  audit("refused", null, { event: "grants_are_local_refused", expression_sha256 });
const status = (connectivity, age_ms, data = {}) => ({
  gateways: [{ gateway: peer, gateway_id: "PRIVATE_GATEWAY_ID", registered: true, connectivity, age_ms, ...data }],
});

export const ownership = {
  R0: { localBuild: "build", peerBuild: "build", localGateway: pc, peerGateway: peer,
    localOwnership: "github", peerOwnership: "github", clockSkewMs: 100, store: "shared" },
  R1: soak,
  R1b: { owners, contestedTickets: [1, 4] },
  R2: { ...soak, stoppedAt: at(0), restoredAt: at(30), ownershipUnknown: 0, foreignRuns: 0 },
  R2b: { dispatchGapMs: 800, pollIntervalMs: 500 },
  R3: { windowMs: 900_000, offlineOwnedRuns: 0, changedRefs: 0, unownedRuns: 1, ownerGateway: peer, offlineGateway: peer },
  R3b: { ...transfer, oldPrAutoMerge: false },
  R4: { runs },
};

export const gateways = {
  G1: { online: status("online", 100), offline: status("offline", 61_000), peerIdentity: "PRIVATE_GATEWAY_ID", sinceCutMs: 60_000 },
  G2: { before: [{ status: "discovered (not enrolled)", gateway_id: peer, url: "https://secret.example/PRIVATE_TOKEN" }],
    after: [{ status: "enrolled", gateway_id: peer }], peerIdentity: peer, tailscaleAvailable: false,
    manualRegister: exit(), manualStatus: exit(), registryBefore: "digest", registryAfter: "digest" },
  G3: { selectedIdentity: peer, labelIdentity: peer, peerIdentity: peer, localIdentity: pc,
    wrongPin: exit(77, "gateway identity mismatch") },
  G4: { pause: exit(), resume: exit(), callerIdentity: pc, audit: [audit("ok", "agents"), audit("ok", "agents", { request_id: "second" })] },
  G5: { pause: exit(77, "category_not_granted"), grant: exit(64, "grant changes are local"),
    audit: [audit("refused", "agents")], registryBefore: "digest", registryAfter: "digest" },
  "G5-bypass": { httpStatus: 403, error: "grants_are_local", audit: [grantRefusal("digest-a")], registryBefore: "digest", registryAfter: "digest" },
  G6: { online: status("online", 0, { agents: 2, owned_tickets: 3 }),
    offline: status("offline", 30_000, { agents: 2, workload: "unknown", freshness: "stale" }), localAgents: 2, ownedTickets: 3 },
  G7: { pause: exit(69, "could not reach remote instance"), durationMs: 500, pausedAfterRecovery: false, replayedAuditEntries: 0 },
  G8: { ownerBefore: peer, ownerAfter: peer, peerIdentity: peer, foreignRuns: 0, message: exit(69) },
  G9: { instanceIdentity: peer, gatewayIdentity: peer, legacyRegistryIdentity: peer,
    mixedSelectors: exit(64, "use one of --gateway or --instance"), localBefore: ["stable"], localAfter: ["stable"] },
  G10: { selfStatus: 403, thirdStatus: 403, selfError: "grants_are_local", thirdError: "grants_are_local",
    audit: [grantRefusal("digest-a"), grantRefusal("digest-b")], registryBefore: "digest", registryAfter: "digest" },
};

const outage = { ...soak, foreignRuns: 0, firstDispatchMs: 1000, stoppedAt: at(0), restoredAt: at(30) };
export const mvp = {
  ...gateways,
  runId: "fixture",
  A1: { ...soak, ownershipUnknown: 0 },
  A2: { status: { projects: [{ state: "running" }, { state: "running" }] }, probeDaemon: pc, mainDaemon: pc, sandboxStateIsolated: true },
  A3: { samples: Array.from({ length: 21 }, (_, i) => ({
    at: new Date(Date.UTC(2020, 0, 1, 0, 0, 30 * i)).toISOString(), a: 4, b: 2,
  })) },
  A4: { highReadyBefore: 0, lowRunning: 2, lowAvailableSlots: 2, nextDispatch: "high", stoppedAgents: 0 },
  A5: { localDown: { ...outage, runs: runs.slice(3) }, peerDown: { ...outage, runs: runs.slice(0, 3) }, storeDown: outage },
  A6: { ...ownership.R3, ...transfer, earlyTransfer: exit(64, "owner is online"), unknownTransfer: exit(64, "liveness unknown") },
  A7: { localQueue: ["probe"], peerQueue: ["probe"], humanMoved: "probe", convergenceMs: 500, maxOrderFlips: 1, newOutboxRows: 0 },
  A8: { runningBefore: 1, handoff: { adopted: [{
    provider_pid_before: 12, provider_pid_after: 12, session_id_before: "session", session_id_after: "session",
  }], fallback: [] } },
  A9: { ...transfer, ownerLabel: pc, expectedOwnerLabel: pc, oldOwnerRuns: 0, oldOwnerReviewWakes: 0,
    newOwnerReviewWakes: 1, newOwnerClaim: exit(), oldOwnerClaim: exit(1, "Command is claimed by executor-pc until"), newOwnerExecutor: "executor-pc", unsupportedRepo: exit(64, "does not run") },
  A10: { homeLoadsMs: [10, 25, 17], gatewayLoadsMs: [100, 250, 170], screenshotShowsUnreachable: true, peerAgeMs: 500 },
  A11: { windowMs: 300_000, localPausedRuns: 0, fleetPausedRuns: 0, pausedProjectRuns: 0,
    peerRunsDuringLocalPause: 1, otherProjectRuns: 1, localFleetOutcome: "paused now", peerFleetOutcome: "paused now" },
  A12: { offlineOutcome: "will pause on reconnect", reconnectedPause: "fleet", windowMs: 300_000, runsBeforeResume: 0, resume: exit() },
  A13: { ...soak, boot: exit(), adoptionsDuringOutage: 0, runsDuringOutage: 0, foreignRuns: 0,
    firstDispatchMs: 200, ownershipUnknown: 1, resolved: 1 },
  A14: { ...soak, pidsBefore: ["1", "2"], pidsAfter: ["1", "2"], duplicateLeases: 0, orphanLeases: 0,
    ownershipUnknownLocal: 1, ownershipUnknownPeer: 1, resolvedLocal: 1, resolvedPeer: 1, firstDispatchMs: 200 },
};
