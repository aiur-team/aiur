export type Ticket = {
  identifier: string;
  labels?: unknown[];
  updated_at?: string | null;
  created_at?: string | null;
  blocked_by?: unknown[];
  "blockers_known?"?: boolean;
  [key: string]: unknown;
};

export type Row = {
  ticket: Ticket;
  reason: string;
  age_ms: number;
  limit_ms: number;
  state_label: string;
  blockers_known?: boolean;
  orphaned_label?: string;
  suggested_label?: string;
};

export type Request = {
  now_ms: number;
  limits: Record<string, number>;
  owned_prefixes: string[];
  tickets: Ticket[];
};

const states = new Set(["todo", "in-progress", "human-review", "ci-wait", "rework", "error", "merging"]);
const reasons: Record<string, string> = {
  error: "error",
  "human-review": "human_review",
  "ci-wait": "ci_wait",
  rework: "rework",
  todo: "todo_idle",
  "in-progress": "in_progress_idle",
  merging: "merging",
};

export function classify(request: Request): Row[] {
  return request.tickets.flatMap((ticket) => classifyTicket(ticket, request))
    .sort((left, right) => right.age_ms - left.age_ms || left.ticket.identifier.localeCompare(right.ticket.identifier));
}

function classifyTicket(ticket: Ticket, request: Request): Row[] {
  const labels = Array.isArray(ticket.labels) ? ticket.labels : [];
  const candidates = labels.flatMap((label) => {
    if (typeof label !== "string") return [];
    const separator = label.indexOf(":");
    if (separator < 0) return [];
    const prefix = label.slice(0, separator);
    const state = label.slice(separator + 1);
    return states.has(state) ? [{ prefix, state }] : [];
  });
  const selected = candidates.find(({ prefix }) => prefix === request.owned_prefixes[0])
    ?? candidates.find(({ prefix }) => isOwned(prefix, request.owned_prefixes))
    ?? candidates[0];
  if (!selected) return [];

  const observed = ticket.updated_at ?? ticket.created_at;
  const timestamp = typeof observed === "string" ? Date.parse(observed) : Number.NaN;
  if (!Number.isFinite(timestamp)) return [];
  const age = request.now_ms - timestamp;
  const stateLabel = `${selected.prefix}:${selected.state}`;

  if (!isOwned(selected.prefix, request.owned_prefixes)) {
    const replacement = request.owned_prefixes[0];
    if (!replacement) return [];
    return [{
      ticket,
      reason: "orphaned_prefix",
      age_ms: Math.max(age, 0),
      limit_ms: 0,
      state_label: stateLabel,
      orphaned_label: stateLabel,
      suggested_label: `${replacement}:${selected.state}`,
    }];
  }

  const limit = request.limits[stateLabel] ?? request.limits[`agent:${selected.state}`];
  if (!Number.isInteger(limit) || limit <= 0 || age <= limit) return [];
  return [{
    ticket,
    reason: selected.state === "todo" && ticket["blockers_known?"] === true && (ticket.blocked_by?.length ?? 0) > 0 ? "blocker" : reasons[selected.state] ?? "unknown",
    age_ms: age,
    limit_ms: limit,
    state_label: stateLabel,
    blockers_known: selected.state === "todo" ? ticket["blockers_known?"] === true : undefined,
  }];
}

function isOwned(prefix: string, ownedPrefixes: string[]): boolean {
  return ownedPrefixes.includes("*") || ownedPrefixes.includes(prefix);
}
