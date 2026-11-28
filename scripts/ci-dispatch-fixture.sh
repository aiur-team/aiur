#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
repo_root="$(dirname "$script_dir")"
src_root="$repo_root/src"
tmp_root="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/aiur-dispatch-fixture-${GITHUB_RUN_ID:-local}-$$"
release_root="$tmp_root/release"
mkdir -p "$tmp_root"
trap 'rm -rf "$tmp_root"' EXIT

cd "$src_root"
mix release --overwrite --path "$release_root" >/dev/null

for identity_mode in single_account separate_account; do
  config_file="$tmp_root/config-$identity_mode.yaml"
  log_file="$tmp_root/daemon-$identity_mode.log"
  report_file="$tmp_root/report-$identity_mode.log"
  cat >"$config_file" <<YAML
tracker:
  kind: github
  base_branch: main
  active_states: [todo, in-progress, rework, merging]
  terminal_states: [done, closed, cancelled, canceled]
  github:
    repo: aiur-team/aiur
    identity_mode: $identity_mode
    label_prefix: agent
polling:
  interval_seconds: 1
  intervals:
    dispatch: 1
instance:
  id: ci-dispatch-$identity_mode
workspace:
  root: $tmp_root/workspaces
server:
  host: 127.0.0.1
  port: 0
hooks:
  after_create: git clone "$repo_root" . && git checkout -b "ci-fixture-$identity_mode"
agent:
  priority: [codex]
  max_concurrent_agents: 3
  codex:
    command: sleep 30
YAML
  mkdir -p "$tmp_root/workspaces"

  export AIUR_CI_DISPATCH_STATE_DIR="$tmp_root/state-$identity_mode"
  export AIUR_CI_DISPATCH_REPORT="$report_file"
  export AIUR_STATE_PERSISTENT=1
  export AIUR_GITHUB_ALLOW_PAT=1
  export GITHUB_TOKEN=fixture-token-not-used
  export AIUR_SECRET_KEY_BASE="$(printf 'a%.0s' {1..64})"
  export AIUR_BG_STATE_DIR="$tmp_root/aiur-state-$identity_mode"
  export AIUR_LOGS_ROOT="$tmp_root/logs-$identity_mode"
  export AIUR_UPGRADE_CHECK_DISABLED=1
  export AIUR_LOG_FILE="$log_file"

  timeout 240s "$release_root/bin/aiur" eval "Aiur.CiDispatchBoot.run(\"$config_file\", \"$identity_mode\", \"$report_file\")" >"$log_file" 2>&1 || {
    cat "$log_file"
    echo "release daemon fixture failed for identity_mode=$identity_mode" >&2
    exit 1
  }

  completed=0
  if grep -Eq 'CI fixture completed dispatch poll count=([3-9]|[1-9][0-9]+)' "$tmp_root/state-$identity_mode/daemon.log" 2>/dev/null; then
    completed="$(sed -nE 's/.*CI fixture completed dispatch poll count=([0-9]+).*/\1/p' "$tmp_root/state-$identity_mode/daemon.log" | tail -n 1)"
  fi
  terminated=0
  grep -q 'terminating' "$tmp_root/state-$identity_mode/daemon.log" "$log_file" 2>/dev/null && terminated=1
  hydration=0; grep -q '^blocker_hydration_hold$' "$report_file" && hydration=1
  core=0; grep -q '^core_read_hold$' "$report_file" && core=1
  build_queue=0; grep -q '^build_queue_blocker_hold$' "$report_file" && build_queue=1
  selected=0; grep -q '^state_write:105:in-progress$' "$report_file" && selected=1
  if [[ "$completed" -lt 3 || "$terminated" -eq 1 || "$hydration" -eq 0 || "$core" -eq 0 || "$build_queue" -eq 0 || "$selected" -eq 0 ]]; then
    echo "fixture assertions failed identity_mode=$identity_mode completed_polls=$completed" >&2
    echo "terminating=$terminated hydration=$hydration core=$core build_queue=$build_queue selected=$selected" >&2
    tail -n 80 "$log_file" "$report_file" "$tmp_root/state-$identity_mode/daemon.log" 2>/dev/null || true
    exit 1
  fi
  echo "daemon dispatch fixture passed identity_mode=$identity_mode completed_polls=$completed"
done
