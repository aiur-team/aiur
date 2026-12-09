import { test, expect, beforeEach } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { root, useTempRoot, NODE_EXEC } from "./launcher-support.mjs";
import { ownership, gateways, mvp } from "./gateway-proof-captures.mjs";

useTempRoot();
beforeEach(() => {
  const initialized = spawnSync("git", ["init", "--quiet", root], { encoding: "utf8" });
  expect(initialized.status).toBe(0);
});

const launcher = new URL("../bin/aiur.js", import.meta.url).pathname;
const proof = new URL("../libexec/proof/main.ts", import.meta.url).pathname;
const evidenceDirectory = "docs/research/multi-gateway/evidence";

function prove(suite, capture) {
  mkdirSync(join(root, "release"), { recursive: true });
  writeFileSync(join(root, "capture.json"), JSON.stringify(capture));
  const run = spawnSync(NODE_EXEC, [launcher, "gateway", "prove", suite, "--capture", "capture.json"], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, PATH: `${dirname(process.execPath)}:${process.env.PATH}`, AIUR_RELEASE_DIR: join(root, "release") },
  });
  const path = run.stdout.trim();
  expect(path).toStartWith(join(root, evidenceDirectory, `proof-${suite}-`));
  return { status: run.status, path, evidence: readFileSync(path, "utf8") };
}

test("ownership consumes two MPG-109 exports and fails on an overlapping dispatch", () => {
  const capture = structuredClone(ownership);
  const { runs, owners } = capture.R1;
  capture.R1.rowsFiles = ["pc.tsv", "peer.tsv"];
  capture.R1.ownersFile = "owners.ndjson";
  delete capture.R1.runs;
  delete capture.R1.owners;
  const tsv = (rows) => rows.map(({ ticket, gateway, start, end }) => [ticket, gateway, start, end].join("\t")).join("\n");
  writeFileSync(join(root, "pc.tsv"), tsv(runs.slice(0, 3)));
  writeFileSync(join(root, "peer.tsv"), tsv(runs.slice(3)));
  writeFileSync(join(root, "owners.ndjson"), owners.map((row) => JSON.stringify(row)).join("\n"));

  const clean = prove("ownership", capture);
  expect(clean.status).toBe(0);
  expect(clean.evidence.match(/\| R\w* \| PASS/g)).toHaveLength(8);

  writeFileSync(join(root, "peer.tsv"), tsv([...runs.slice(3), { ...runs[0], gateway: "nook" }]));
  const duplicate = prove("ownership", capture);
  expect(duplicate.status).toBe(1);
  expect(duplicate.evidence).toContain("| R1 | FAIL |");
  expect(duplicate.path).not.toBe(clean.path);
  expect(readFileSync(clean.path, "utf8")).toContain("| R1 | PASS |");
});

test("gateway rejection evidence is checked and raw addresses, credentials and identities are excluded", () => {
  const clean = prove("gateways", gateways);
  expect(clean.status).toBe(0);
  expect(clean.evidence.match(/\| G[\w-]* \| PASS/g)).toHaveLength(11);
  expect(clean.evidence).not.toMatch(/secret\.example|PRIVATE_TOKEN|PRIVATE_GATEWAY_ID|private-token-name/);

  const bad = structuredClone(gateways);
  bad.G3.wrongPin.exit = 0;
  const accepted = prove("gateways", bad);
  expect(accepted.status).toBe(1);
  expect(accepted.evidence).toContain("| G3 | FAIL |");
});

test("MVP checks capacity, includes gateway checks and refuses a missing scenario", () => {
  const clean = prove("mvp", mvp);
  expect(clean.status).toBe(0);
  expect(clean.evidence.match(/\| A\d+ \| PASS/g)).toHaveLength(14);
  expect(clean.evidence).toContain("| G10 | PASS |");

  const bad = structuredClone(mvp);
  bad.A3.samples[0].b = 3;
  delete bad.A12;
  const failure = prove("mvp", bad);
  expect(failure.status).toBe(1);
  expect(failure.evidence).toContain("| A3 | FAIL |");
  expect(failure.evidence).toMatch(/\| A12 \| FAIL \| .*Capture missing\./);
});

test("MVP opens one nonblocking Command per missing human step and keeps writing evidence", () => {
  const fake = join(root, "fake-launcher");
  writeFileSync(fake, '#!/bin/sh\nprintf "%s\\n" "$*" >>commands\nexit 0\n', { mode: 0o700 });
  const capture = structuredClone(mvp);
  delete capture.A7.humanMoved;
  delete capture.A10.screenshotShowsUnreachable;
  writeFileSync(join(root, "capture.json"), JSON.stringify(capture));
  const run = spawnSync(process.execPath, [proof, fake, "mvp", "--capture", "capture.json"], { cwd: root, encoding: "utf8" });
  expect(run.status).toBe(1);
  const calls = readFileSync(join(root, "commands"), "utf8").trim().split("\n");
  expect(calls).toHaveLength(2);
  expect(calls[0]).toContain("--non-blocking --idempotency-key gateway-proof-fixture-A7");
  expect(calls[1]).toContain("--non-blocking --idempotency-key gateway-proof-fixture-A10");
  const evidence = readFileSync(run.stdout.trim(), "utf8");
  expect(evidence).toContain("| A7-operator | FAIL | Command requested.");
  expect(evidence).toContain("| A10-operator | FAIL | Command requested.");
  expect(evidence).toContain("| G10 | PASS |");
});
