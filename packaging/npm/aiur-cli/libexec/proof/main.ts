import { randomUUID } from "node:crypto";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { evaluate, record } from "./checks.ts";
import { expandRunbookCaptures } from "./captures.ts";
import { output, run, type Cli } from "./commands.ts";
import { grantCommand, liveGateways, liveOwnership, protectedInstance } from "./live-gateways.ts";
import { gateways } from "./gateways.ts";
import { mvp } from "./mvp.ts";
import { ownership } from "./ownership.ts";

const suites = {
  ownership,
  gateways,
  mvp: [...mvp, ...gateways],
};

const usage = "usage: aiur gateway prove ownership|gateways|mvp [--capture FILE] [--peer NAME] [--grant-step G4|G10 --instance LOCAL-KEY]";
const valueFlags = ["--capture", "--peer", "--grant-step", "--instance"];
const validPeer = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
const [launcher, suite, ...args] = process.argv.slice(2);

function options() {
  if (!Object.hasOwn(suites, suite)) return;
  const flags = new Map<string, string>();
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index];
    const value = args[index + 1];
    if (!valueFlags.includes(flag) || flags.has(flag) || !value || value.startsWith("--")) return;
    flags.set(flag, value);
  }
  const capture = flags.get("--capture");
  const peer = flags.get("--peer");
  const grant = flags.get("--grant-step");
  const instance = flags.get("--instance")?.toLowerCase();
  if (peer && (!validPeer.test(peer) || ["local", "all"].includes(peer))) return;
  if (grant && (!peer || !instance || !/^(gw-)?[0-9a-f]{10}$/.test(instance) || !["G4", "G10"].includes(grant))) return;
  if (instance && !grant) return;
  if (suite === "ownership" && grant) return;
  return { suite: suite as keyof typeof suites, capture, peer, grant, instance };
}

const cli: Cli = (args, env) => run(launcher, args, { AIUR_PROOF_REGISTRY_FILE: undefined, ...env });

function humanCommand(id: string, question: string, key: string) {
  const run = cli(["command", "request", question, "--json", "--non-blocking", "--idempotency-key", `gateway-proof-${key}-${id}`,
    "--option", "done=Completed", "--option", "failed=Could not complete"]);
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

  if (opts.instance?.replace(/^gw-/, "") === protectedInstance) {
    console.error("aiur gateway prove: the selected daemon is protected");
    return 64;
  }
  let root: string;
  try {
    root = output(run("git", ["-C", process.cwd(), "rev-parse", "--show-toplevel"])).trimEnd();
    if (!root.startsWith("/")) throw new Error("missing repository root");
  } catch {
    console.error("aiur gateway prove: run from within a Git checkout");
    return 69;
  }

  if (opts.grant && opts.peer && opts.instance) {
    return report(root, opts.suite, [grantCommand(cli, root, opts.grant, opts.peer, opts.instance)]);
  }
  return runSuite(opts, root);
}

function runSuite(opts: NonNullable<ReturnType<typeof options>>, root: string) {
  const captureFile = opts.capture ?? join(root, `gateway-proof-${opts.suite}.json`);
  let captures: ReturnType<typeof record> = {};
  let invalidCapture = false;
  try {
    captures = record(JSON.parse(readFileSync(captureFile, "utf8")));
  } catch {
    invalidCapture = true;
  }

  const results = evaluate(suites[opts.suite], expandRunbookCaptures(captures, captureFile, root));
  if (opts.peer) {
    results.push(...(opts.suite === "ownership" ? [liveOwnership(cli, opts.peer)] : liveGateways(cli, launcher, opts.peer)));
  }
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

  return report(root, opts.suite, results);
}

function report(root: string, suite: keyof typeof suites, results: ReturnType<typeof evaluate>) {
  // Captures and CLI outputs can contain credentials, hostnames and IDs.
  // Only fixed descriptions, check IDs, verdicts and numbers enter Markdown.
  const directory = join(root, "docs/research/multi-gateway/evidence");
  const now = new Date().toISOString();
  const file = join(directory, `proof-${suite}-${now.replaceAll(":", "-")}-${randomUUID()}.md`);
  const passed = results.filter((result) => result.pass).length;
  const lines = [
    `# Gateway proof · ${suite}`, "", `Recorded ${now}. ${passed}/${results.length} checks passed.`, "",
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
