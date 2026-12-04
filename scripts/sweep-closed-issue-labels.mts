#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { setTimeout } from "node:timers/promises";

type Issue = {
  number: number;
  state: "open" | "closed";
  labels: { name: string }[];
  pull_request?: object | null;
};

const issueFields = "{number,state,labels:[.labels[]|{name}],pull_request}";
const closedSuffixes = [
  "todo", "in-progress", "ci-wait", "human-review", "rework", "merging", "error",
  "budget-exhausted", "paused", "parked", "queued", "rate-limit-fallback", "body-fix",
  "merge-queued", "ci-red", "paused-usage-limit", "paused-decision", "paused-agent",
  "retrying", "blocked", "handed-off",
];

function github(args: string[]): string {
  const result = spawnSync("gh-access", ["api", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    env: { ...process.env, AIUR_GITHUB_BUDGET_ENABLED: "1", AIUR_GITHUB_STATE_CACHE_BYPASS: "1" },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    console.error("Sweep stopped after a governed GitHub call failed. Rerun when the failure or hold clears.");
    process.exit(result.status || 1);
  }
  return result.stdout;
}

function* issuesWithLabel(endpoint: string, state: Issue["state"], label: string): Generator<Issue> {
  for (let page = 1; ; page++) {
    const query = new URLSearchParams({
      state, labels: label, sort: "created", direction: "asc", per_page: "100", page: String(page),
    });
    const issues: Issue[] = JSON.parse(github([`${endpoint}?${query}`, "--jq", `map(${issueFields})`]));
    yield* issues.filter((issue) => !issue.pull_request && issue.state === state && hasLabel(issue, label));
    if (issues.length < 100) return;
  }
}

function hasLabel(issue: Issue, label: string): boolean {
  return issue.labels.some(({ name }) => name.toLowerCase() === label);
}

async function sweep(endpoint: string, prefix: string, apply: boolean) {
  const retired = `${prefix}:body-fix`;
  const scopes = closedSuffixes.map((suffix) => [`${prefix}:${suffix}`, "closed"] as const);
  const queries = [...scopes, [retired, "open"] as const];
  const plan = queries.flatMap(([label, state]) =>
    [...issuesWithLabel(endpoint, state, label)].map(({ number }) => ({ number, label })),
  );

  let wrote = false;
  for (const { number, label } of plan) {
    if (!apply) {
      console.log(`Would remove ${label} from #${number}`);
      continue;
    }

    if (wrote) await setTimeout(30_000);
    const issue: Issue = JSON.parse(github([`${endpoint}/${number}`, "--jq", issueFields]));
    if (issue.pull_request || (issue.state !== "closed" && label !== retired) || !hasLabel(issue, label)) continue;

    github(["--method", "DELETE", `${endpoint}/${number}/labels/${encodeURIComponent(label)}`]);
    console.log(`Removed ${label} from #${number}`);
    wrote = true;
  }
  console.log(`Planned removals: ${plan.length}`);
}

const [mode, repo, prefix = "agent", ...extra] = process.argv.slice(2);
if (!["--dry-run", "--apply"].includes(mode) || !/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^[a-z0-9_.-]+$/i.test(prefix) || extra.length) {
  console.error("Usage: node scripts/sweep-closed-issue-labels.mts (--dry-run|--apply) OWNER/REPO [LABEL_PREFIX]");
  process.exitCode = 2;
} else {
  await sweep(`repos/${repo}/issues`, prefix.toLowerCase(), mode === "--apply");
}
