#!/usr/bin/env node
// Integration check for private answer turns (#9351) against a DISPOSABLE host account and repository.
//
//   AIUR_CLIENT_TOKEN=<write token> node scripts/check-answer-turn-integration.mts \
//     --url http://127.0.0.1:4000 --repo <owner>/<disposable-repo> --journal <state dir>/dispatch-queue-writes.ndjson
//
// It snapshots every repository issue (closed included), recent issue comments and the work-dispatch
// journal, runs two ordinary turns, a retry and a conflicting retry, then snapshots again. It fails if an
// issue or journal entry appeared or if chat text reached either. Each turn spends up to its 0.02 USD budget.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";

const { values: args } = parseArgs({ options: { url: { type: "string" }, repo: { type: "string" }, journal: { type: "string" } } });
const token = process.env.AIUR_CLIENT_TOKEN;
if (!args.url || !args.repo || !args.journal || !token) throw new Error("Need --url, --repo, --journal and AIUR_CLIENT_TOKEN");

const nonce = `answer-turn-probe-${randomUUID()}`;
const thread = `integration:${randomUUID()}`;
const startedAt = new Date().toISOString();

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`FAIL: ${message}`);
  console.log(`ok - ${message}`);
}

async function call(method: string, path: string, body?: unknown) {
  const response = await fetch(new URL(path, args.url), {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "x-aiur-request": "1", origin: new URL(args.url!).origin },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

function gh(path: string): Record<string, unknown>[] {
  return JSON.parse(execFileSync("gh", ["api", "--paginate", "--slurp", path], { encoding: "utf8", maxBuffer: 1 << 28 })).flat();
}

function snapshot() {
  const issues = gh(`repos/${args.repo}/issues?state=all&per_page=100`);
  const comments = gh(`repos/${args.repo}/issues/comments?since=${startedAt}&per_page=100`);
  const journal = existsSync(args.journal!) ? readFileSync(args.journal!, "utf8") : "";
  const ids = issues.map((issue) => issue.number).sort();
  const journalIds = journal.split("\n").filter(Boolean).map((line) => JSON.parse(line).issue_id).sort();
  return { ids: JSON.stringify(ids), journalIds: JSON.stringify(journalIds), text: JSON.stringify([issues, comments]) + journal };
}

function turn(request: string, message: string, text: string, reservation: string) {
  const budget = { reservation_id: reservation, amount: "0.02", currency: "USD" };
  return call("POST", `/api/v1/answer-turns/threads/${thread}/turns`, { request_id: request, message_id: message, sent_at: new Date().toISOString(), text, budget });
}

async function answered(request: string, message: string, text: string, reservation: string) {
  let result = await turn(request, message, text, reservation);
  for (let i = 0; result.body.status === "pending" && i < 60; i++) {
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    result = await turn(request, message, text, reservation);
  }
  return result;
}

const discovery = await call("GET", "/api/v1/answer-turns");
check(discovery.status === 200 && discovery.body.contract === "aiur.answer_turn" && discovery.body.available === true, "daemon advertises available answer turns");

const before = snapshot();
const first = await answered("probe-req-1", "probe-msg-1", `${nonce} first: reply with one short sentence.`, `probe-res-1-${nonce}`);
check(first.body.status === "answered" && first.body.message.message_id === "probe-msg-1", "first question answered and correlated by message id");
const second = await answered("probe-req-2", "probe-msg-2", `${nonce} second: reply with one short sentence.`, `probe-res-2-${nonce}`);
check(second.body.status === "answered" && second.body.message.message_id === "probe-msg-2", "second question answered and correlated by message id");

const retry = await turn("probe-req-1", "probe-msg-1", `${nonce} first: reply with one short sentence.`, `probe-res-1-${nonce}`);
check(JSON.stringify(retry.body) === JSON.stringify(first.body), "retry with the same request id returns the same turn");
check(retry.body.reservation.settled_at_ms === first.body.reservation.settled_at_ms, "retry did not settle a second charge");
const conflict = await turn("probe-req-1", "probe-msg-1", `${nonce} changed`, `probe-res-1-${nonce}`);
check(conflict.status === 409 && conflict.body.error.code === "request_conflict", "conflicting payload is refused");

const reread = await call("GET", `/api/v1/answer-turns/threads/${thread}`);
check(reread.body.turns?.map((t: { message: { message_id: string } }) => t.message.message_id).join() === "probe-msg-1,probe-msg-2", "both turns read back in order");

const after = snapshot();
check(before.ids === after.ids, "repository issue ids (closed included) are unchanged");
check(before.journalIds === after.journalIds, "work-dispatch journal ids are unchanged");
check(!after.text.includes(nonce), "no chat content reached issues, comments or the journal");
