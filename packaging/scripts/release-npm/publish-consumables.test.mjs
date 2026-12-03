import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import test from "node:test";

const scriptDir = fileURLToPath(new URL(".", import.meta.url));
const publishScript = join(scriptDir, "publish-consumables.sh");

test("dry-run publishes only packages marked eligible", () => {
  const temp = mkdtempSync(join(tmpdir(), "aiur-consumables-publish-"));
  try {
    const bin = join(temp, "bin");
    const artifacts = join(temp, "artifacts");
    const calls = join(temp, "npm-calls");
    mkdirSync(bin);
    mkdirSync(join(artifacts, "contracts"), { recursive: true });
    mkdirSync(join(artifacts, "conversation"), { recursive: true });
    writeFileSync(join(artifacts, "contracts", "contracts.tgz"), "tarball");
    writeFileSync(join(artifacts, "conversation", "conversation.tgz"), "tarball");
    const npm = join(bin, "npm");
    writeFileSync(npm, `#!/bin/sh\nprintf '%s\\n' "$*" >> "$NPM_CALLS"\n`);
    chmodSync(npm, 0o755);

    const result = spawnSync("bash", [publishScript], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${bin}${delimiter}${process.env.PATH}`,
        GITHUB_WORKSPACE: temp,
        NPM_CALLS: calls,
        PUBLISH: "false",
        DIST_TAG: "latest",
        PUBLISH_CONTRACTS: "true",
        PUBLISH_CONVERSATION: "false"
      }
    });

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /@aiur\/conversation was not newly eligible.*skipping/);
    assert.equal(readFileSync(calls, "utf8"), "publish " + join(artifacts, "contracts", "contracts.tgz") + " --dry-run --tag latest --access public\n");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
