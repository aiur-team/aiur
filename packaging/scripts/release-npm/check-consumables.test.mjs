import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import test from "node:test";

const scriptDir = fileURLToPath(new URL(".", import.meta.url));
const repoRoot = resolve(scriptDir, "../../..");
const checkScript = join(scriptDir, "check-consumables.sh");

const npmStub = `#!/usr/bin/env node
const [, , command, name, field] = process.argv;
if (command !== "view") process.exit(2);
const key = name.includes("contracts") ? "CONTRACTS" : "CONVERSATION";
if (name.endsWith("@latest") && field === "gitHead") {
  if (process.env["HAS_PUBLISHED_" + key] === "true") {
    console.log(process.env.EMPTY_GIT_HEAD === "true" ? "" : "published-head");
    process.exit(0);
  }
  console.error("npm error code E404");
  process.exit(1);
}
if (field === "version") {
  if (process.env["PUBLISHED_" + key] === "true") {
    console.log("already-published");
    process.exit(0);
  }
  console.error("npm error code E404");
  process.exit(1);
}
if (field === "time") {
  console.log(JSON.stringify({
    "0.0.1": process.env["LAST_PUBLISHED_" + key],
    created: process.env["LAST_PUBLISHED_" + key],
    modified: process.env["LAST_PUBLISHED_" + key]
  }));
  process.exit(0);
}
process.exit(2);
`;

const gitStub = `#!/bin/sh
case "$1" in
  rev-parse) exit 0 ;;
  diff)
    case "$*" in
      *packages/aiur-contracts) unchanged="$CONTRACTS_UNCHANGED" ;;
      *packages/aiur-conversation) unchanged="$CONVERSATION_UNCHANGED" ;;
      *) exit 2 ;;
    esac
    if [ "$unchanged" = true ]; then exit 0; else exit 1; fi
    ;;
  *) exit 2 ;;
esac
`;

function runCheck({ contractsPublished, contractsLastPublished, conversationLastPublished, contractsUnchanged = false, conversationUnchanged = false, emptyGitHead = false }) {
  const temp = mkdtempSync(join(tmpdir(), "aiur-consumables-check-"));
  try {
    const bin = join(temp, "bin");
    const npmPath = join(bin, "npm");
    const gitPath = join(bin, "git");
    const outputPath = join(temp, "output");
    const summaryPath = join(temp, "summary");
    mkdirSync(bin);
    writeFileSync(npmPath, npmStub);
    chmodSync(npmPath, 0o755);
    writeFileSync(gitPath, gitStub);
    chmodSync(gitPath, 0o755);
    writeFileSync(outputPath, "");
    writeFileSync(summaryPath, "");

    const result = spawnSync("bash", [checkScript], {
      cwd: repoRoot,
      encoding: "utf8",
      env: {
        ...process.env,
        AIUR_AGENT_BIN: "",
        PATH: `${bin}${delimiter}${process.env.PATH}`,
        GITHUB_OUTPUT: outputPath,
        GITHUB_STEP_SUMMARY: summaryPath,
        PUBLISHED_CONTRACTS: String(contractsPublished),
        HAS_PUBLISHED_CONTRACTS: String(contractsLastPublished !== ""),
        HAS_PUBLISHED_CONVERSATION: String(conversationLastPublished !== ""),
        CONTRACTS_UNCHANGED: String(contractsUnchanged),
        CONVERSATION_UNCHANGED: String(conversationUnchanged),
        EMPTY_GIT_HEAD: String(emptyGitHead),
        LAST_PUBLISHED_CONTRACTS: contractsLastPublished,
        LAST_PUBLISHED_CONVERSATION: conversationLastPublished
      }
    });

    return {
      result,
      output: readFileSync(outputPath, "utf8"),
      summary: readFileSync(summaryPath, "utf8")
    };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

test("skips a published version and a package published in the last 24 hours", () => {
  const recent = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const stale = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  const { result, output, summary } = runCheck({
    contractsPublished: true,
    contractsLastPublished: stale,
    conversationLastPublished: recent
  });

  assert.equal(result.status, 0, result.stderr);
  assert.match(output, /^contracts=false$/m);
  assert.match(output, /^conversation=false$/m);
  assert.match(summary, /already published/);
  assert.match(summary, /within the last 24 hours/);
});

test("allows an unpublished version after the per-package 24-hour cooldown", () => {
  const stale = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  const { result, output, summary } = runCheck({
    contractsPublished: false,
    contractsLastPublished: stale,
    conversationLastPublished: stale
  });

  assert.equal(result.status, 0, result.stderr);
  assert.match(output, /^contracts=true$/m);
  assert.match(output, /^conversation=true$/m);
  assert.equal((summary.match(/outside the 24-hour cooldown/g) ?? []).length, 2);
});

test("compares each package directory independently with its published gitHead", () => {
  const stale = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  const { result, output, summary } = runCheck({
    contractsPublished: false,
    contractsLastPublished: stale,
    conversationLastPublished: stale,
    contractsUnchanged: true,
    conversationUnchanged: false
  });

  assert.equal(result.status, 0, result.stderr);
  assert.match(output, /^contracts=false$/m);
  assert.match(output, /^conversation=true$/m);
  assert.equal((summary.match(/no changes since its published gitHead/g) ?? []).length, 1);
  assert.equal((summary.match(/has package changes since its published gitHead/g) ?? []).length, 1);
});

test("fails closed when npm cannot provide the published gitHead", () => {
  const stale = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  const { result } = runCheck({
    contractsPublished: false,
    contractsLastPublished: stale,
    conversationLastPublished: stale,
    emptyGitHead: true
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Cannot verify the published gitHead/);
});
