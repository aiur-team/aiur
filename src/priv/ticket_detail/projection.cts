// @ts-check
"use strict";

// Ticket detail projection. Input is facts Elixir already holds (tracker issue,
// history, merges, Commands, workpad, PR body); output is the public JSON.
// Agent transcripts are never an input, so nothing here can quote them.
const { createHash } = require("node:crypto");
const { gallery } = require("./media.cts");

const STATUS_LABELS = /** @type {[string, string][]} */ ([
  ["agent:blocked", "blocked"], ["agent:paused-blocked", "blocked"], ["agent:rework", "rework"],
  ["agent:human-review", "human_review"], ["agent:ci-wait", "ci_wait"], ["agent:error", "error"], ["agent:todo", "queued"],
]);
const OPEN_COMMAND = new Set(["pending", "escalated"]);

/** @param {any} facts */
function status(facts) {
  if (facts.state === "closed") return "done";
  if ((facts.commands ?? []).some((/** @type {any} */ c) => OPEN_COMMAND.has(c.state))) return "waiting_on_creator";
  const match = STATUS_LABELS.find(([label]) => facts.labels.includes(label));
  return match ? match[1] : "working";
}

/** Plain language only: drop code, tables, checkboxes and markup.
 * @param {unknown} text */
function plain(text) {
  if (typeof text !== "string") return null;
  const cleaned = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .split("\n")
    .filter((line) => !/^\s*(\||\$ |> |<!--)/.test(line) && !/^\s*[-*]?\s*(evidence|screenshot|recording)\b/i.test(line))
    .map((line) => line.replace(/^\s*[-*+]\s+/, ""))
    .join(" ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[[ xX]\]|[*_#>]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned ? cleaned.slice(0, 500) : null;
}

/** Body of the last `## ...` section whose heading matches.
 * @param {string | null} markdown @param {RegExp} heading */
function section(markdown, heading) {
  if (!markdown) return null;
  const parts = markdown.split(/^#{2,4}\s+/m).slice(1);
  const found = parts.filter((part) => heading.test(part.split("\n", 1)[0])).pop();
  return found ? found.slice(found.indexOf("\n") + 1) : null;
}

/** @param {any} facts */
function summary(facts) {
  const workpad = plain(section(facts.workpad, /round|status|summary|current/i));
  const pr = plain(section(facts.pr_body, /^(tl;dr|summary)\b/i));
  const text = [workpad, pr].filter(Boolean).join(" ");
  if (text) return { text: text.slice(0, 800), source: [workpad && "workpad", pr && "pr"].filter(Boolean) };
  const progress = plain(facts.history?.status_label);
  return { text: [facts.title, progress].filter(Boolean).join(". "), source: progress ? ["issue", "progress"] : ["issue"] };
}

/** The latest phase the history names. @param {any} facts */
function phase(facts) {
  const entry = (facts.history?.entries ?? []).filter((/** @type {any} */ e) => e.kind === "phase").at(-1);
  return entry ? entry.detail?.stage ?? String(entry.label).toLowerCase() : null;
}

/** @param {any} facts */
function pr(facts) {
  const ci = facts.ci ?? { state: "unknown", failing: [] };
  const current = facts.current_pr;
  if (current) return { number: current.number, url: current.url, state: current.state, draft: !!current.draft, head_sha: current.head_sha ?? null, merged_at: null, merge_commit_sha: null, ci };
  const merge = (facts.merges ?? []).at(-1);
  if (!merge) return null;
  return { number: merge.number, url: merge.url, state: "merged", draft: false, head_sha: merge.head_sha, merged_at: merge.merged_at, merge_commit_sha: merge.merge_commit_sha, ci };
}

/** @param {any} facts */
function rounds(facts) {
  const merges = facts.merges ?? [];
  const items = merges.map((/** @type {any} */ m, /** @type {number} */ i) => ({ n: i + 1, branch: m.head_ref ?? null, pr_number: m.number, state: "merged", started_at: m.created_at ?? null, ended_at: m.merged_at }));
  const current = facts.current_pr;
  if (current && !merges.some((/** @type {any} */ m) => m.number === current.number)) {
    items.push({ n: items.length + 1, branch: current.head_ref ?? null, pr_number: current.number, state: current.state, started_at: current.created_at ?? null, ended_at: null });
  }
  return items;
}

/** Map a TicketHistoryProvider entry onto the public timeline vocabulary.
 * @param {{at: string | null, kind: string, label: string, detail?: object}} entry */
function historyKind({ kind, label }) {
  const text = String(label).toLowerCase();
  if (kind === "continuous_integration") return "ci";
  if (kind === "pull_request") return /merg/.test(text) ? "pr_merged" : "pr_opened";
  if (kind === "issue") return /clos/.test(text) ? "closed" : null;
  if (kind !== "agent_lifecycle") return null;
  if (/rework/.test(text)) return "rework";
  if (/error|fail/.test(text)) return "error";
  if (/releas/.test(text)) return "claim_released";
  if (/start|claim|dispatch/.test(text)) return "round_started";
  return "handoff";
}

/** @param {any} command */
function verdict(command) {
  const answer = command.answer ?? {};
  if (typeof answer.operator_quote !== "string" || !answer.operator_quote) return null;
  const label = command.state === "rejected" ? "Needs changes" : answer.selected_option_id ? `Creator verdict: ${answer.selected_option_id}` : "Creator verdict";
  return { at: answer.accepted_at ?? null, kind: "creator_verdict", label, detail: { decision_id: command.decision_id, option: answer.selected_option_id ?? null, quote: answer.operator_quote, relayed_by: answer.relayed_by ?? null } };
}

/** @param {any} facts */
function timeline(facts) {
  const merges = facts.merges ?? [];
  const history = (facts.history?.entries ?? []).flatMap((/** @type {any} */ e) => {
    const kind = historyKind(e);
    return kind && kind !== "pr_merged" ? [{ at: e.at, kind, label: e.label, detail: e.detail ?? {} }] : [];
  });
  const merged = merges.map((/** @type {any} */ m, /** @type {number} */ i) => ({ at: m.merged_at, kind: "pr_merged", round: i + 1, label: `PR #${m.number} merged`, detail: { pr_number: m.number, sha: m.merge_commit_sha } }));
  const verdicts = (facts.commands ?? []).map(verdict).filter(Boolean);
  const roundAt = (/** @type {string | null} */ at) =>
    at && merges.length ? Math.min(merges.filter((/** @type {any} */ m) => m.merged_at && m.merged_at < at).length + 1, merges.length) : null;
  return [...history, ...merged, ...verdicts]
    .map((entry) => ({ round: roundAt(entry.at), ...entry }))
    .sort((a, b) => key(a).localeCompare(key(b)));
}

/** @param {any} entry */
const key = (entry) => `${entry.at ?? ""}\u0000${JSON.stringify(entry)}`;

/** @param {any[]} entries @param {number} limit @param {unknown} cursor */
function page(entries, limit, cursor) {
  const before = typeof cursor === "string" ? Buffer.from(cursor, "base64url").toString("utf8") : null;
  const older = before ? entries.filter((entry) => key(entry) < before) : entries;
  const slice = older.slice(-limit);
  const next = older.length > slice.length ? Buffer.from(key(slice[0])).toString("base64url") : null;
  return { entries: slice, next_cursor: next };
}

/** @param {{facts: any, secret: string, now: number, timeline_limit?: number, cursor?: unknown}} input */
function project({ facts, secret, now, timeline_limit = 100, cursor = null }) {
  // Never the clock: a time-based as_of would change the version every second.
  const asOf = facts.history?.observed_at ?? null;
  const limit = Math.min(Math.max(Number(timeline_limit) || 100, 1), 100);
  const { entries, next_cursor } = page(timeline(facts), limit, cursor);
  const live = facts.live?.running
    ? { running: true, backend: facts.live.backend ?? null, last_activity_at: facts.live.last_activity_at ?? null, activity: plain(facts.history?.status_label) }
    : { running: false };
  const body = {
    identifier: facts.identifier, title: facts.title, url: facts.url,
    state: facts.state === "closed" ? "closed" : "open", labels: facts.labels, status: status(facts),
    phase: phase(facts), summary: { ...summary(facts), as_of: asOf },
    pr: pr(facts), rounds: rounds(facts), timeline: entries, live,
    commands: (facts.commands ?? []).map((/** @type {any} */ c) => ({ decision_id: c.decision_id, status: OPEN_COMMAND.has(c.state) ? "open" : c.state, audience: "creator", question: c.question })),
    freshness: { as_of: asOf, stale: facts.history?.stale ? ["history"] : [] },
    next_cursor,
  };
  const media = gallery(facts, secret, now);
  // Signed URLs change on every call, so the version hashes media ids only.
  const version = "sha256:" + createHash("sha256").update(JSON.stringify([body, media.map((m) => m.id)])).digest("hex");
  return { ...body, version, media };
}

module.exports = { project, status, summary, plain };
