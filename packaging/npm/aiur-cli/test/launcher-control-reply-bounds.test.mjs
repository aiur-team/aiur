import { test, expect } from "bun:test";
import { useTempRoot } from "./launcher-support.mjs";
import { runControl, setupControlRpc } from "./launcher-control-support.mjs";

useTempRoot();

test("control RPC discards replies above the bounded capture size", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const result = runControl(
    launcher,
    releaseDir,
    { AIUR_FAKE_RPC_MODE: "flood", AIUR_FAKE_EPMD_REGISTERED: "1" },
    ["status"],
  );

  expect(result.status).toBe(1);
  expect(result.stderr).toContain("control reply exceeded the 67108864-byte limit; output was discarded");
  expect(result.stdout).toBe("");
}, 10_000);
