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
cmd_stop() { rm -f "$TMPDIR/running"; }
prepare_restart_handoff() { AIUR_RESTART_HANDOFF_ID=handoff-test; }
report_restart_handoff() { return 124; }
run_control_rpc() { return 124; }
dispatch_run() {
  if [ -f "$AIUR_RELEASE_DIR/candidate" ]; then
    if [ "$AIUR_RESTART_HANDOFF_ID" = handoff-test ]; then
      echo candidate >"$TMPDIR/running"
      (
        for ignored in 1 2 3 4 5 6 7 8 9 10; do
          if [ -e "$AIUR_RESTART_STARTUP_CAPTURE.retire-watchdog" ]; then
            touch "$TMPDIR/watchdog-finished"
            break
          fi
          sleep 0.05
        done
      ) >/dev/null 2>&1 &
      record_restart_watchdog "$!"
      return 0
    fi
    if [ ! -f "$TMPDIR/watchdog-finished" ]; then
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
      env: { HOME: root, TMPDIR: root, PATH: process.env.PATH },
    });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toContain("rolled back to previous-sha: new release failed with plain boot failed");
    expect(readFileSync(path.join(root, "running"), "utf8").trim()).toBe("previous");
    const alerts = readFileSync(path.join(root, "alerts"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(alerts.map((alert) => alert.name)).toEqual(["system.restart.rollback", "system.restart.handoff_fallback"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
