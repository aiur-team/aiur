import { test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, chmodSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const engine = fileURLToPath(new URL("../libexec/aiur-engine.sh", import.meta.url));

test("restart boots the saved release after a failed refresh and retains the handoff", () => {
  const root = mkdtempSync(path.join(tmpdir(), "aiur-restart-rollback-"));
  const previous = path.join(root, "release");
  const ledger = path.join(root, "alert-ledger.jsonl");
  const failedLedgerPathFile = path.join(root, "failed-ledger-path");
  const rollbackLedgerPathFile = path.join(root, "rollback-ledger-path");
  const events = path.join(root, "events");
  mkdirSync(path.join(previous, "bin"), { recursive: true });
  mkdirSync(path.join(previous, "lib", "aiur", "priv"), { recursive: true });
  writeFileSync(path.join(previous, "AIUR_BUILD_STAMP"), "source_sha=previous-sha\n");
  writeFileSync(path.join(previous, "bin", "aiur"), "#!/bin/sh\n");
  writeFileSync(path.join(previous, "lib", "aiur", "priv", "agent_relay.py"), "# previous release asset\n");
  chmodSync(path.join(previous, "bin", "aiur"), 0o755);
  writeFileSync(failedLedgerPathFile, "");
  writeFileSync(rollbackLedgerPathFile, `${ledger}\n`);
  writeFileSync(ledger, "");
  const script = String.raw`
source "$1"
AIUR_RELEASE_DIR="$2"
AIUR_BG_STATE_DIR="$TMPDIR/state"
export AIUR_RELEASE_DIR AIUR_BG_STATE_DIR
AIUR_RESTART_BUILD_CMD='touch "$AIUR_RELEASE_DIR/new-release"'
AIUR_RESTART_HANDOFF_ID=''
prepare_restart_handoff() { AIUR_RESTART_HANDOFF_ID='handoff-123'; export AIUR_RESTART_HANDOFF_ID; }
cmd_stop() { :; }
resolve_release() { :; }
probe_control_liveness() { printf down; }
run_control_rpc() { printf 'handoff adopted'; }
TEST_EVENTS="$3"
TEST_BOOT_CAPTURE="$TMPDIR/boot.out.log"
TEST_LEDGER="$TMPDIR/alert-ledger.jsonl"
TEST_FAILED_LEDGER_PATH_FILE="$4"
TEST_ROLLBACK_LEDGER_PATH_FILE="$5"
TEST_CANONICAL_RELEASE="$2"
report_restart_handoff() { printf 'reported:%s\n' "$AIUR_RESTART_HANDOFF_ID" >>"$TEST_EVENTS"; }
AIUR_RESTART_START_ATTEMPTS=1
AIUR_RESTART_RETRY_DELAY_SECONDS=0
dispatch_run() {
  printf '%s|%s|%s\n' "$AIUR_RELEASE_DIR" "$*" "$AIUR_RESTART_HANDOFF_ID" >>"$TEST_EVENTS"
  if [ ! -e "$TEST_CANONICAL_RELEASE/new-release" ]; then
    printf '%s\n' "$TEST_LEDGER" >"$TEST_ROLLBACK_LEDGER_PATH_FILE"
    preserve_restart_failure_artifacts "$TEST_BOOT_CAPTURE" "$TEST_ROLLBACK_LEDGER_PATH_FILE"
    return 0
  fi
  echo 'new release panic: missing module' >"$TEST_BOOT_CAPTURE"
  preserve_restart_failure_artifacts "$TEST_BOOT_CAPTURE" "$TEST_FAILED_LEDGER_PATH_FILE"
  exit 1
}
cmd_restart --keep-agents
`;
  const result = spawnSync("bash", ["-c", script, "restart-test", engine, previous, events, failedLedgerPathFile, rollbackLedgerPathFile], {
    encoding: "utf8",
    env: { ...process.env, TMPDIR: root },
  });

  try {
    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toContain("rolled back to previous-sha: new release failed with new release panic: missing module");
    const starts = readFileSync(events, "utf8").trim().split("\n");
    expect(starts).toHaveLength(3);
    expect(starts[0]).toContain("handoff-123");
    expect(starts[0]).toContain("--bg");
    expect(starts[0]).not.toContain("aiur-previous-release.");
    expect(starts[1]).toContain("handoff-123");
    expect(starts[1]).toContain("--bg");
    expect(starts[1]).toContain(`${previous}|`);
    expect(starts[1]).not.toContain("aiur-previous-release.");
    expect(starts[2]).toBe("reported:handoff-123");
    expect(readFileSync(path.join(previous, "lib", "aiur", "priv", "agent_relay.py"), "utf8")).toContain("previous release asset");
    expect(readFileSync(path.join(previous, "AIUR_BUILD_STAMP"), "utf8")).toContain("source_sha=previous-sha");
    expect(readdirSync(root).filter((name) => name.startsWith(".aiur-"))).toEqual([]);
    expect(() => readFileSync(path.join(previous, "new-release"), "utf8")).toThrow();
    const alert = readFileSync(ledger, "utf8");
    expect(alert).toContain('"severity":"critical"');
    expect(alert).toContain('"name":"system.restart.rollback"');
    expect(alert).toContain("previous-sha");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("run_session preserves boot output and alert path before deleting startup tempfiles", () => {
  const root = mkdtempSync(path.join(tmpdir(), "aiur-restart-capture-"));
  const sourceCapture = path.join(root, "startup.capture");
  const sourceLedgerPath = path.join(root, "alert-ledger-path");
  const preservedCapture = path.join(root, "restart.capture");
  const preservedLedgerPath = path.join(root, "restart.alert-path");
  const logs = path.join(root, "logs");
  const config = path.join(root, "tmux.conf");
  const tmuxDir = path.join(root, "bin");
  mkdirSync(tmuxDir);
  writeFileSync(config, "");
  writeFileSync(sourceLedgerPath, `${path.join(logs, "alerts.ndjson")}\n`);
  writeFileSync(path.join(tmuxDir, "tmux"), "#!/bin/sh\nexit 1\n");
  chmodSync(path.join(tmuxDir, "tmux"), 0o755);

  const script = String.raw`
source "$1"
AIUR_BG_STATE_DIR="$TMPDIR/state"
AIUR_ALERT_LEDGER_PATH_FILE="$2"
AIUR_RESTART_STARTUP_CAPTURE="$3"
AIUR_RESTART_ALERT_PATH_CAPTURE="$4"
AIUR_TMUX_CONF="$5"
AIUR_RELEASE_NODE='aiur-test@127.0.0.1'
AIUR_SESSION_PREFIX='aiur-test'
AIUR_AGENT_TMPFILE="$TMPDIR/agents"
export AIUR_BG_STATE_DIR AIUR_ALERT_LEDGER_PATH_FILE AIUR_RESTART_STARTUP_CAPTURE AIUR_RESTART_ALERT_PATH_CAPTURE AIUR_TMUX_CONF AIUR_RELEASE_NODE AIUR_SESSION_PREFIX AIUR_AGENT_TMPFILE
TEST_SOURCE_CAPTURE="$6"
resolve_release() { :; }
aiur_resolve_identity() { :; }
prepare_distribution() { :; }
aiur_launch_lock_path() { printf '%s/launch.lock' "$TMPDIR"; }
acquire_aiur_launch_lock() { return 0; }
release_aiur_launch_lock() { :; }
run_session_prepare_env() { startup_capture="$TEST_SOURCE_CAPTURE"; launch_tempfiles=("$startup_capture" "$AIUR_ALERT_LEDGER_PATH_FILE"); }
run_session_write_pane_launcher() { :; }
run_session_reclaim_stale_nodes() { :; }
sweep_stale_tmp_artifacts() { :; }
sweep_orphan_test_private_dirs() { :; }
run_session_start_tmux() { printf 'new release panic: missing module\n' >"$startup_capture"; }
wait_for_session_startup() { return 1; }
print_config_status() { :; }
record_new_crash_dump_alert() { :; }
reap_aiur_agents() { :; }
kill_beams_matching() { :; }
run_session background
`;
  const result = spawnSync("bash", ["-c", script, "capture-test", engine, sourceLedgerPath, preservedCapture, preservedLedgerPath, config, sourceCapture], {
    encoding: "utf8",
    env: { TMPDIR: root, HOME: root, USER: "restart-test", PATH: `${tmuxDir}:${process.env.PATH}` },
  });

  try {
    expect(result.status).toBe(1);
    expect(readFileSync(preservedCapture, "utf8")).toContain("new release panic: missing module");
    expect(readFileSync(preservedLedgerPath, "utf8")).toBe(`${path.join(logs, "alerts.ndjson")}\n`);
    expect(() => readFileSync(sourceCapture, "utf8")).toThrow();
    expect(() => readFileSync(sourceLedgerPath, "utf8")).toThrow();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("run_session preserves the alert path handed off by a successful daemon", () => {
  const root = mkdtempSync(path.join(tmpdir(), "aiur-restart-success-path-"));
  const ledger = path.join(root, "alerts.ndjson");
  const ledgerPathFile = path.join(root, "alert-ledger-path");
  const preservedLedgerPath = path.join(root, "restart.alert-path");
  const capture = path.join(root, "startup.capture");
  const config = path.join(root, "tmux.conf");
  const tmuxDir = path.join(root, "bin");
  mkdirSync(tmuxDir);
  writeFileSync(config, "");
  writeFileSync(ledgerPathFile, "");
  writeFileSync(path.join(tmuxDir, "tmux"), "#!/bin/sh\nexit 1\n");
  chmodSync(path.join(tmuxDir, "tmux"), 0o755);

  const script = String.raw`
source "$1"
AIUR_BG_STATE_DIR="$TMPDIR/state"
AIUR_SESSION_PREFIX='aiur-test'
AIUR_AGENT_TMPFILE="$TMPDIR/agents"
AIUR_RESTART_ALERT_PATH_CAPTURE="$2"
AIUR_TMUX_CONF="$3"
AIUR_RELEASE_NODE='aiur-test@127.0.0.1'
TEST_LEDGER="$4"
TEST_LEDGER_PATH_FILE="$5"
TEST_CAPTURE="$6"
export AIUR_BG_STATE_DIR AIUR_SESSION_PREFIX AIUR_AGENT_TMPFILE AIUR_RESTART_ALERT_PATH_CAPTURE AIUR_TMUX_CONF AIUR_RELEASE_NODE
resolve_release() { release_dir="$TMPDIR/release"; mkdir -p "$release_dir"; }
aiur_resolve_identity() { :; }
prepare_distribution() { :; }
resolve_tmux_conf() { printf '%s' "$AIUR_TMUX_CONF"; }
aiur_launch_lock_path() { printf '%s/launch.lock' "$TMPDIR"; }
acquire_aiur_launch_lock() { return 0; }
release_aiur_launch_lock() { :; }
run_session_prepare_env() {
  startup_capture="$TEST_CAPTURE"
  supervisor_file="$TMPDIR/supervisor"
  AIUR_ALERT_LEDGER_PATH_FILE="$TEST_LEDGER_PATH_FILE"
  launch_tempfiles=("$startup_capture" "$AIUR_ALERT_LEDGER_PATH_FILE")
}
run_session_write_pane_launcher() { :; }
run_session_reclaim_stale_nodes() { :; }
sweep_stale_tmp_artifacts() { :; }
sweep_orphan_test_private_dirs() { :; }
run_session_start_tmux() { printf '%s\n' "$TEST_LEDGER" >"$AIUR_ALERT_LEDGER_PATH_FILE"; }
wait_for_session_startup() { return 0; }
write_aiur_instance_record() { :; }
print_config_status() { :; }
print_dashboard_status() { :; }
maybe_surface_upgrade_notice() { :; }
run_session_arm_background_watchdog() { :; }
run_session background
`;
  const result = spawnSync("bash", ["-c", script, "success-path-test", engine, preservedLedgerPath, config, ledger, ledgerPathFile, capture], {
    encoding: "utf8",
    env: { TMPDIR: root, HOME: root, USER: "restart-test", PATH: `${tmuxDir}:${process.env.PATH}` },
  });

  try {
    expect(result.status).toBe(0);
    expect(readFileSync(preservedLedgerPath, "utf8")).toBe(`${ledger}\n`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("restart removes the saved release when stop fails before startup", () => {
  const root = mkdtempSync(path.join(tmpdir(), "aiur-restart-stop-cleanup-"));
  const release = path.join(root, "release");
  mkdirSync(path.join(release, "bin"), { recursive: true });
  writeFileSync(path.join(release, "AIUR_BUILD_STAMP"), "source_sha=previous-sha\n");
  writeFileSync(path.join(release, "bin", "aiur"), "#!/bin/sh\n");
  chmodSync(path.join(release, "bin", "aiur"), 0o755);

  const script = String.raw`
source "$1"
AIUR_RELEASE_DIR="$2"
AIUR_RESTART_BUILD_CMD=':'
export AIUR_RELEASE_DIR
cmd_stop() { return 9; }
cmd_restart
`;
  const result = spawnSync("bash", ["-c", script, "restart-test", engine, release], {
    encoding: "utf8",
    env: { ...process.env, TMPDIR: root },
  });

  try {
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("restart aborted: stop failed (exit 9)");
    expect(readdirSync(root)).toEqual(["release"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("two failed staged builds leave the daemon and release intact and report one repair issue", () => {
  const root = mkdtempSync(path.join(tmpdir(), "aiur-restart-build-failure-"));
  const release = path.join(root, "release");
  const stamp = path.join(release, "AIUR_BUILD_STAMP");
  const init = spawnSync("git", ["init", "-q", root]);
  expect(init.status).toBe(0);
  mkdirSync(path.join(release, "bin"), { recursive: true });
  writeFileSync(stamp, "source_sha=working\n");
  writeFileSync(path.join(release, "bin", "aiur"), "#!/bin/sh\n", { mode: 0o755 });
  for (const args of [
    ["-c", "user.email=test@example.test", "-c", "user.name=Test", "commit", "--allow-empty", "-qm", "Failing revision"],
    ["remote", "add", "origin", "https://github.com/example/aiur.git"],
  ]) {
    expect(spawnSync("git", ["-C", root, ...args]).status).toBe(0);
  }
  const sha = spawnSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim();

  const script = String.raw`
source "$1"
export AIUR_RELEASE_DIR="$2" AIUR_RESTART_REPO_ROOT="$TMPDIR"
export GITHUB_TOKEN='build-test.[*]&'
export AIUR_RESTART_BUILD_CMD='rm -rf "$AIUR_RELEASE_DIR"; for ((line=1; line<=55; line++)); do printf "build line %02d\n" "$line"; done; printf "compiler failed with %s\n" "$GITHUB_TOKEN" >&2; exit 23'
cmd_stop() { touch "$TMPDIR/daemon-stopped"; }
dispatch_run() { touch "$TMPDIR/daemon-started"; }
capture_repair_write() {
  local capture="$1" arg
  shift
  for arg in "$@"; do
    case "$arg" in
      body=@*)
        printf '%s\n' "$*" >>"$capture"
        cat "${'${arg#body=@}'}" >>"$capture"
        return $? ;;
    esac
  done
  return 92
}
timeout() {
  [ "$1" = 30 ] && [ "$2" = gh ] || return 93
  shift
  AIUR_TEST_TIMED_GH=yes "$@"
}
gh() {
  [ "$AIUR_TEST_TIMED_GH" = yes ] || return 94
  [ "$1" = api ] && [ "$2" = --hostname ] && [ "$3" = github.com ] || return 90
  case "$4" in
    'repos/example/aiur/labels/release-fix'|'repos/example/aiur/labels/agent:todo'|'repos/example/aiur/labels/complexity:2') return 0 ;;
    'repos/example/aiur/labels/priority:1') return 1 ;;
    'repos/example/aiur/labels') printf '%s\n' "$*" >"$TMPDIR/created-label" ;;
    'repos/example/aiur/issues?state=all&labels=release-fix&per_page=100')
      if [ -f "$TMPDIR/issue" ]; then printf '42\n'; fi ;;
    'repos/example/aiur/issues')
      capture_repair_write "$TMPDIR/issue" "$@" || return
      printf 'https://github.com/example/aiur/issues/42\n' ;;
    'repos/example/aiur/issues/42/comments')
      capture_repair_write "$TMPDIR/comments" "$@" || return
      printf 'https://github.com/example/aiur/issues/42#issuecomment-1\n' ;;
    *) return 91 ;;
  esac
}
cmd_restart
`;

  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = spawnSync("bash", ["-c", script, "restart-test", engine, release], {
        encoding: "utf8",
        env: { ...process.env, TMPDIR: root },
      });
      expect(result.status).toBe(23);
      expect(result.stderr).toContain("compiler failed");
      expect(readdirSync(root)).not.toContain("daemon-stopped");
      expect(readdirSync(root)).not.toContain("daemon-started");
      expect(readFileSync(stamp, "utf8")).toBe("source_sha=working\n");
    }
    const issue = readFileSync(path.join(root, "issue"), "utf8").trim();
    const comments = readFileSync(path.join(root, "comments"), "utf8").trim();
    expect(issue).toContain(`Restart build failed for ${sha}`);
    expect(issue).toContain("rebuild_failed_exit_23");
    expect(comments).toContain("rebuild_failed_exit_23");
    for (const label of ["release-fix", "agent:todo", "priority:1", "complexity:2"]) {
      expect(issue).toContain(`labels[]=${label}`);
    }
    expect(readFileSync(path.join(root, "created-label"), "utf8")).toContain("name=priority:1");
    for (const body of [issue, comments]) {
      expect(body).toContain("Last 50 lines of build output:");
      expect(body).not.toContain("build line 06");
      expect(body).toContain("    build line 07");
      expect(body).toContain("    compiler failed with [redacted]");
      expect(body).not.toContain("build-test.[*]&");
      expect(body.match(/^    /gm)).toHaveLength(50);
    }
    expect(issue.match(/title=/g)).toHaveLength(1);
    expect(comments.match(/body=/g)).toHaveLength(1);
    expect(readdirSync(root).filter((name) => name.startsWith(".aiur-"))).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("restart refuses low disk space before creating a staging directory", () => {
  const root = mkdtempSync(path.join(tmpdir(), "aiur-restart-space-"));
  const release = path.join(root, "release");
  mkdirSync(release);
  const script = String.raw`
source "$1"
export AIUR_RELEASE_DIR="$2"
export AIUR_RESTART_BUILD_CMD='touch "$TMPDIR/build-started"'
du() { [ "$*" = "-sk $AIUR_RELEASE_DIR/." ] && printf '100\t%s\n' "$AIUR_RELEASE_DIR"; }
df() {
  [ "$*" = "-Pk $TMPDIR" ] || return 90
  printf 'Filesystem 1024-blocks Used Available Capacity Mounted on\n'
  printf 'fixture 1000 701 299 71%% %s\n' "$TMPDIR"
}
mktemp() { touch "$TMPDIR/mktemp-called"; return 91; }
cmd_stop() { touch "$TMPDIR/daemon-stopped"; }
cmd_restart
`;

  try {
    const result = spawnSync("bash", ["-c", script, "restart-test", engine, release], {
      encoding: "utf8",
      env: { ...process.env, TMPDIR: root },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("299 KiB available, 300 KiB required");
    expect(readdirSync(root)).toEqual(["release"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("restart reports the live build lock holder and its age", () => {
  const root = mkdtempSync(path.join(tmpdir(), "aiur-restart-lock-"));
  const lock = path.join(root, ".aiur-restart-build.lock");
  mkdirSync(lock);
  writeFileSync(path.join(lock, "owner"), `${process.pid}\n`);
  const old = new Date(Date.now() - 60_000);
  utimesSync(lock, old, old);
  const script = String.raw`
source "$1"
export AIUR_RELEASE_DIR="$TMPDIR/release" AIUR_LAUNCH_LOCK_TICKS=1
lock_restart_build
`;

  try {
    const result = spawnSync("bash", ["-c", script, "restart-test", engine], {
      encoding: "utf8",
      env: { ...process.env, TMPDIR: root },
    });
    expect(result.status).toBe(1);
    const age = result.stderr.match(new RegExp(`holder PID ${process.pid}, lock age (\\d+)s`));
    expect(Number(age?.[1])).toBeGreaterThanOrEqual(60);
    expect(readFileSync(path.join(lock, "owner"), "utf8")).toBe(`${process.pid}\n`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

const readinessRestart = String.raw`
source "$1"
AIUR_RELEASE_DIR="$TMPDIR/release"
AIUR_BG_STATE_DIR="$TMPDIR/state"
AIUR_RESTART_START_ATTEMPTS=1
AIUR_NODE_GRACE_TICKS=30
[ "$TEST_MODE" != stalled ] || AIUR_NODE_GRACE_TICKS=10
export TEST_RESTART_PID="$$"
prepare_restart_handoff() { export AIUR_RESTART_HANDOFF_ID=handoff-test; }
cmd_stop() {
  printf 'stop:%s\n' "${"$"}{AIUR_RESTART_HANDOFF_ID:-plain}" >>"$TMPDIR/lifecycle"
  rm -f "$TMPDIR/running"
}
tmux() { return 0; }
dispatch_run() {
  local release_bin="$TMPDIR/rpc"
  if [ "$TEST_MODE" = failed-handoff-boot ] && [ "${"$"}{AIUR_RESTART_WITHOUT_HANDOFF:-0}" = 0 ]; then
    return 1
  fi
  wait_for_session_startup tmux socket conf session /dev/null 1 || return
  printf 'start:%s\n' "${"$"}{AIUR_RESTART_HANDOFF_ID:-plain}" >>"$TMPDIR/lifecycle"
  printf '%s\n' "${"$"}{AIUR_RESTART_WITHOUT_HANDOFF:-0}" >"$TMPDIR/running"
  printf '%s\n' "$TMPDIR/alerts" >"$AIUR_RESTART_ALERT_PATH_CAPTURE"
}
run_control_rpc() {
  if [ "$TEST_MODE" = missing-report ]; then
    echo 'handoff report timed out' >&2
    return 124
  fi
  echo 'HANDOFF handoff-test adopted=1 fallback=0'
}
cmd_restart --keep-agents --no-build
`;

function restartWithReadiness(mode, releaseRpc) {
  const root = mkdtempSync(path.join(tmpdir(), "aiur-restart-readiness-"));
  try {
    writeFileSync(path.join(root, "rpc"), "#!/bin/bash\n" + releaseRpc + "\n", { mode: 0o755 });
    const bashArgs = ["bash", "-c", readinessRestart, "restart-test", engine];
    const command = mode === "signal" ? ["setsid", ...bashArgs] : bashArgs;
    const result = spawnSync(command[0], command.slice(1), {
      encoding: "utf8",
      env: { HOME: root, TMPDIR: root, PATH: process.env.PATH, TEST_MODE: mode, AIUR_CONTROL_RPC_TIMEOUT_SECONDS: "10" },
      timeout: 8000,
    });
    const rpcScratch = readdirSync(root).filter((name) => name.startsWith("aiur-control-rpc-"));
    const read = (file) => existsSync(file) ? readFileSync(file, "utf8").trim() : "";
    return { ...result, rpcScratch, running: read(path.join(root, "running")), alerts: read(path.join(root, "alerts")), lifecycle: read(path.join(root, "lifecycle")).split("\n") };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("keep-agents restart returns after readiness even if an RPC descendant retains stdout", () => {
  const result = restartWithReadiness("healthy", "sleep 5 &\necho __AIUR_CONTROL_READY__");
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain("HANDOFF handoff-test adopted=1");
});

test("keep-agents restart exits nonzero when the readiness RPC exceeds the boot budget", () => {
  const result = restartWithReadiness("stalled", "exec sleep 5");
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(1);
  expect(result.stderr).toContain("control plane at unknown did not become ready within 1s");
});

test.each([
  ["missing-report", ["stop:handoff-test", "start:handoff-test", "stop:plain", "start:plain"], "handoff_outcome_unavailable"],
  ["failed-handoff-boot", ["stop:handoff-test", "stop:plain", "start:plain"], "handoff_startup_failed"],
])("keep-agents restarts plainly after %s", (mode, lifecycle, reason) => {
  const result = restartWithReadiness(mode, "echo __AIUR_CONTROL_READY__");
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(0);
  expect(result.lifecycle).toEqual(lifecycle);
  expect(result.running).toBe("1");
  expect(result.stderr).toContain("falling back to a plain restart");
  expect(result.alerts.split("\n").map((line) => JSON.parse(line))).toEqual([expect.objectContaining({ name: "system.restart.handoff_fallback", reason, needs_attention: true })]);
});

test.skipIf(process.platform !== "linux")("keep-agents restart finishes readiness after a deferred group signal", () => {
  const result = restartWithReadiness("signal", String.raw`
if [ ! -f "$TMPDIR/interrupted" ]; then
  touch "$TMPDIR/interrupted"
  kill -TERM -- "-$TEST_RESTART_PID"
fi
echo __AIUR_CONTROL_READY__
`);
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(143);
  expect(result.stdout).toContain("HANDOFF handoff-test adopted=1");
  expect(result.rpcScratch).toEqual([]);
});
