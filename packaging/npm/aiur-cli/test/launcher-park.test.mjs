import { test, expect } from "bun:test";
import { readFileSync, existsSync, rmSync } from "node:fs";
import { captureFile, useTempRoot } from "./launcher-support.mjs";
import { runControl, setupControlRpc } from "./launcher-control-support.mjs";

useTempRoot();

function projectCall(capture) {
  const encoded = capture.match(/RPC_EXPR:Aiur\.ControlCall\.Project\.run_local\(Base\.decode64!\("([^"]+)"\)\)/)?.[1];
  return Buffer.from(encoded, "base64").toString();
}

test("park --clear calls the tracker-only control and requires explicit IDs", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const env = { AIUR_FAKE_RPC_MODE: "ok", AIUR_FAKE_EPMD_REGISTERED: "1" };

  const cleared = runControl(launcher, releaseDir, env, ["park", "--clear", "45,46"]);
  expect(cleared.status).toBe(0);
  expect(projectCall(readFileSync(captureFile, "utf8"))).toContain('Aiur.AgentControlCLI.clear_park(["45", "46"]');

  rmSync(captureFile, { force: true });
  const invalid = runControl(launcher, releaseDir, env, ["park", "--clear"]);
  expect(invalid.status).toBe(64);
  expect(invalid.stderr).toContain("park expects explicit issue IDs");
  expect(existsSync(captureFile)).toBe(false);
});
