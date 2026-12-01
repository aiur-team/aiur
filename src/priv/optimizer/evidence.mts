import { basename } from "node:path";
import { createReadStream, readFileSync, statSync } from "node:fs";
import { createInterface } from "node:readline";
import { createGunzip } from "node:zlib";

export type Row = Record<string, any>;
export type Window = { from: number; to: number };
export type Metric = { value: number; sample: number; affected?: number; units: string; evidence: string };
const hour = 3_600_000;
export const periods = { hourly: hour, daily: 24 * hour, weekly: 7 * 24 * hour };
export const iso = (time: number) => new Date(time).toISOString();
export const round = (number: number) => Math.round(number * 10) / 10;
export const time = (value: unknown) => typeof value === "number" ? value : typeof value === "string" ? Date.parse(value) : NaN;
const date = (row: Row) => time(row.timestamp ?? row.ts ?? row.last_seen_at);
const inside = (date: number, { from, to }: Window) => date >= from && date < to;

export async function load(paths: string[] = [], window: Window): Promise<{ rows: Row[]; available: boolean; partial: boolean }> {
  const result = { rows: [] as Row[], available: false, partial: false };
  for (const path of paths) {
    try {
      const details = statSync(path);
      if (!details.isFile() || details.mtimeMs < window.from) continue;
      const file = createReadStream(path);
      const input = path.endsWith(".gz") ? file.pipe(createGunzip()) : file;
      if (input !== file) file.on("error", (error) => input.destroy(error));

      try {
        for await (const line of createInterface({ input, crlfDelay: Infinity })) {
          if (!line) continue;
          try {
            const row = JSON.parse(line);
            if (row && inside(date(row), window)) result.rows.push(row);
          } catch {
            result.partial = true;
          }
          if (result.rows.length >= 100_000) {
            result.partial = true;
            return result;
          }
        }
        result.available = true;
      } finally {
        input.destroy();
        file.destroy();
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") result.partial = true;
    }
  }
  return result;
}

export function flakes(paths: string[] = [], window: Window): Metric | undefined {
  try {
    const journal = JSON.parse(readFileSync(paths[0], "utf8"));
    const count = Object.values(journal.flakes ?? {}).filter((at) => inside(time(at), window)).length;
    return {
      value: round(count * periods.weekly / (window.to - window.from)),
      units: "claims per week", sample: count,
      evidence: `${count} retained flaky-test claims during this window in landing-watch.json.`
    };
  } catch {
    return undefined;
  }
}

function metric(values: number[], units: string, evidence: string): Metric | undefined {
  if (!values.length) return;
  const ordered = values.toSorted((left, right) => left - right);
  const midpoint = Math.floor(values.length / 2);
  const median = values.length % 2 === 0 ? (ordered[midpoint - 1] + ordered[midpoint]) / 2 : ordered[midpoint];
  return { value: round(median), sample: values.length, units, evidence };
}

function ratio(affected: number, sample: number, evidence: string): Metric | undefined {
  if (!sample) return;
  return { value: round(100 * affected / sample), units: "%", sample, affected, evidence: `${affected}/${sample} ${evidence}` };
}

function deduplicate(rows: Row[], identity: (row: Row) => string | undefined): Row[] {
  const seen = new Set();
  return rows.filter((row) => {
    const key = identity(row);
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function metrics(rows: Row[], alerts: Awaited<ReturnType<typeof load>>, pressureWindow: Window, flakeRate?: Metric) {
  const lifecycle = deduplicate(rows.filter((row) => row.kind === "lifecycle"), (row) => row.attributes?.event_key);
  const events = lifecycle.filter((row) => row.attributes);
  const dispatches = events.filter((row) => row.attributes.event === "dispatch");
  const stalled = new Set(alerts.rows
    .map((row) => /^ticket\.([^.]+)\.agent\.stalled$/.exec(row.topic ?? "")?.[1])
    .filter(Boolean));
  const dispatchedTickets = new Set(dispatches.map((row) => row.attributes.ticket).filter(Boolean));
  const stalledDispatched = [...dispatchedTickets].filter((ticket) => stalled.has(ticket));
  const commands = events.filter(({ attributes: a }) =>
    a.event === "build_test" && a.boundary === "end" && a.command_class && ["success", "failed"].includes(a.outcome));
  const failed = commands.filter(({ attributes: a }) => a.outcome === "failed");
  const failureClasses = Map.groupBy(failed, (row) => row.attributes.command_class);
  const recurringFailures = [...failureClasses].toSorted((left, right) => right[1].length - left[1].length)[0];
  const prs = new Map(events.filter(({ attributes: a }) => a.event === "pr_facts" && a.pr_number).map(({ attributes: a }) => [a.pr_number, a]));
  const measureReview = [...prs.values()].flatMap((row) => {
    const minutes = (time(row.first_review_at) - time(row.pr_ready_at)) / 60_000;
    return Number.isFinite(minutes) && minutes >= 0 ? [minutes] : [];
  });
  const firstDispatch = new Map();
  const retries = Map.groupBy(dispatches, (row) => row.attributes.ticket);
  for (const [ticket, records] of retries) firstDispatch.set(ticket, records.reduce((first, row) => Math.min(first, date(row)), Infinity));

  const merged = events.flatMap((row) => {
    const elapsed = (date(row) - firstDispatch.get(row.attributes.ticket)) / 60_000;
    return row.attributes.event === "pr_merged" && elapsed >= 0 ? [elapsed] : [];
  });
  const resources = rows.filter((row) => row.kind === "resource" && row.attributes?.actor_type === "daemon");
  const pressure = deduplicate(resources, (row) => row.attributes.build_gate_observed_at_ms)
    .filter(({ attributes: a }) => a.build_gate_status === "measured" && inside(time(a.build_gate_observed_at_ms), pressureWindow));

  return {
    failures: ratio(failed.length, commands.length, "build/test commands with a known outcome failed in telemetry.ndjson."),
    stalls: alerts.available && !alerts.partial ? ratio(stalledDispatched.length, dispatchedTickets.size, "tickets dispatched in this window had a stalled alert.") : undefined,
    review: metric(measureReview, "minutes", "Median ready-to-first-review time from PR facts in telemetry.ndjson."),
    lead: metric(merged, "minutes", "Median dispatch-to-merge time for tickets with both events in the window."),
    pressure: ratio(pressure.filter(({ attributes: a }) => a.build_queue_oldest_wait_seconds >= 60).length,
      pressure.length, "measured build-gate samples had a job waiting at least 60 seconds."),
    cpu: metric(resources.map((row) => row.attributes.cpu_percent).filter(Number.isFinite), "% CPU", "Median measured daemon CPU."),
    flakes: flakeRate,
    repeated: [...retries.values()].filter((matches) => new Set(matches.map((row) => row.attributes.attempt_id).filter(Boolean)).size > 1).length,
    mostFailed: recurringFailures ? ` The most frequent class was ${recurringFailures[0]} (${recurringFailures[1].length} failures).` : "",
    mostFailedCount: recurringFailures?.[1].length ?? 0,
    stalledTickets: stalled.size
  };
}

export function metaNotes(paths: string[] = [], window: Window) {
  return paths.filter((path) => {
    const day = path.split("/").at(-2);
    const stem = basename(path, ".md");
    const parsed = Date.parse(`${day}T${stem.slice(0, 2)}:${stem.slice(2)}:00`);
    return inside(parsed, window);
  }).length;
}
