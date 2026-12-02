import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { captureFile, useTempRoot } from "./launcher-support.mjs";
import { runControl, setupControlRpc } from "./launcher-control-support.mjs";

useTempRoot();

test("retention report and apply route through the daemon control RPC", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const env = { AIUR_FAKE_RPC_MODE: "ok", AIUR_FAKE_EPMD_REGISTERED: "1" };

  expect(runControl(launcher, releaseDir, env, ["retention", "report"]).status).toBe(0);
  expect(readFileSync(captureFile, "utf8")).toContain("Aiur.Retention.CLI.rpc(:report)");

  expect(runControl(launcher, releaseDir, env, ["retention", "apply"]).status).toBe(0);
  expect(readFileSync(captureFile, "utf8")).toContain("Aiur.Retention.CLI.rpc(:apply)");
  expect(runControl(launcher, releaseDir, env, ["retention", "apply", "--all"]).status).not.toBe(0);
});
