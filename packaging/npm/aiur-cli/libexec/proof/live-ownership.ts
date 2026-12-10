import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { record, rows, text, ticketId, timestamp } from "./checks.ts";
import { output, run } from "./commands.ts";

export function ndjson(source: string) {
  return source.split("\n").filter((line) => line.trim() !== "").map((line) => record(JSON.parse(line)));
}

function transcript(file: string) {
  try {
    return ndjson(readFileSync(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

function workspaceRuns(root: string, gateway: string, start: number, end: number, probes?: Set<string>) {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const ticket = entry.name;
    if (!entry.isDirectory() || !/^[1-9][0-9]{0,9}$/.test(ticket) || (probes && !probes.has(ticket))) return [];
    const events = transcript(join(root, ticket, "logs", "agent.ndjson"));
    const starts = events.filter((event) => event.event === "session_started");
    return starts.flatMap((event, index) => {
      const last = starts[index + 1] ?? events.at(-1);
      const opened = timestamp(event.timestamp);
      const closed = timestamp(last?.timestamp);
      if (closed < opened) throw new Error("transcript timestamps out of order");
      if (opened > end || closed < start) return [];
      return [{ ticket, gateway, start: new Date(opened).toISOString(), end: new Date(Math.min(closed, end)).toISOString() }];
    });
  });
}

export function exportTranscripts(value: unknown, captureDirectory: string, startAt: unknown, endAt: unknown, ticketIds: unknown) {
  const roots = Object.entries(record(value));
  if (roots.length !== 2) throw new Error("expected two gateway workspace roots");
  const start = timestamp(startAt);
  const end = timestamp(endAt);
  if (end <= start) throw new Error("empty transcript window");
  const paths = roots.map(([, path]) => realpathSync(resolve(captureDirectory, text(path))));
  if (paths[0] === paths[1]) throw new Error("same workspace root used twice");
  const probes = ticketIds === undefined ? undefined : new Set((Array.isArray(ticketIds) ? ticketIds : [ticketIds]).map(ticketId));
  return roots.flatMap(([gateway], index) => workspaceRuns(paths[index], gateway, start, end, probes));
}

function git(root: string, args: string[]) {
  return output(run("git", ["-C", root, ...args], { GIT_TERMINAL_PROMPT: "0" }, 60_000)).trim();
}

export function fetchOwnershipHistory(root: string, records: unknown) {
  const ids = [...new Set(rows(records).map((row) => ticketId(row.ticket)))];
  if (ids.length === 0) throw new Error("no tickets to check");
  const refs = ids.map((ticket) => `refs/aiur/owners/${ticket}`);
  const source = git(root, ["remote", "get-url", "origin"]);
  const origin = source.includes(":") ? source : resolve(root, source);
  const scratch = mkdtempSync(join(tmpdir(), "aiur-proof-owners-"));
  try {
    git(scratch, ["init", "--bare", "--quiet"]);
    git(scratch, ["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--", origin,
      ...refs.map((ref) => `${ref}:${ref}`)]);
    return refs.flatMap((ref) =>
      git(scratch, ["rev-list", ref]).split("\n").map((commit) => {
        const owner = record(JSON.parse(git(scratch, ["show", `${commit}:owner.json`])));
        if (ref !== `refs/aiur/owners/${ticketId(owner.ticket)}`) throw new Error("owner ref has mismatched ticket");
        return owner;
      }));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
