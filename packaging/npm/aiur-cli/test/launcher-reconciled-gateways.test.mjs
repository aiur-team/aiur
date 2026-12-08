import { expect, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import { captureFile, useTempRoot } from "./launcher-support.mjs";
import { runControl, setupControlRpc } from "./launcher-control-support.mjs";

useTempRoot();

test("gateway all reads the same local daemon projection for status, agents and commands", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const env = { AIUR_FAKE_RPC_MODE: "ok", AIUR_FAKE_EPMD_REGISTERED: "1" };

  for (const command of ["status", "agents", "commands"]) {
    for (const args of [["--gateway", "all", command], [command, "--gateway", "all"]]) {
      rmSync(captureFile, { force: true });
      expect(runControl(launcher, releaseDir, env, [...args, "--json"]).status).toBe(0);
      expect(readFileSync(captureFile, "utf8")).toContain(`RPC_EXPR:Aiur.Gateway.SnapshotCLI.print(:${command}, true)`);
    }
  }
});
