type Row = Record<string, unknown>;
export type Check = { id: string; detail: string; test: (input: Row) => boolean };
type Verdict = Omit<Check, "test"> & { pass: boolean };

export function record(value: unknown): Row {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("expected an object");
  }
  return value as Row;
}

export function rows(value: unknown): Row[] {
  if (!Array.isArray(value)) throw new Error("expected an array");
  return value.map(record);
}

export function number(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error("expected a nonnegative number");
  }
  return value;
}

export function timestamp(value: unknown): number {
  const time = typeof value === "string" ? Date.parse(value) : NaN;
  if (!Number.isFinite(time)) throw new Error("expected a timestamp");
  return time;
}

export function text(value: unknown): string {
  if (typeof value !== "string" || value.trim() === "") throw new Error("expected text");
  return value;
}

export function same(a: unknown, b: unknown): boolean {
  return text(a) === text(b);
}

export function allZero(input: Row, ...keys: string[]): boolean {
  return keys.every((key) => input[key] === 0);
}

export function command(value: unknown, status: number, diagnostic?: string): boolean {
  const run = record(value);
  return run.exit === status && (!diagnostic || text(run.stderr).includes(diagnostic));
}

export function check(id: string, detail: string, test: Check["test"]): Check {
  return { id, detail, test };
}

type Run = { ticket: string; gateway: string; start: number; end: number };
export function ticketId(value: unknown): string {
  const id = typeof value === "number" ? String(value) : text(value);
  if (!/^[1-9][0-9]{0,9}$/.test(id)) throw new Error("invalid ticket id");
  return id;
}

export function runs(value: unknown): Run[] {
  return rows(value).map((row) => {
    const ticket = ticketId(row.ticket);
    const gateway = text(row.gateway);
    const start = timestamp(row.start);
    const end = timestamp(row.end);
    if (end < start) throw new Error("invalid run");
    return { ticket, gateway, start, end };
  });
}

export function overlaps(log: Run[]): boolean {
  const endByTicket = new Map<string, number>();
  for (const run of [...log].sort((a, b) => a.start - b.start)) {
    if (run.start < (endByTicket.get(run.ticket) ?? -Infinity)) return true;
    endByTicket.set(run.ticket, run.end);
  }
  return false;
}

export function ownerHistory(value: unknown): Row[] {
  const owners = rows(value);
  const keys = new Set<string>();
  for (const row of owners) {
    const epoch = number(row.epoch);
    const ticket = ticketId(row.ticket);
    text(row.gateway_id);
    const key = `${ticket}:${epoch}`;
    if (!Number.isSafeInteger(epoch) || epoch < 1 ||
        (row.previous_epoch ?? 0) !== epoch - 1 || keys.has(key)) throw new Error("invalid ownership history");
    keys.add(key);
  }
  if (owners.some((row) => Number(row.epoch) > 1 && !keys.has(`${row.ticket}:${row.previous_epoch}`))) {
    throw new Error("missing previous epoch");
  }
  return owners;
}

export function uniqueClaims(owners: Row[], tickets: string[]): boolean {
  return tickets.every((ticket) => owners.some((row) => ticketId(row.ticket) === ticket && row.epoch === 1));
}

export function duplicateFree(input: Row): boolean {
  const log = runs(input.runs);
  if (log.length === 0 || overlaps(log)) return false;
  if (!uniqueClaims(ownerHistory(input.owners), log.map((run) => run.ticket))) return false;
  const seen = new Map<string, string>();
  for (const pr of rows(input.prs)) {
    const ticket = ticketId(pr.ticket);
    const gateway = text(pr.gateway);
    if (seen.has(ticket) && seen.get(ticket) !== gateway) return false;
    seen.set(ticket, gateway);
  }
  return allZero(input, "duplicateGatewayLabels");
}

export function ownershipSoak(input: Row, perGateway: number): boolean {
  const log = runs(input.runs);
  const gateways = [...new Set(log.map((run) => run.gateway))];
  const start = timestamp(input.start);
  const end = timestamp(input.end);
  return end - start >= 30 * 60_000 && log.every((run) => run.start >= start && run.start <= end) &&
    gateways.length === 2 && new Set(log.map((run) => run.ticket)).size >= 6 &&
    gateways.every((gateway) => new Set(log.filter((run) => run.gateway === gateway).map((run) => run.ticket)).size >= perGateway) &&
    duplicateFree(input);
}

export function dispatchedAfter(input: Row): boolean {
  const stop = timestamp(input.stoppedAt);
  const restore = timestamp(input.restoredAt);
  return new Set(runs(input.runs).filter((run) => run.start > stop && run.start < restore).map((run) => run.gateway)).size === 2;
}

export function transfer(input: Row): boolean {
  const before = record(input.before);
  const after = record(input.after);
  return ticketId(before.ticket) === ticketId(after.ticket) && number(after.epoch) === number(before.epoch) + 1 &&
    after.previous_epoch === before.epoch && text(after.gateway_id) !== text(before.gateway_id) &&
    runs(input.runs).some((run) => run.ticket === ticketId(after.ticket) && run.gateway === after.gateway_id &&
      run.start >= timestamp(after.at));
}

export function evaluate(checks: Check[], captures: Row): Verdict[] {
  return checks.map(({ id, detail, test }) => {
    if (captures[id] === undefined) return { id, detail: `${detail}. Capture missing.`, pass: false };
    try {
      return { id, detail, pass: test(record(captures[id])) };
    } catch {
      return { id, detail: `${detail}. Capture incomplete or invalid.`, pass: false };
    }
  });
}
