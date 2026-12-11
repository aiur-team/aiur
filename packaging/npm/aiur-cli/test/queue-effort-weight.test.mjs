import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../libexec/aiur-queue.sh", import.meta.url));
function run(args) {
  return spawnSync("bash", ["-c", 'source "$1"; todo_rpc_seconds() { echo 30; }; run_control_rpc() { printf "%s\\n" "$1"; }; shift; cmd_queue "$@"', "queue-test", script, ...args], { cwd: "/", env: { ...process.env, AIUR_AGENT_WORKSPACE: "", AIUR_PROJECT_ROOT: "", AIUR_REPO_ROOT: "" }, encoding: "utf8" });
}

test("set forwards a positive effort weight to the daemon", () => {
  const result = run(["set", "wave", "--effort-weight", "7"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /effort_weight: 7/);
});

test("future regression guard: effort weight rejects invalid values, other verbs and simultaneous edits", () => {
  for (const args of [
    ["set", "wave", "--effort-weight", "0"],
    ["set", "wave", "--effort-weight", "-1"],
    ["set", "wave", "--effort-weight", "1.5"],
    ["add", "1", "--effort-weight", "3"],
    ["set", "wave", "--effort-weight", "3", "--start-on", "pr_opened"]
  ]) assert.equal(run(args).status, 64);
});
