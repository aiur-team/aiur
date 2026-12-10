import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const scriptDir = fileURLToPath(new URL(".", import.meta.url));
const repoRoot = resolve(scriptDir, "../../..");
const workspace = process.env.GITHUB_WORKSPACE;

test("both package tarballs contain the repository gitHead", () => {
  assert.ok(workspace, "GITHUB_WORKSPACE must point at the packed artifacts");
  const gitHead = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: repoRoot,
    encoding: "utf8"
  }).trim();

  for (const packageName of ["contracts", "conversation"]) {
    const artifactDir = join(workspace, "artifacts", packageName);
    const tarballs = readdirSync(artifactDir).filter((file) => file.endsWith(".tgz"));
    assert.equal(tarballs.length, 1, `${packageName} should have exactly one package tarball`);

    const manifest = execFileSync(
      "tar",
      ["-xOzf", join(artifactDir, tarballs[0]), "package/package.json"],
      { encoding: "utf8" }
    );
    assert.equal(JSON.parse(manifest).gitHead, gitHead, `${packageName} tarball gitHead`);
  }
});
