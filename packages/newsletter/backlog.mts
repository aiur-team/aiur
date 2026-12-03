import { readFileSync } from "node:fs";

type Issue = {
  number: number;
  title: string;
  url: string;
  body: string;
  createdAt: string;
  author: { login: string } | null;
  labels: { nodes: Array<{ name: string }>; pageInfo: { hasNextPage: boolean } };
};

const lifecycle = new Set([
  "todo", "in-progress", "ci-wait", "human-review", "rework", "merging", "done",
  "error", "cancelled", "canceled", "budget-exhausted", "queued", "paused", "parked",
]);
const origin = /^\[Originating ticket\]\((https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/[1-9]\d*)\)\r?\n\r?\n## Creation review$/m;

export function backlogToAccept(issues: Issue[], capturedAt: string) {
  if (issues.some((issue) => issue.labels.pageInfo.hasNextPage)) {
    throw new Error("open issue labels truncated");
  }

  const now = Date.parse(capturedAt);
  const tickets = issues.flatMap((issue) => {
    const labels = issue.labels.nodes.map(({ name }) => name.toLowerCase());
    const suffixes = labels.map((name) => name.split(":").at(-1)!);
    const unlabelled = !suffixes.some((suffix) => lifecycle.has(suffix));
    const parked = suffixes.includes("parked") || labels.includes("needs-triage");
    if (!unlabelled && !parked) return [];

    return [{
      number: issue.number,
      title: issue.title,
      url: issue.url,
      filer: issue.author?.login ?? null,
      originating_ticket: issue.body.match(origin)?.[1] ?? null,
      created_at: issue.createdAt,
      age_hours: Math.floor(Math.max(0, now - Date.parse(issue.createdAt)) / 3_600_000),
      labels: issue.labels.nodes.map(({ name }) => name),
      unlabelled,
    }];
  });

  tickets.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.number - b.number);
  return { unlabelled_count: tickets.filter((ticket) => ticket.unlabelled).length, tickets };
}

if (import.meta.main) {
  const { issues, capturedAt } = JSON.parse(readFileSync(0, "utf8"));
  process.stdout.write(JSON.stringify(backlogToAccept(issues, capturedAt)));
}
