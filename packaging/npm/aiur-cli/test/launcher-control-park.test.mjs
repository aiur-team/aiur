import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { captureFile, useTempRoot } from "./launcher-support.mjs";
import { runControl, setupControlRpc } from "./launcher-control-support.mjs";

useTempRoot();

function projectCall(capture) {
  const encoded = capture.match(/RPC_EXPR:Aiur\.ControlCall\.Project\.run_local\(Base\.decode64!\("([^"]+)"\)\)/)?.[1];
  return Buffer.from(encoded, "base64").toString();
}

// Park waits up to 20 s in total for pending pauses; the default 10 s control timeout
// reported an unknown outcome while the daemon was still waiting.
test("park gives the daemon its shared pause wait plus one call per target", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const env = { AIUR_FAKE_RPC_MODE: "ok", AIUR_FAKE_EPMD_REGISTERED: "1" };

  expect(runControl(launcher, releaseDir, env, ["park", "44", "45"]).status).toBe(0);
  expect(projectCall(readFileSync(captureFile, "utf8"))).toMatch(/^Aiur\.AgentControlCLI\.park\(\["44", "45"\][,)]/);
  expect(readFileSync(captureFile, "utf8")).toContain("RPC_TIMEOUT:35");
});

test("pause and park --clear keep the default control timeout", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const env = { AIUR_FAKE_RPC_MODE: "ok", AIUR_FAKE_EPMD_REGISTERED: "1" };

  for (const args of [["pause", "44"], ["park", "--clear", "44"]]) {
    expect(runControl(launcher, releaseDir, env, args).status).toBe(0);
    expect(readFileSync(captureFile, "utf8")).toContain("RPC_TIMEOUT:10");
  }
});
