import {createInterface} from "node:readline";

type Repo = {nameWithOwner?: string};
type Pull = {number?: number; repository?: Repo; createdAt?: string; mergedAt?: string};
type Event = {
  __typename: string; createdAt: string; label?: {name: string}; closer?: Pull; source?: Pull; subject?: Pull;
};
type Issue = {
  number: number; createdAt: string; closedAt?: string; history_partial?: boolean; labels?: Connection<{name: string}>;
  timelineItems: {nodes: Event[]; pageInfo: {hasNextPage: boolean}};
};
type Connection<T> = {nodes?: T[]; pageInfo?: {hasNextPage: boolean}};
type Merge = Pull & {closingIssuesReferences?: Connection<{number: number; repository?: Repo}>};
type Request = {
  issues: Issue[]; pulls: Merge[]; repo: string; prefixes: string[]; activity: Record<string, number[]>;
  start: number; end: number; thresholdHours: number; stateSuffixes: string[]; reasonSuffixes: string[];
};
type Row = {
  unit_id: string; value: number; at: number; finished_at: number | null;
  censored: boolean; attrs: Record<string, number | string>;
};

const hour = 3_600_000;
const holds = new Set(["paused", "paused-agent", "paused-decision", "paused-usage-limit", "executor", "conversation"]);
const terminal = new Set(["done", "cancelled", "canceled", "budget-exhausted"]);

function labelType(name: string, {prefixes, stateSuffixes, reasonSuffixes}: Request): string | undefined {
  if (name === "needs-triage") return "backlog";
  const [prefix, kind] = name.split(":", 2);
  if (!prefixes.includes(prefix)) return undefined;
  if (terminal.has(kind)) return "terminal";
  if (kind === "queued" || stateSuffixes.includes(kind)) return "active";
  if (kind === "parked" || kind === "needs-triage") return "backlog";
  if (holds.has(kind)) return "hold";
  if (reasonSuffixes.includes(kind)) return "residue";
  return undefined;
}

function activity(labels: Set<string>, closed: boolean): "inactive" | "deliberate_wait" | null {
  if (closed || labels.has("terminal")) return null;
  return labels.has("active") && !labels.has("backlog") && !labels.has("hold")
    ? "inactive" : "deliberate_wait";
}

function time(value?: string): number {
  return value ? Date.parse(value) : NaN;
}

function sameRepo(repo: Repo | undefined, requested: string): boolean {
  return repo?.nameWithOwner?.toLowerCase() === requested.toLowerCase();
}

function row(unit_id: string, value: number, at: number, finished_at: number | null, attrs = {}): Row {
  return {unit_id, value, at, finished_at, censored: finished_at === null, attrs};
}

function closingLinks(pulls: Merge[], repo: string): Map<number, number[]> {
  const byIssue = new Map<number, number[]>();
  for (const pull of pulls) {
    const at = time(pull.mergedAt);
    if (!Number.isFinite(at)) continue;
    for (const issue of pull.closingIssuesReferences?.nodes ?? []) {
      if (!sameRepo(issue.repository, repo)) continue;
      const dates = byIssue.get(issue.number) ?? [];
      dates.push(at);
      byIssue.set(issue.number, dates);
    }
  }
  return byIssue;
}

function history(issue: Issue, merged: number[], request: Request) {
  const events = new Map<number, Event[]>();
  const closing = new Set(merged);
  const created = time(issue.createdAt);
  const add = (at: number, event?: Event) => {
    if (!(at >= created && at < request.end)) return;
    const group = events.get(at) ?? [];
    if (event) group.push(event);
    events.set(at, group);
  };
  for (const event of issue.timelineItems.nodes) {
    const at = time(event.createdAt);
    if (event.label && labelType(event.label.name, request)) add(at, event);
    if (event.__typename === "ReopenedEvent") add(at, event);
    if (event.__typename === "ClosedEvent") {
      add(at, event);
      const final = time(event.closer?.mergedAt);
      if (sameRepo(event.closer?.repository, request.repo) && final >= created && final <= at && at < request.end) closing.add(final);
    }
    const pull = event.source ?? event.subject;
    if (sameRepo(pull?.repository, request.repo) && at < request.end) {
      add(at);
      add(time(pull?.createdAt));
      add(time(pull?.mergedAt));
    }
  }
  // The issue's authoritative close timestamp is also available when GitHub omits the close event.
  const closedAt = time(issue.closedAt);
  if (!events.get(closedAt)?.some(event => event.__typename === "ClosedEvent")) {
    add(closedAt, {__typename: "ClosedEvent", createdAt: issue.closedAt!});
  }
  for (const at of closing) add(at);
  for (const at of request.activity?.[issue.number] ?? []) add(at);
  return {events: [...events.entries()].sort(([a], [b]) => a - b), closing};
}

function initialLabels(issue: Issue, request: Request): Map<string, string> {
  const labels = new Map<string, string>();
  if (!issue.labels) return labels;
  for (const {name} of issue.labels.nodes ?? []) {
    const type = labelType(name, request);
    if (type) labels.set(name, type);
  }
  // Rewind from the current labels to recover the state at creation. Replaying
  // forward then makes the result independent of changes after the cutoff.
  for (const event of [...issue.timelineItems.nodes].reverse()) {
    if (!event.label) continue;
    const name = event.label.name;
    const type = labelType(name, request);
    if (!type) continue;
    if (event.__typename === "LabeledEvent") labels.delete(name);
    if (event.__typename === "UnlabeledEvent") labels.set(name, type);
  }
  return labels;
}

function observe(issue: Issue, linked: number[], request: Request, metrics: Record<string, Row[]>) {
  const {start, end, thresholdHours} = request;
  const created = time(issue.createdAt);
  const unit = `ticket:${issue.number}`;
  const {events, closing} = history(issue, linked, request);
  const labels = initialLabels(issue, request);
  const duration = {inactive: 0, deliberate_wait: 0};
  let last = created;
  let closed = false;
  let closeAt = -Infinity;
  let reopenedAt = -Infinity;
  let final = -Infinity;
  let cleaned: number | null = null;
  const classes = () => new Set(labels.values());

  const accrue = (until: number) => {
    const kind = activity(classes(), closed);
    if (!kind) return;
    const after = kind === "inactive" ? last + thresholdHours * hour : last;
    duration[kind] += Math.max(0, until - Math.max(start, after)) / hour;
  };

  for (const [at, group] of events) {
    accrue(at);
    if (closing.has(at) && !closed) { final = at; cleaned = null; }
    for (const event of group) {
      if (event.__typename === "ClosedEvent") {
        closed = true;
        closeAt = at;
        const confirmed = time(event.closer?.mergedAt);
        if (sameRepo(event.closer?.repository, request.repo) && confirmed >= created && confirmed > reopenedAt && confirmed <= at) final = confirmed;
      }
      if (event.__typename === "ReopenedEvent") { closed = false; reopenedAt = at; }
      if (event.__typename === "LabeledEvent" && event.label) {
        const type = labelType(event.label.name, request);
        if (type) labels.set(event.label.name, type);
      }
      if (event.__typename === "UnlabeledEvent" && event.label) labels.delete(event.label.name);
    }
    if (cleaned === null && closed && final > reopenedAt && closeAt >= final &&
        ![...labels].some(([name, type]) => name !== "needs-triage" && type !== "terminal")) cleaned = at;
    last = at;
  }
  accrue(end);
  const attrs = {"ticket": issue.number};
  if (created >= start && (!closed || (final > reopenedAt && final <= closeAt))) {
    metrics.creation_to_final_merge.push(row(unit, (closed ? final : end) - created, created, closed ? final : null, attrs));
  }
  const labelClasses = classes();
  // Owned holds still count in this population if the ticket has an active state.
  if (!closed && labelClasses.has("active") && !labelClasses.has("terminal") && !labelClasses.has("backlog")) {
    const age = (end - last) / hour;
    metrics.hung_tickets.push(row(`${unit}:${start}`, Number(age >= thresholdHours), start, end - 1, {...attrs, "quiet_hours": age}));
  }
  for (const kind of ["inactive", "deliberate_wait"] as const) {
    if (duration[kind] > 0) metrics.no_progress_hours.push(row(`${unit}:${start}:${kind}`, duration[kind], start, end - 1, {...attrs, "progress_class": kind}));
  }
  if (final >= start && final > reopenedAt) {
    metrics.post_merge_open_hours.push(row(`${unit}:${final}`, ((cleaned ?? end) - final) / hour, final, cleaned, attrs));
  }
}

function ticketFlow(request: Request) {
  const metrics: Record<string, Row[]> = {creation_to_final_merge: [], hung_tickets: [], no_progress_hours: [], post_merge_open_hours: []};
  const linked = closingLinks(request.pulls, request.repo);
  let skipped = 0;
  for (const issue of request.issues) {
    const created = time(issue.createdAt);
    if (issue.history_partial || !Number.isFinite(created) || issue.labels?.pageInfo?.hasNextPage === true || issue.timelineItems?.pageInfo?.hasNextPage !== false ||
        !Array.isArray(issue.timelineItems.nodes) || issue.timelineItems.nodes.some(event => !Number.isFinite(time(event?.createdAt)))) {
      skipped++;
      continue;
    }
    if (created < request.end) observe(issue, linked.get(issue.number) ?? [], request, metrics);
  }
  return {metrics, skipped};
}

// The daemon can send one line but cannot half-close the port input.
const lines = createInterface({input: process.stdin});
lines.once("line", line => {
  const result = ticketFlow(JSON.parse(line));
  process.stdout.write(JSON.stringify(result), () => process.exit(0));
});
