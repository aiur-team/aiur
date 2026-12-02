import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { evaluate, record } from "./checks.ts";
import { expandRunbookCaptures } from "./captures.ts";
import { gateways } from "./gateways.ts";
import { mvp } from "./mvp.ts";
import { ownership } from "./ownership.ts";

const suites = {
  ownership,
  gateways,
  mvp: [...mvp, ...gateways],
};

const usage = "usage: aiur gateway prove ownership|gateways|mvp [--capture FILE] [--peer NAME] [--grant-step G4|G10]";
const valueFlags = ["--capture", "--peer", "--grant-step"];
const validPeer = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
const [launcher, suite, ...args] = process.argv.slice(2);

function options() {
  if (!Object.hasOwn(suites, suite)) return;
  const flags = new Map<string, string>();
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index];
    const value = args[index + 1];
    if (!valueFlags.includes(flag) || flags.has(flag) || !value) return;
    flags.set(flag, value);
  }
  const capture = flags.get("--capture");
  const peer = flags.get("--peer");
  const grant = flags.get("--grant-step");
  if (peer && (!validPeer.test(peer) || ["local", "all"].includes(peer))) return;
  if (grant && (!peer || !["G4", "G10"].includes(grant))) return;
  if (suite === "ownership" && grant) return;
  return { suite: suite as keyof typeof suites, capture, peer, grant };
}

function cli(...args: string[]) {
  const result = spawnSync(launcher, args, { encoding: "utf8", timeout: 30_000 });
  return { exit: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function json(result: ReturnType<typeof cli>) {
  if (result.exit !== 0) throw new Error("CLI failed");
  return record(JSON.parse(result.stdout));
}

function buildCommit(result: ReturnType<typeof cli>) {
  const commit = record(json(result).build).commit;
  if (typeof commit !== "string" || commit.length === 0) throw new Error("missing build commit");
  return commit;
}

function liveOwnership(peer: string) {
  let pass = false;
  try {
    pass = buildCommit(cli("status", "--json")) === buildCommit(cli("--gateway", peer, "status", "--json"));
  } catch {
    // An unavailable build cannot prove that the two daemons match.
  }
  return { id: "R0-live", pass, detail: "Both live daemons report the same build commit." };
}

function liveChecks(peer: string) {
  const status = cli("gateway", "status", peer, "--json");
  const byGateway = cli("--gateway", peer, "status", "--json");
  const byInstance = cli("--instance", peer, "status", "--json");
  const mixed = cli("--instance", peer, "--gateway", peer, "status");
  let registered = false;
  let selectorsAgree = false;
  try {
    const rows = json(status).gateways;
    registered = Array.isArray(rows) && rows.some((row) =>
      record(row).gateway === peer && record(row).registered === true && record(row).connectivity === "online");
    selectorsAgree = buildCommit(byGateway) === buildCommit(byInstance);
  } catch {
    // Invalid or unavailable reads fail the corresponding evidence rows.
  }
  return [
    { id: "G1-live", pass: registered, detail: "The local CLI reports the selected peer registered and online." },
    { id: "G9-live", pass: selectorsAgree && mixed.exit === 64 && mixed.stderr.includes("use one of --gateway or --instance"),
      detail: "Live gateway and instance selectors agree on the peer build and reject mixed selectors." },
  ];
}

function grantCommand(step: string, peer: string) {
  const categories = step === "G4" ? "agents" : "message,executor,agents,tickets,config";
  const run = cli("gateway", "grant", peer, categories);
  const pending = run.exit === 0 && /Decision dec_\S+ is open\./.test(run.stdout);
  return {
    id: `${step}-confirmation`,
    pass: run.exit === 0 && !pending && run.stdout.includes("already holds that grant"),
    detail: pending ? "Native grant Command opened. Sign in on the receiving gateway and confirm it." :
      run.exit === 0 ? "The receiving gateway reports that the grant is already held." :
        "The receiving gateway could not open the native grant Command.",
  };
}

function humanCommand(id: string, question: string, key: string) {
  const run = cli("command", "request", question, "--json", "--non-blocking", "--idempotency-key", `gateway-proof-${key}-${id}`,
    "--option", "done=Completed", "--option", "failed=Could not complete");
  return {
    id: `${id}-operator`,
    pass: false,
    detail: run.exit === 0 ? `Command requested. ${question}` : `Could not open Command. ${question}`,
  };
}

function main() {
  const opts = options();
  if (!opts) {
    console.error(usage);
    return 64;
  }

  const captureFile = opts.capture ?? `gateway-proof-${opts.suite}.json`;
  let captures: ReturnType<typeof record> = {};
  let invalidCapture = false;
  try {
    captures = record(JSON.parse(readFileSync(captureFile, "utf8")));
  } catch {
    invalidCapture = true;
  }

  const results = evaluate(suites[opts.suite], expandRunbookCaptures(captures, captureFile));
  if (opts.peer && !opts.grant) {
    results.push(...(opts.suite === "ownership" ? [liveOwnership(opts.peer)] : liveChecks(opts.peer)));
  }
  if (opts.peer && opts.grant) results.push(grantCommand(opts.grant, opts.peer));
  if (invalidCapture) results.unshift({ id: "input", pass: false, detail: "Capture file missing, unreadable or invalid JSON." });

  if (opts.suite === "mvp" && !invalidCapture) {
    const runId = captures.runId;
    if (typeof runId !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(runId)) {
      results.push({ id: "run-id", pass: false, detail: "MVP capture needs a stable runId for deduplicating Commands." });
    } else {
      const ui = [
        ["A7", "On the signed-in Queue page, move the second probe to the top during the MPG-701 A7 partition and record the probe and its position. Use the A7 runbook to restore connectivity."],
        ["A10", "With the peer unreachable as in MPG-701 A10, reload Home and Gateways three times each, record the load times and peer age, and capture the unreachable peer card."],
      ];
      for (const [id, question] of ui) {
        const capture = captures[id];
        const field = id === "A7" ? "humanMoved" : "screenshotShowsUnreachable";
        if (capture == null || typeof capture !== "object" || !Object.hasOwn(capture, field)) {
          results.push(humanCommand(id, question, runId));
        }
      }
    }
  }

  // Captures and CLI outputs can contain credentials, hostnames and IDs.
  // Only fixed descriptions, check IDs, verdicts and numbers enter Markdown.
  const directory = join(process.cwd(), "docs/research/multi-gateway/evidence");
  const now = new Date().toISOString();
  const file = join(directory, `proof-${opts.suite}-${now.replaceAll(":", "-")}-${randomUUID()}.md`);
  const passed = results.filter((result) => result.pass).length;
  const lines = [
    `# Gateway proof · ${opts.suite}`, "", `Recorded ${now}. ${passed}/${results.length} checks passed.`, "",
    "| Test | Result | Evidence |", "| --- | --- | --- |",
    ...results.map(({ id, pass, detail }) => `| ${id} | ${pass ? "PASS" : "FAIL"} | ${detail} |`),
    "",
  ];
  try {
    mkdirSync(directory, { recursive: true });
    writeFileSync(file, lines.join("\n"), { flag: "wx", mode: 0o600 });
  } catch {
    console.error("aiur gateway prove: could not write the evidence file");
    return 1;
  }
  console.log(file);
  return passed === results.length ? 0 : 1;
}

process.exitCode = main();
