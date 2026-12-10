import { test, expect } from "bun:test";
import { useTempRoot } from "./launcher-support.mjs";
import { runControl, setupControlRpc } from "./launcher-control-support.mjs";

useTempRoot();

const SET = ["set", "max-agents", "3"];
const BUSY = (seconds) =>
  new RegExp(`daemon busy, timed out after ${seconds}s; the change may still apply \\(max-agents 3\\)\\. Check with 'aiur status'`);

function run(mode, args, extra = {}, timeout = 5_000) {
  const { launcher, releaseDir } = setupControlRpc();
  const env = { AIUR_FAKE_RPC_MODE: mode, AIUR_FAKE_EPMD_REGISTERED: "1", ...extra };
  return runControl(launcher, releaseDir, env, args, timeout);
}

test("set max-agents names the rpc timeout when the daemon does not reply", () => {
  const result = run("hang", SET, { AIUR_CONTROL_RPC_TIMEOUT_SECONDS: "1", AIUR_FAKE_RPC_CLEANUP: "/dev/null" });

  expect(result.status).toBe(124);
  expect(result.stderr).toMatch(BUSY(1));
});

test("set max-agents reports a slow failed connection as a busy daemon", () => {
  const result = run("noconnection_slow", SET, {}, 12_000);

  expect(result.status).toBe(124);
  expect(result.stderr).toMatch(/daemon busy, timed out after \d+s connecting; the change may not have been sent/);
  expect(result.stderr).not.toContain("node is running");
}, 15_000);

test("a fast connection failure keeps its own diagnosis", () => {
  const result = run("noconnection", SET);

  expect(result.status).toBe(1);
  expect(result.stderr).toContain("node is running");
  expect(result.stderr).not.toContain("daemon busy");
});
