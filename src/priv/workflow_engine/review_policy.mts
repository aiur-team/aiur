type Setting = {mode: "required" | "off"; basis: string; pull_request?: number};
type Policy = Setting & {tickets?: Record<string, Setting>};
type Reviewer = {id: number; type: string; login: string | null};
type ChangeClass = "docs" | "tests" | "quarantine";
type ChangedFile = {
  filename: string; previous_filename?: string; status: string;
  patch?: string; additions: number; deletions: number;
};
type Review = {user: Reviewer; state: string; commit_id: string; body?: string | null};
type Evidence = {
  mode: Setting["mode"]; head: string; author: number | null; ticket: string | null;
  standing: Review[]; comments: Review[]; humans: string[]; excluded: string[]; worker: string | null;
  handoff: boolean; queuedBranch: boolean; nativeReview: boolean; pending: string[];
};
type Observation = {
  phase: "observe"; open: boolean; sameBase: boolean; draft: boolean; held: boolean;
  ticket: {state: string; paused?: boolean; held?: boolean} | null;
};
type Delivery = {
  phase: "deliver"; refusals: string[]; blockingCommands: string[]; armed: boolean; queued: boolean;
  customChecks: boolean; queuedBranch: boolean;
};

function effective(setting: Setting, source: string) {
  return {mode: setting.mode, basis: setting.basis, source};
}

export function resolvePolicy(policy: Policy, ticket: string | null, linked: string[], number: number) {
  const override = ticket === null ? undefined : policy.tickets?.[ticket];
  const matches = override !== undefined && (override.pull_request === undefined || override.pull_request === number);
  if (matches && override.mode === "required") return effective(override, `ticket #${ticket}`);

  // Editable links may only strengthen a gate. They cannot confer an off override.
  for (const id of linked) {
    const requirement = policy.tickets?.[id];
    if (requirement?.mode === "required") return effective(requirement, `ticket #${id}`);
  }

  return matches ? effective(override, `ticket #${ticket}`) : effective(policy, "repository");
}

function humanApproved({head, author, humans, excluded, standing}: Evidence) {
  return standing.some(({state, commit_id, body, user: {id, login, type}}) => {
    if (state !== "APPROVED" || commit_id !== head || type !== "User" ||
        body?.startsWith("Aiur automatic review:") ||
        !Number.isInteger(author) || !Number.isInteger(id) || id === author || typeof login !== "string") return false;
    const normalized = login.toLowerCase();
    return humans.includes(normalized) && !excluded.includes(normalized);
  });
}

function protectedPath(path: string) {
  return /(^|\/)(AGENTS|CLAUDE)\.md$/i.test(path) ||
    /^(?:\.(?:claude|codex|agents|github)|src\/(?:lib|priv|examples))\//.test(path) ||
    /^website\/docs-app\/(?:\.vitepress|scripts)\//.test(path);
}

function docsPath(path: string) {
  return path === "README.md" || path === "CONTRIBUTING.md" ||
    (path.endsWith(".md") && /^(?:docs|src\/docs|website\/docs-app)\//.test(path));
}

function siteMarkdownSafe(file: ChangedFile) {
  if (!file.filename.startsWith("website/docs-app/") || !file.filename.endsWith(".md")) return true;
  if (typeof file.patch !== "string" || !file.patch.startsWith("@@ ")) return false;

  const lines = file.patch.split("\n");
  const added = lines.filter(line => line.startsWith("+"));
  const deleted = lines.filter(line => line.startsWith("-"));
  return added.length + deleted.length > 0 && added.length === file.additions && deleted.length === file.deletions &&
    !added.some(line => /<\s*(script|style|iframe)\b|@include|^\+\s*head\s*:|\{\{/i.test(line));
}

function testPath(path: string) {
  return path.startsWith("src/test/") || /(^|\/)(test|tests)\/fixtures\//.test(path) ||
    /(^|\/)[^/]+\.test\.[^/]+$/.test(path);
}

const quarantineList = (path: string) => /^src\/(?:test|browser)\/quarantine\.d\/[1-9][0-9]*\.txt$/.test(path);

function quarantineTagChange(file: ChangedFile) {
  if (!/^src\/test\/.*_test\.exs$/.test(file.filename) || file.status !== "modified" || typeof file.patch !== "string") return false;
  const lines = file.patch.split("\n");
  if (!lines[0]?.startsWith("@@ ")) return false;
  const added = lines.filter(line => line.startsWith("+"));
  const deleted = lines.filter(line => line.startsWith("-"));
  return added.length + deleted.length > 0 &&
    added.length === file.additions && deleted.length === file.deletions &&
    [...added, ...deleted].every(line => /^[+-][ \t]*@(?:module)?tag[ \t]+(?::quarantine|quarantine: (?:true|false))[ \t]*$/.test(line));
}

export function classifyChanges(files: ChangedFile[], enabled: ChangeClass[]): ChangeClass | null {
  if (!files.length || files.some(file =>
    !file || typeof file.filename !== "string" || !file.filename ||
    !["added", "removed", "modified", "renamed"].includes(file.status) ||
    (file.status === "renamed" && (typeof file.previous_filename !== "string" || !file.previous_filename))
  )) return null;

  const paths = files.flatMap(file => file.previous_filename ? [file.filename, file.previous_filename] : [file.filename]);
  if (paths.some(path => typeof path !== "string" || !path || protectedPath(path)) ||
      !files.every(siteMarkdownSafe)) return null;
  if (enabled.includes("quarantine") && files.every(file => file.status !== "renamed" &&
    (quarantineList(file.filename) || quarantineTagChange(file)))) return "quarantine";
  if (enabled.includes("docs") && paths.every(docsPath)) return "docs";
  if (enabled.includes("tests") && paths.every(path => !quarantineList(path) && testPath(path))) return "tests";
  return null;
}

function workerAttested({head, author, ticket, worker, comments}: Evidence) {
  const prefix = `Aiur self-review at ${head}: `;
  return comments.some(({commit_id, user, body}) =>
    ticket && worker && Number.isInteger(author) && commit_id === head && user.id === author &&
    user.login?.toLowerCase() === worker &&
    body?.startsWith(prefix) && body.slice(prefix.length).trim() !== ""
  );
}

export function reviewRefusals(input: Evidence): string[] {
  const reasons: string[] = [];
  if (input.mode === "off") {
    if (!workerAttested(input)) reasons.push("worker self-review at current head required");
    if (!input.handoff) reasons.push("worker handoff at current head required");
  } else {
    if (!humanApproved(input)) reasons.push("human approval at current head required");
    if (input.queuedBranch && !input.nativeReview) {
      reasons.push("required review needs a GitHub approval rule with stale-review dismissal on queued branches");
    }
  }
  return reasons.concat(input.pending.map(check => `required check has not passed: ${check}`));
}

export function landingAction(input: Observation | Delivery) {
  if (input.phase === "observe") {
    if (!input.open || !input.sameBase || input.ticket?.state === "foreign") return "leave";
    if (input.draft || input.held) return "withdraw";
    if (input.ticket && (input.ticket.paused || input.ticket.held ||
        !["ci-wait", "human-review", "merging"].includes(input.ticket.state))) return "withdraw";
    return "read";
  }

  // A native auto-merge request could execute against a later head.
  if (input.armed || input.refusals.length || input.blockingCommands.length) return "withdraw";
  // Custom checks can run PR-authored host code. Only the operator path runs them.
  if (input.queued || input.customChecks) return "leave";
  return input.queuedBranch ? "enqueue" : "merge";
}

export type ReviewPolicyRequest =
  | {op: "review_policy.resolve"; policy: Policy; ticket: string | null; linked: string[]; number: number}
  | {op: "review_policy.refusals"; input: Evidence}
  | {op: "review_policy.classify"; files: ChangedFile[]; enabled: ChangeClass[]}
  | {op: "review_policy.landing"; input: Observation | Delivery};

export function evaluateReviewPolicy(request: ReviewPolicyRequest) {
  switch (request.op) {
    case "review_policy.resolve": return resolvePolicy(request.policy, request.ticket, request.linked, request.number);
    case "review_policy.refusals": return reviewRefusals(request.input);
    case "review_policy.classify": return classifyChanges(request.files, request.enabled);
    case "review_policy.landing": return landingAction(request.input);
  }
}
