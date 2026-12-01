import { test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync, existsSync, rmSync, writeFileSync, chmodSync } from "node:fs";
import path from "node:path";
import { root, captureFile, useTempRoot } from "./launcher-support.mjs";
import { runControl, setupControlRpc } from "./launcher-control-support.mjs";

useTempRoot();

function projectCall(capture) {
  const encoded = capture.match(/RPC_EXPR:Aiur\.ControlCall\.Project\.run_local\(Base\.decode64!\("([^"]+)"\)\)/)?.[1];
  return Buffer.from(encoded, "base64").toString();
}

test("commands rejects limits outside 1 through 100 before RPC", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const env = { AIUR_FAKE_RPC_MODE: "ok", AIUR_FAKE_EPMD_REGISTERED: "1" };
  for (const limit of ["101", "150", "200", "0", "9999999999999999999999999"]) {
    for (const flags of [["--limit", limit], [`--limit=${limit}`]]) {
      const result = runControl(launcher, releaseDir, env, ["commands", "--filter", "resolved", ...flags, "--json"]);
      expect(result.status).toBe(64);
      expect(result.stderr).toContain("--limit must be between 1 and 100");
    }
  }
  for (const limit of ["1", "100"]) {
    expect(runControl(launcher, releaseDir, env, ["commands", "--limit", limit]).status).toBe(0);
    expect(readFileSync(captureFile, "utf8")).toContain(`limit: ${limit}`);
  }
});

// --- Control RPC error reporting -------------------------------------------

test("bare pause/resume flip the global switch; targeted forms stay per-agent", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const env = { AIUR_FAKE_RPC_MODE: "ok", AIUR_FAKE_EPMD_REGISTERED: "1" };

  expect(runControl(launcher, releaseDir, env, ["pause"]).status).toBe(0);
  expect(runControl(launcher, releaseDir, env, ["resume"]).status).toBe(0);
  expect(runControl(launcher, releaseDir, env, ["pause", "--all"]).status).toBe(0);
  expect(runControl(launcher, releaseDir, env, ["resume", "44"]).status).toBe(0);

  const capture = readFileSync(captureFile, "utf8");
  expect(capture).toContain("Aiur.AgentControlCLI.pause_global()");
  expect(capture).toContain("Aiur.AgentControlCLI.resume_global()");
  expect(capture).toContain("Aiur.AgentControlCLI.pause(:all)");
  expect(projectCall(capture)).toMatch(/^Aiur\.AgentControlCLI\.resume\(\["44"\][,)]/);
});

test("workspace-recover safely encodes the ticket and validates its generation", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const env = { AIUR_FAKE_RPC_MODE: "ok", AIUR_FAKE_EPMD_REGISTERED: "1" };

  const recovered = runControl(launcher, releaseDir, env, ["workspace-recover", "org/repo#44", "7"]);
  expect(recovered.status).toBe(0);
  expect(readFileSync(captureFile, "utf8")).toContain(
    'RPC_EXPR:Aiur.AgentControlCLI.recover_workspace(Base.decode64!("b3JnL3JlcG8jNDQ="), 7)',
  );

  for (const args of [
    ["workspace-recover", "org/repo#44"],
    ["workspace-recover", "org/repo#44", "0"],
    ["workspace-recover", "org/repo#44", "7;System.halt()"],
  ]) {
    rmSync(captureFile, { force: true });
    const result = runControl(launcher, releaseDir, env, args);
    expect(result.status).toBe(64);
    expect(result.stderr).toContain("workspace-recover");
    expect(existsSync(captureFile)).toBe(false);
  }
});

test("message gives the daemon enough time to enqueue and reconcile a loaded send", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const env = { AIUR_FAKE_RPC_MODE: "ok", AIUR_FAKE_EPMD_REGISTERED: "1" };

  const result = runControl(launcher, releaseDir, env, ["message", "44", "binding decision"]);

  expect(result.status).toBe(0);
  expect(projectCall(readFileSync(captureFile, "utf8"))).toContain(
    'Aiur.AgentControlCLI.message("44", Base.decode64!("YmluZGluZyBkZWNpc2lvbg==")',
  );
  expect(readFileSync(captureFile, "utf8")).toContain("RPC_TIMEOUT:70");
});

test("message status accepts a positive request id", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const env = { AIUR_FAKE_RPC_MODE: "ok", AIUR_FAKE_EPMD_REGISTERED: "1" };

  const result = runControl(launcher, releaseDir, env, ["message", "--status", "17"]);

  expect(result.status).toBe(0);
  expect(projectCall(readFileSync(captureFile, "utf8"))).toMatch(/^Aiur\.AgentControlCLI\.message_status\(17[,)]/);
  expect(runControl(launcher, releaseDir, env, ["message", "--status", "0"]).status).toBe(64);
});

test("singular command lists, shows details, and routes relayed answers through the guarded API", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const env = { AIUR_FAKE_RPC_MODE: "ok", AIUR_FAKE_EPMD_REGISTERED: "1", AIUR_EXECUTOR_ID: "attended-executor" };

  expect(runControl(launcher, releaseDir, env, ["command"]).status).toBe(0);
  expect(readFileSync(captureFile, "utf8")).toContain("Aiur.AgentControlCLI.commands([filter: :open])");

  rmSync(captureFile, { force: true });
  expect(runControl(launcher, releaseDir, env, ["command", "dec_0123456789abcdef"]).status).toBe(0);
  expect(readFileSync(captureFile, "utf8")).toContain("filter: :all");
  expect(readFileSync(captureFile, "utf8")).toContain('decision_id: Base.decode64!("ZGVjXzAxMjM0NTY3ODlhYmNkZWY=")');

  rmSync(captureFile, { force: true });
  expect(runControl(launcher, releaseDir, env, ["command", "dec_0123456789abcdef", "--option", "keep", "--relayed", "--quote", "keep them"]).status).toBe(0);
  const expression = readFileSync(captureFile, "utf8");
  expect(expression).toContain("Aiur.AgentControlCLI.operator_relay_answer(");
  expect(expression).toContain("auto_current: true");
  expect(expression).toContain('relayed_by: Base.decode64!("YXR0ZW5kZWQtZXhlY3V0b3I=")');
  expect(expression).toContain('quote: Base.decode64!("a2VlcCB0aGVt")');
});

test("singular command direct answers require an interactive human operator", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const result = runControl(launcher, releaseDir, { AIUR_FAKE_RPC_MODE: "ok", AIUR_FAKE_EPMD_REGISTERED: "1" }, ["command", "dec_0123456789abcdef", "--option", "keep"]);

  expect(result.status).toBe(64);
  expect(result.stderr).toMatch(/human operator|interactive terminal/);
  expect(existsSync(captureFile)).toBe(false);
});

test("control rpc surfaces the real error when the node is up but the rpc fails", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const result = runControl(launcher, releaseDir, {
    AIUR_FAKE_RPC_MODE: "noconnection",
    AIUR_FAKE_EPMD_REGISTERED: "1",
  });

  expect(result.status).not.toBe(0);
  // The actual rpc stderr is shown, not masked.
  expect(result.stderr).toContain(":noconnection");
  // The live-node branch fires its own explanatory line...
  expect(result.stderr).toContain("node is running");
  // ...and the misleading "not running" hint is suppressed.
  expect(result.stderr).not.toContain("no running aiur node");
});

test("control rpc surfaces the real error when the node's epmd is unreachable", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const result = runControl(launcher, releaseDir, {
    AIUR_FAKE_RPC_MODE: "noconnection",
    AIUR_FAKE_EPMD_REGISTERED: "error",
  });

  expect(result.status).not.toBe(0);
  // Indeterminate node state must NOT be assumed "down": surfacing the real
  // error rather than the friendly hint is the regression guard against
  // re-masking a live node whose epmd we simply couldn't reach.
  expect(result.stderr).toContain(":noconnection");
  expect(result.stderr).toContain("could not query epmd to confirm node state");
  expect(result.stderr).not.toContain("no running aiur node");
});

test("control rpc keeps the friendly hint when the node is genuinely down", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const result = runControl(launcher, releaseDir, {
    AIUR_FAKE_RPC_MODE: "noconnection",
    AIUR_FAKE_EPMD_REGISTERED: "0",
  });

  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain(
    "error: aiur is not running. Start it with `aiurdev run` (or `aiurdev --bg`), then retry.",
  );
  // A down node gets the clean hint, not the cryptic transport error.
  expect(result.stderr).not.toContain(":noconnection");
});

test("github-cost keeps its ranked reader and options during deprecation", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const result = runControl(launcher, releaseDir, {
    AIUR_FAKE_RPC_MODE: "ok",
    AIUR_FAKE_EPMD_REGISTERED: "1",
  }, ["github-cost", "--budget", "core", "--format", "records", "--json"]);

  expect(result.status).toBe(0);
  expect(result.stderr.trim()).toBe("aiur: 'github-cost' is deprecated; use 'aiur usage github'");
  expect(readFileSync(captureFile, "utf8")).toContain(
    'RPC_EXPR:Aiur.AgentControlCLI.github_cost([budget: "core", format: :records, json: true])',
  );
});

test("help keeps the deprecated github-cost budget and format options visible", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const result = runControl(launcher, releaseDir, {}, ["--help"]);

  expect(result.status).toBe(0);
  expect(result.stdout).toContain(
    "aiur github-cost [--budget graphql|core|all] [--format auto|table|records] [--json]",
  );
});

test("github-cost reports a stopped daemon instead of falling back to an empty local meter", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const result = runControl(launcher, releaseDir, {
    AIUR_FAKE_RPC_MODE: "noconnection",
    AIUR_FAKE_EPMD_REGISTERED: "0",
  }, ["github-cost"]);

  expect(result.status).not.toBe(0);
  expect(result.stdout).toBe("");
  expect(result.stderr.trim()).toBe(
    "aiur: 'github-cost' is deprecated; use 'aiur usage github'\n" +
      "error: aiur is not running. Start it with `aiurdev run` (or `aiurdev --bg`), then retry.",
  );
  expect(readFileSync(captureFile, "utf8")).toContain(
    'RPC_EXPR:Aiur.AgentControlCLI.github_cost([budget: "graphql"])',
  );
});

test("accounts falls back to the offline reader after preparing the control identity", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const result = runControl(launcher, releaseDir, {
    AIUR_FAKE_RPC_MODE: "noconnection",
    AIUR_FAKE_EPMD_REGISTERED: "0",
  }, ["accounts", "kimi", "--json"]);

  expect(result.status).toBe(0);
  expect(result.stderr.trim()).toBe("aiur: 'accounts' is deprecated; use 'aiur usage'");
  const capture = readFileSync(captureFile, "utf8");
  expect(capture).toContain("ARGV_FILE:accounts\nkimi\n--json");
  expect(capture).not.toContain("RPC_EXPR:");
});

test("usage compatibility commands preserve readers and emit deprecations", () => {
  const cases = [
    { argv: ["accounts"], replacement: "aiur usage", expression: "Aiur.Usage.CLI.legacy_accounts(false, nil)" },
    { argv: ["accounts", "kimi", "--json"], replacement: "aiur usage", expression: 'Aiur.Usage.CLI.legacy_accounts(true, Base.decode64!("a2ltaQ=="))' },
    { argv: ["accounts", "--all", "kimi", "--json"], replacement: "aiur usage", expression: 'Aiur.Usage.CLI.legacy_accounts(true, Base.decode64!("a2ltaQ=="))' },
    { argv: ["github-cost", "--budget", "core", "--format", "records"], replacement: "aiur usage github", expression: 'Aiur.AgentControlCLI.github_cost([budget: "core", format: :records])' },
    { argv: ["github-usage", "--json"], replacement: "aiur usage github", expression: 'Aiur.AgentControlCLI.github_usage([json: true])' },
    { argv: ["ticket-usage", "42", "--json"], replacement: "aiur usage ticket", expression: 'Aiur.TicketUsageCLI.rpc(Base.decode64!("NDI="), json: true)' },
  ];

  for (const item of cases) {
    const { launcher, releaseDir } = setupControlRpc();
    const result = runControl(launcher, releaseDir, {
      AIUR_FAKE_RPC_MODE: "ok",
      AIUR_FAKE_EPMD_REGISTERED: "1",
    }, item.argv);

    expect(result.status).toBe(0);
    expect(result.stderr).toContain(`aiur: '${item.argv[0]}' is deprecated; use '${item.replacement}'`);
    expect(readFileSync(captureFile, "utf8")).toContain(`RPC_EXPR:${item.expression}`);
  }

  const { launcher, releaseDir } = setupControlRpc();
  rmSync(captureFile, { force: true });
  const filtered = runControl(launcher, releaseDir, {
    AIUR_FAKE_RPC_MODE: "ok",
    AIUR_FAKE_EPMD_REGISTERED: "1",
  }, ["github-cost", "--budget", "invalid"]);
  expect(filtered.status).toBe(64);
  expect(filtered.stderr).toContain("github-cost --budget accepts graphql, core or all");
  expect(existsSync(captureFile)).toBe(false);
});

test("todo reports a stopped daemon without leaking a GenServer stacktrace", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const result = runControl(
    launcher,
    releaseDir,
    {
      AIUR_FAKE_RPC_MODE: "noconnection",
      AIUR_FAKE_EPMD_REGISTERED: "0",
    },
    ["--todo", "123"],
  );

  expect(result.status).not.toBe(0);
  expect(result.stderr.trim()).toBe(
    "error: aiur is not running. Start it with `aiurdev run` (or `aiurdev --bg`), then retry.",
  );
  expect(result.stderr).not.toContain("GenServer");
});

test("control rpc propagates the control CLI exit code on a successful rpc", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const result = runControl(launcher, releaseDir, {
    AIUR_FAKE_RPC_MODE: "appfail",
    AIUR_FAKE_EPMD_REGISTERED: "1",
  });

  // Transport succeeded; the marker's application-level code (7) is the exit,
  // and none of the transport-failure messaging fires.
  expect(result.status).toBe(7);
  expect(result.stderr).not.toContain("no running aiur node");
  expect(result.stderr).not.toContain("rpc to");
});

test("set max-agents succeeds through the control rpc path", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const result = runControl(
    launcher,
    releaseDir,
    {
      AIUR_FAKE_RPC_MODE: "set_success",
      AIUR_FAKE_EPMD_REGISTERED: "1",
    },
    ["set", "max-agents", "3"],
  );

  expect(result.status).toBe(0);
  expect(result.stdout).toContain("aiur: max-agents set to 3 (2 active)");
  expect(result.stderr).toBe("");

  const capture = readFileSync(captureFile, "utf8");
  expect(capture).toContain("Aiur.AgentControlCLI.set_max_agents(3)");
});

test("set max-agents reports below-active caps as draining", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const result = runControl(
    launcher,
    releaseDir,
    {
      AIUR_FAKE_RPC_MODE: "set_draining",
      AIUR_FAKE_EPMD_REGISTERED: "1",
    },
    ["set", "max-agents", "1"],
  );

  expect(result.status).toBe(0);
  expect(result.stdout).toContain("aiur: max-agents set to 1 (2 active, draining)");
  expect(result.stderr).not.toContain("no running aiur node");
  expect(result.stderr).not.toContain("rpc to");
});

test("alerts supports needs-attention control rpc filter", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const result = runControl(
    launcher,
    releaseDir,
    {
      AIUR_FAKE_RPC_MODE: "ok",
      AIUR_FAKE_EPMD_REGISTERED: "1",
    },
    ["alerts", "--needs-attention"],
  );

  expect(result.status).toBe(0);

  const capture = readFileSync(captureFile, "utf8");
  expect(capture).toContain('Aiur.AgentControlCLI.alerts(argv: ["--needs-attention"])');
});

test("set max-agents rejects invalid values before rpc", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const result = runControl(
    launcher,
    releaseDir,
    {
      AIUR_FAKE_RPC_MODE: "set_success",
      AIUR_FAKE_EPMD_REGISTERED: "1",
    },
    ["set", "max-agents", "0"],
  );

  expect(result.status).toBe(64);
  expect(result.stderr).toContain("expects a positive integer");
  expect(existsSync(captureFile)).toBe(false);
});

test("control rpc reports output when the exit marker is missing", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const result = runControl(launcher, releaseDir, {
    AIUR_FAKE_RPC_MODE: "missing_marker",
    AIUR_FAKE_EPMD_REGISTERED: "1",
  });

  expect(result.status).toBe(1);
  expect(result.stdout).toContain("remote diagnostic");
  expect(result.stderr).toContain("returned no exit marker");
});

test("control rpc is not silent when the exit marker and output are missing", () => {
  const { launcher, releaseDir } = setupControlRpc();
  const result = runControl(launcher, releaseDir, {
    AIUR_FAKE_RPC_MODE: "missing_marker_empty",
    AIUR_FAKE_EPMD_REGISTERED: "1",
  });

  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain("returned no exit marker");
});

test("control rpc timeouts terminate stuck helpers and report an unknown outcome", () => {
  const { launcher, releaseDir } = setupControlRpc();

  for (const command of ["status", "agents", "pause"]) {
    const cleanup = path.join(root, `rpc-cleanup-${command}`);
    const started = Date.now();
    const result = runControl(
      launcher,
      releaseDir,
      {
        AIUR_FAKE_RPC_MODE: "hang",
        AIUR_FAKE_RPC_CLEANUP: cleanup,
        AIUR_CONTROL_RPC_TIMEOUT_SECONDS: "1",
      },
      command === "pause" ? ["pause", "--all"] : [command],
    );
    const elapsedMs = Date.now() - started;

    expect(result.status).toBe(124);
    expect(elapsedMs).toBeLessThan(5000);
    expect(result.stderr).toContain(`${command} to aiur-test@127.0.0.1 timed out after 1s`);
    expect(result.stderr).toContain("outcome is unknown; partial output was discarded");
    expect(readFileSync(cleanup, "utf8")).toContain("cleaned");
  }

  const capture = readFileSync(captureFile, "utf8");
  expect(capture).toContain("Aiur.AgentControlCLI.status()");
  expect(capture).toContain("Aiur.AgentControlCLI.agents()");
  expect(capture).toContain("Aiur.AgentControlCLI.pause(:all)");
}, 15000);

// The timeout budget must be a ceiling, never a floor. A watchdog that holds the
// caller's stdout keeps the pipe open for its whole sleep, so a capturing caller
// blocks past a reply that already arrived — the failure looks like a slow
// daemon and is invisible when output goes to a terminal instead of a pipe.
test("a fast control rpc reply returns immediately instead of waiting out the timeout budget", () => {
  const { launcher, releaseDir } = setupControlRpc();

  for (const command of ["status", "agents", "alerts"]) {
    const started = Date.now();
    // spawnSync captures stdout through a pipe and reads it to EOF, which is
    // exactly the caller shape the leaked watchdog descriptor stalls.
    const result = runControl(
      launcher,
      releaseDir,
      {
        AIUR_FAKE_RPC_MODE: "ok",
        AIUR_FAKE_EPMD_REGISTERED: "1",
        AIUR_CONTROL_RPC_TIMEOUT_SECONDS: "20",
      },
      [command],
    );
    const elapsedMs = Date.now() - started;

    expect(result.status).toBe(0);
    // Far below the 20s budget: any dependence on the budget fails here.
    expect(elapsedMs).toBeLessThan(5000);
  }
});

test("runControl bounds launcher time and captured output", () => {
  const flood = path.join(root, "launcher-flood");
  writeFileSync(flood, "#!/usr/bin/env node\nprocess.stdout.write('x'.repeat(256 * 1024));\n");
  chmodSync(flood, 0o755);
  expect(runControl(flood, root, {}, []).error?.code).toBe("ENOBUFS");

  const stall = path.join(root, "launcher-stall");
  writeFileSync(stall, "#!/bin/sh\nsleep 7\n");
  chmodSync(stall, 0o755);
  expect(runControl(stall, root, {}, []).error?.code).toBe("ETIMEDOUT");
});

// A cancelled watchdog must leave nothing behind. The `sleep` is a separate
// process from the subshell that spawned it, so signalling the subshell alone
// orphans a live sleeper that still holds every descriptor it inherited.
test("a cancelled timeout watchdog leaves no sleeping process behind", () => {
  const { launcher, releaseDir } = setupControlRpc();

  const before = sleeperPids();
  const result = runControl(
    launcher,
    releaseDir,
    {
      AIUR_FAKE_RPC_MODE: "ok",
      AIUR_FAKE_EPMD_REGISTERED: "1",
      AIUR_CONTROL_RPC_TIMEOUT_SECONDS: "37",
    },
    ["status"],
  );

  expect(result.status).toBe(0);
  const leaked = sleeperPids("37").filter((pid) => !before.includes(pid));
  expect(leaked).toEqual([]);
});

// PIDs of `sleep <seconds>` processes owned by this user; the distinctive budget
// used above keeps the match specific to the watchdog under test.
function sleeperPids(seconds = "37") {
  const ps = spawnSync("ps", ["-eo", "pid=,args="], { encoding: "utf8" });
  return (ps.stdout || "")
    .split("\n")
    .filter((line) => new RegExp(`\\bsleep ${seconds}\\b`).test(line))
    .map((line) => Number.parseInt(line.trim().split(/\s+/)[0], 10))
    .filter((pid) => Number.isInteger(pid));
}

test("control rpc timeouts reap descendants that escape the wrapper process group", () => {
  if (spawnSync("which", ["setsid"], { encoding: "utf8" }).status !== 0) return;

  const { launcher, releaseDir } = setupControlRpc();
  const childFile = path.join(root, "rpc-child-pid");
  const result = runControl(launcher, releaseDir, {
    AIUR_FAKE_RPC_MODE: "hang_descendant",
    AIUR_FAKE_RPC_CHILD: childFile,
    AIUR_CONTROL_RPC_TIMEOUT_SECONDS: "1",
  });

  expect(result.status).toBe(124);
  const childPid = Number.parseInt(readFileSync(childFile, "utf8"), 10);
  expect(() => process.kill(childPid, 0)).toThrow();
});
