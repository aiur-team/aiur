import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const engine = fileURLToPath(new URL("../libexec/aiur-engine.sh", import.meta.url));

test("plain fallback rolls back when the staged release fails to boot without handoff", () => {
  const root = mkdtempSync(path.join(tmpdir(), "aiur-handoff-fallback-"));
  const release = path.join(root, "release");
  try {
    mkdirSync(path.join(release, "bin"), { recursive: true });
    writeFileSync(path.join(release, "bin/aiur"), "#!/bin/bash\n", { mode: 0o755 });
    writeFileSync(path.join(release, "AIUR_BUILD_STAMP"), "source_sha=previous-sha\n");

    const script = String.raw`
source "$1"
export AIUR_BG_STATE_DIR="$TMPDIR/state" AIUR_RELEASE_DIR="$2"
AIUR_RESTART_BUILD_CMD='touch "$AIUR_RELEASE_DIR/candidate"'
AIUR_RESTART_START_ATTEMPTS=1
resolve_release() { :; }
cmd_stop() {
  if [ -e "${"$"}{AIUR_RESTART_STARTUP_CAPTURE:-none}.watchdog" ]; then
    touch "$TMPDIR/watchdog-raced-stop"
  fi
  rm -f "$TMPDIR/running"
}
pgrep() { [ -e "$TMPDIR/running" ]; }
reap_aiur_agents() { touch "$TMPDIR/watchdog-raced-stop"; }
prepare_restart_handoff() { AIUR_RESTART_HANDOFF_ID=handoff-test; }
report_restart_handoff() { return 124; }
run_control_rpc() { return 124; }
dispatch_run() {
  if [ -f "$AIUR_RELEASE_DIR/candidate" ]; then
    if [ "$AIUR_RESTART_HANDOFF_ID" = handoff-test ]; then
      echo candidate >"$TMPDIR/running"
      local socket="" session=handoff-fallback crash_dump_baseline_file="" supervisor_file=""
      local AIUR_RELEASE_NODE="aiur-handoff-fallback@127.0.0.1"
      local AIUR_AGENT_TMPFILE="$TMPDIR/agents" AIUR_WORKSPACE_ROOT_FILE="" AIUR_ALERT_LEDGER_PATH_FILE=""
      run_session_arm_background_watchdog
      return 0
    fi
    if [ -e "$TMPDIR/watchdog-raced-stop" ]; then
      echo 'plain boot raced the old watchdog' >"$AIUR_RESTART_STARTUP_CAPTURE"
      return 1
    fi
    echo 'plain boot failed' >"$AIUR_RESTART_STARTUP_CAPTURE"
    return 1
  fi
  test -z "$AIUR_RESTART_HANDOFF_ID" || return 1
  test "$AIUR_RESTART_WITHOUT_HANDOFF" = 1 || return 1
  echo previous >"$TMPDIR/running"
  printf '%s\n' "$TMPDIR/alerts" >"$AIUR_RESTART_ALERT_PATH_CAPTURE"
}
cmd_restart --keep-agents
`;
    const result = spawnSync("bash", ["-c", script, "restart-test", engine, release], {
      encoding: "utf8",
      timeout: 7000,
      env: { HOME: root, TMPDIR: root, PATH: process.env.PATH },
    });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toContain("rolled back to previous-sha: new release failed with plain boot failed");
    expect(readFileSync(path.join(root, "running"), "utf8").trim()).toBe("previous");
    const alerts = readFileSync(path.join(root, "alerts"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(alerts.map((alert) => alert.name)).toEqual(["system.restart.rollback", "system.restart.handoff_fallback"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

function runBlockedPreflight(extraArg) {
  const root = mkdtempSync(path.join(tmpdir(), "aiur-preflight-"));
  try {
    const script = String.raw`
source "$1"
export AIUR_BG_STATE_DIR="$TMPDIR/state" AIUR_RESTART_PREFLIGHT_BACKOFF_SECONDS=0
export AIUR_CONTROL_RPC_TIMEOUT_SECONDS=7
restart_daemon_confirmed_down() { return 1; }
run_control_rpc() { echo "rpc timeout=$AIUR_CONTROL_RPC_TIMEOUT_SECONDS" >>"$TMPDIR/rpc"; return 124; }
cmd_stop() { touch "$TMPDIR/stopped"; }
restart_without_handoff() { touch "$TMPDIR/fell-back"; exit 0; }
cmd_restart --no-build --keep-agents $2
`;
    const result = spawnSync("bash", ["-c", script, "restart-test", engine, extraArg], {
      encoding: "utf8",
      timeout: 15000,
      env: { HOME: root, TMPDIR: root, PATH: process.env.PATH },
    });
    const exists = (f) => spawnSync("test", ["-e", path.join(root, f)]).status === 0;
    const rpc = exists("rpc") ? readFileSync(path.join(root, "rpc"), "utf8").trim().split("\n") : [];
    return { result, rpc, stopped: exists("stopped"), fellBack: exists("fell-back") };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("keep-agents refuses after retries when the preflight RPC stays blocked", () => {
  const { result, rpc, stopped, fellBack } = runBlockedPreflight("");
  expect(result.status).not.toBe(0);
  expect(rpc).toEqual(["rpc timeout=7", "rpc timeout=7", "rpc timeout=7"]);
  expect(result.stderr).toContain("restart --keep-agents refused (handoff_preflight_rpc_failed)");
  expect(stopped).toBe(false);
  expect(fellBack).toBe(false);
});

test("--allow-plain-fallback keeps the plain restart after a blocked preflight", () => {
  const { result, rpc, fellBack } = runBlockedPreflight("--allow-plain-fallback");
  expect(result.status, result.stderr).toBe(0);
  expect(rpc.length).toBe(3);
  expect(fellBack).toBe(true);
});
