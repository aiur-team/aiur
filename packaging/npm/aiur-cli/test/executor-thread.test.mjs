import { test, expect } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { captureFile, useTempRoot } from "./launcher-support.mjs";
import { setupControlRpc, runControl } from "./launcher-control-support.mjs";

useTempRoot();

test("executor say encodes text and attachment paths through the trusted control call", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const env = { AIUR_FAKE_RPC_MODE: "ok", AIUR_FAKE_EPMD_REGISTERED: "1" };
  const result = runControl(launcher, releaseDir, env, ["executor", "say", "The screenshot is ready", "--attach", "/tmp/screen.png"]);

  expect(result.status).toBe(0);
  expect(
    readFileSync(captureFile, "utf8"),
  ).toContain('Aiur.AgentControlCLI.executor_say(Base.decode64!("VGhlIHNjcmVlbnNob3QgaXMgcmVhZHk="), [Base.decode64!("L3RtcC9zY3JlZW4ucG5n")])');
  rmSync(captureFile, { force: true });
  expect(runControl(launcher, releaseDir, env, ["executor", "say"]).status).toBe(64);
  expect(existsSync(captureFile)).toBe(false);
});
