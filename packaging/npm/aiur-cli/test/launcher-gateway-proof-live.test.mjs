import { beforeEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { root, useTempRoot } from "./launcher-support.mjs";
import { setupRemoteLauncher, startServer, successBody } from "./launcher-remote-support.mjs";
import { gateways, ownership } from "./gateway-proof-captures.mjs";

useTempRoot();

const script = new URL("../libexec/proof/main.ts", import.meta.url).pathname;
const launcher = new URL("../libexec/aiur-engine.sh", import.meta.url).pathname;
const gatewayId = "c".repeat(26);

function git(path, ...args) {
  const result = spawnSync("git", ["-C", path, ...args], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}

beforeEach(() => {
  git(root, "init", "--quiet");
});

function runProof(args, { cwd = root, shell = launcher, env = {} } = {}) {
  return spawnSync(process.execPath, [script, shell, ...args], {
    cwd, encoding: "utf8", env: { ...process.env, ...env }, timeout: 30_000,
  });
}

function report(run) {
  return readFileSync(run.stdout.trim(), "utf8");
}

test("export and history run from a subdirectory and place evidence at the repository root", () => {
  const cap = structuredClone(ownership);
  const { runs, owners } = cap.R1;
  const origin = join(root, "origin");
  mkdirSync(origin);
  git(origin, "init", "--quiet");
  git(root, "remote", "add", "origin", origin);
  for (const owner of owners) {
    writeFileSync(join(origin, "owner.json"), JSON.stringify(owner));
    git(origin, "add", "owner.json");
    const tree = git(origin, "write-tree");
    const firstEpoch = git(origin, "-c", "user.name=Proof Fixture", "-c", "user.email=proof@example.invalid", "commit-tree", tree, "-m", "claim");
    git(origin, "update-ref", `refs/aiur/owners/${owner.ticket}`, firstEpoch);
  }

  function writeTranscript({ gateway, ticket, start, end }) {
    const logs = join(root, gateway, String(ticket), "logs");
    mkdirSync(logs, { recursive: true });
    writeFileSync(join(logs, "agent.ndjson"), [
      JSON.stringify({ event: "session_started", timestamp: start }),
      JSON.stringify({ event: "session_ended", timestamp: end }),
    ].join("\n"));
  }

  runs.forEach(writeTranscript);
  cap.R1.workspaceRoots = { pc: "pc", nook: "nook" };
  delete cap.R1.runs;
  delete cap.R1.owners;
  delete cap.R1b.owners;
  delete cap.R4;
  writeFileSync(join(root, "gateway-proof-ownership.json"), JSON.stringify(cap));
  const cwd = join(root, "subdirectory");
  mkdirSync(cwd);

  const clean = runProof(["ownership"], { cwd });
  expect(clean.status).toBe(0);
  expect(clean.stdout).toStartWith(join(root, "docs/research/multi-gateway/evidence/proof-ownership-"));
  expect(report(clean)).toContain("| R1 | PASS |");
  expect(report(clean)).toContain("| R1b | PASS |");
  expect(report(clean)).toContain("| R4 | PASS |");
  expect(existsSync(join(cwd, "docs"))).toBe(false);
  expect(git(root, "for-each-ref", "--format=%(refname)", "refs/aiur/owners")).toBe("");

  writeTranscript({ ...runs[0], gateway: "nook" });
  const overlapping = runProof(["ownership"], { cwd });
  expect(overlapping.status).toBe(1);
  expect(report(overlapping)).toContain("| R1 | FAIL |");
}, 30_000);

test("grant confirmation requires an explicit safe local daemon and sends exactly one request there", () => {
  const localCli = join(root, "local-cli");
  writeFileSync(localCli, [
    "#!/bin/sh",
    'printf "%s\n%s\n%s\n" "$AIUR_INSTANCE_KEY" "$AIUR_RELEASE_NODE" "$*" >>calls',
    'printf "Decision dec_f123 is open.\n"',
    "",
  ].join("\n"), { mode: 0o700 });
  const args = ["gateways", "--peer", "nook", "--grant-step", "G10"];
  const env = { USER: "proofuser", AIUR_RELEASE_NODE: "aiur-default-target", AIUR_INSTANCE_KEY: "default" };
  expect(runProof(args, { shell: localCli, env }).status).toBe(64);
  const protectedRun = runProof([...args, "--instance", "5C1B32AEA9"], { shell: localCli, env });
  expect(protectedRun.status).toBe(64);
  expect(protectedRun.stderr).toContain("protected");
  expect(existsSync(join(root, "calls"))).toBe(false);

  const allowed = runProof([...args, "--instance", "aabbccddee"], { shell: localCli, env });
  expect(allowed.status).toBe(1);
  expect(report(allowed)).toContain("| G10-confirmation | FAIL | Native grant Command opened.");
  expect(readFileSync(join(root, "calls"), "utf8")).toBe(
    "aabbccddee\naiur-proofuser-aabbccddee@127.0.0.1\ngateway grant nook message,executor,agents,tickets,config\n",
  );
});

test("live gateway probes exercise real selectors, pin rejection and unreachable write transport", () => {
  const remote = startServer({ body: {
    ...successBody('{"build":{"commit":"fixture"},"projects":[]}\n__AIUR_CONTROL_EXIT__:0\n'), gateway_id: gatewayId,
  } });
  try {
    const registry = `version: 1\ninstances:\n  nook:\n    url: ${remote.url}\n    token_env: AIUR_TOKEN_T\n    gateway_id: ${gatewayId}\n    label: Nook Lab\n`;
    const setup = setupRemoteLauncher(registry);
    const rpc = join(root, "local-rpc");
    const state = JSON.stringify({ gateways: [{
      registered: true, connectivity: "online", gateway: "nook", gateway_id: gatewayId,
    }] });
    writeFileSync(join(setup.releaseDir, "bin", "aiur"), [
      "#!/bin/sh",
      `printf '%s\\n' "$2" >>'${rpc}'`,
      `printf '%s\\n__AIUR_CONTROL_EXIT__:0\\n' '${state}'`,
      "",
    ].join("\n"));
    writeFileSync(join(root, "gateway-proof-gateways.json"), JSON.stringify(gateways));
    const run = runProof(["gateways", "--peer", "nook"], { env: {
      HOME: setup.home,
      AIUR_BG_STATE_DIR: join(root, "runtime"),
      AIUR_COOKIE_FILE: join(root, "runtime", "cookie"),
      AIUR_REPO_ROOT: root,
      AIUR_RELEASE_DIR: setup.releaseDir,
      AIUR_RELEASE_NODE: "aiur-proof-fixture@127.0.0.1",
      AIUR_JS_RUNTIME: process.execPath,
      AIUR_TOKEN_T: "private-test-token",
    } });
    const evidence = report(run);
    for (const id of ["G1", "G3", "G7", "G9"]) expect(evidence).toContain(`| ${id}-live | PASS |`);
    expect(run.status).toBe(0);
    expect(evidence).not.toContain(gatewayId);
    const calls = readFileSync(rpc, "utf8");
    expect(calls).toContain("Aiur.Gateway.Cli.status(");
    expect(calls).toContain("Aiur.Gateway.Cli.list(");
    expect(remote.requests().filter(({ body }) => body.command === "status")).toHaveLength(6);
    expect(remote.requests().some(({ body }) => body.command === "pause")).toBe(false);
    expect(readFileSync(join(setup.home, ".aiur", "remote-instances.yaml"), "utf8")).toBe(registry);
  } finally {
    remote.stop();
  }
}, 30_000);
