import { expect, test } from "bun:test";
import { useTempRoot } from "./launcher-support.mjs";
import { runControl, setupControlRpc } from "./launcher-control-support.mjs";

useTempRoot();

test("executor-wait reports a denied control socket without claiming daemon or cursor state", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const result = runControl(launcher, releaseDir, {
    AIUR_FAKE_RPC_MODE: "eperm",
    AIUR_FAKE_EPMD_REGISTERED: "0",
  }, ["executor-wait", "--json", "--timeout", "1", "--ack-through", "44"]);

  expect(result.status).toBe(77);
  expect(result.stderr).toContain("local control socket access denied (EPERM)");
  expect(result.stderr).not.toContain("aiur is not running");
  expect(JSON.parse(result.stdout)).toEqual({
    status: "error",
    stage: "transport",
    reason: "local_access_denied",
    records: [],
  });
});
