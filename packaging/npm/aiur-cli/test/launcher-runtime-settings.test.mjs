import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { runControl, setupControlRpc } from "./launcher-control-support.mjs";
import { captureFile, useTempRoot } from "./launcher-support.mjs";

useTempRoot();

test("set help explains runtime overrides and config hot reload without contacting the daemon", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const result = runControl(launcher, releaseDir, {}, ["set", "--help"]);

  expect(result.status).toBe(0);
  expect(result.stdout).toContain("Store or remove an allowlisted runtime setting for this Aiur instance.");
  expect(result.stdout).toContain("edit the file directly");
  expect(result.stdout).toContain("about once a second");
  expect(result.stdout).toContain("CONFIG RELOAD REJECTED");
  expect(existsSync(captureFile)).toBe(false);
});

test("set runtime settings safely forwards values, list modes, and unset", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const env = {
    AIUR_FAKE_RPC_MODE: "ok",
    AIUR_FAKE_EPMD_REGISTERED: "1",
    AIUR_AGENT_WORKSPACE: "/custom-agent-root/repo/5969",
    AIUR_CLIENT_TOKEN: "local-settings-token",
  };

  expect(
    runControl(launcher, releaseDir, env, [
      "set",
      "agent.routing",
      '{"3":"openrouter:model with spaces"}',
    ]).status,
  ).toBe(0);
  expect(runControl(launcher, releaseDir, env, ["set", "--list"]).status).toBe(0);
  expect(runControl(launcher, releaseDir, env, ["set", "--list", "--json"]).status).toBe(0);
  expect(
    runControl(launcher, releaseDir, env, [
      "set",
      "--unset",
      "agent.max_concurrent_builds",
    ]).status,
  ).toBe(0);

  const capture = readFileSync(captureFile, "utf8");
  expect(capture.match(/RPC_CLIENT:Aiur\.ControlCLI\.SettingsClient\.run\(System\.argv\(\)\)/g)).toHaveLength(2);
  expect(capture.match(/RPC_CLIENT_HAS_TOKEN:yes/g)).toHaveLength(2);
  expect(capture).not.toContain(env.AIUR_CLIENT_TOKEN);
  expect(capture).toContain(
    'Aiur.AgentControlCLI.set_setting(Base.decode64!("YWdlbnQucm91dGluZw=="), Base.decode64!("eyIzIjoib3BlbnJvdXRlcjptb2RlbCB3aXRoIHNwYWNlcyJ9"), caller_cwd: Base.decode64!("',
  );
  expect(capture).toContain(
    'caller_agent_workspace_env: Base.decode64!("L2N1c3RvbS1hZ2VudC1yb290L3JlcG8vNTk2OQ=="',
  );
  expect(capture).toContain("Aiur.AgentControlCLI.list_settings()");
  expect(capture).toContain("Aiur.AgentControlCLI.list_settings(json: true)");
  expect(capture).toContain(
    'Aiur.AgentControlCLI.unset_setting(Base.decode64!("YWdlbnQubWF4X2NvbmN1cnJlbnRfYnVpbGRz"), caller_cwd: Base.decode64!("',
  );
});

test("set runtime settings validates argument shapes before rpc", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const env = { AIUR_FAKE_RPC_MODE: "ok", AIUR_FAKE_EPMD_REGISTERED: "1" };

  expect(runControl(launcher, releaseDir, env, ["set", "agent.routing"]).status).toBe(64);
  expect(runControl(launcher, releaseDir, env, ["set", "--list", "--yaml"]).status).toBe(64);
  expect(runControl(launcher, releaseDir, env, ["set", "--unset"]).status).toBe(64);
  expect(existsSync(captureFile)).toBe(false);
});

test("set forwards --project to the settings RPC", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const env = { AIUR_FAKE_RPC_MODE: "ok", AIUR_FAKE_EPMD_REGISTERED: "1", AIUR_CLIENT_TOKEN: "local-settings-token" };

  expect(
    runControl(launcher, releaseDir, env, ["--project", "acme/widgets", "set", "agent.max_concurrent_builds", "2"]).status,
  ).toBe(0);
  expect(readFileSync(captureFile, "utf8")).toContain("project: Base.decode64!(");
});
