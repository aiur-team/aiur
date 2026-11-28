#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
repo_root="$(dirname "$script_dir")"
src_root="$repo_root/src"
tmp_root="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/aiur-dispatch-fixture-${GITHUB_RUN_ID:-local}-${RANDOM}-$$"
release_root="$tmp_root/release"
keep_tmp=0
mkdir -p "$tmp_root"
cleanup() {
  status=$?
  if [[ "$keep_tmp" -eq 1 || "$status" -ne 0 ]]; then
    echo "dispatch fixture logs retained at $tmp_root" >&2
  else
    rm -rf "$tmp_root"
  fi
}
trap cleanup EXIT

cd "$src_root"
mix release --overwrite --path "$release_root" >/dev/null

for identity_mode in single_account separate_account; do
  config_file="$tmp_root/config-$identity_mode.yaml"
  log_file="$tmp_root/daemon-$identity_mode.log"
  report_file="$tmp_root/report-$identity_mode.log"
  if [[ "$identity_mode" == single_account ]]; then
    identity_config='    bot_account: operator'
  else
    identity_config=$'    bot_account: aiur-agent[bot]\n    github_app:\n      account: aiur-daemon[bot]'
  fi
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
    allowed_users: [operator]
$identity_config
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
  after_create: git clone "$repo_root" .
build_queue:
  enabled: true
  start_trigger: issue_closed
agent:
  max_cpu_pressure: null
  target_cpu_pressure: null
  max_load_average: null
  target_load_average: null
  priority: [codex]
  max_concurrent_agents: 3
  codex:
    command: bash "$tmp_root/ci-agent.sh"
YAML
  cat >"$tmp_root/ci-agent.sh" <<'SH'
#!/usr/bin/env bash
sleep 240
SH
  chmod +x "$tmp_root/ci-agent.sh"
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

  eval_status=0
  if timeout 240s "$release_root/bin/aiur" eval "Code.require_file(\"$script_dir/ci-dispatch-fixture/tracker.exs\"); Code.require_file(\"$script_dir/ci-dispatch-fixture/boot.exs\"); Aiur.CiDispatchBoot.run(\"$config_file\", \"$identity_mode\", \"$report_file\")" >"$log_file" 2>&1; then
    :
  else
    eval_status=$?
  fi

  completed=0
  if grep -Eq 'CI fixture completed dispatch poll count=([3-9]|[1-9][0-9]+)' "$tmp_root/state-$identity_mode/daemon.log" 2>/dev/null; then
    completed="$(sed -nE 's/.*CI fixture completed dispatch poll count=([0-9]+).*/\1/p' "$tmp_root/state-$identity_mode/daemon.log" | tail -n 1)"
  fi
  terminating=0
  if grep -Eq 'GenServer [A-Za-z0-9_.]+ terminating|Task #PID<[^>]+> started from .* terminating' "$tmp_root/state-$identity_mode/daemon.log" "$log_file" 2>/dev/null; then
    terminating=1
  fi
  hydration=0; grep -q '^blocker_hydration_hold$' "$report_file" && hydration=1
  core=0; grep -q '^core_read_hold$' "$report_file" && core=1
  build_queue=0; grep -q '^build_queue_blocker_hold$' "$report_file" && build_queue=1
  selected=0; grep -q '^state_write:105:in-progress$' "$report_file" && selected=1
  if [[ "$eval_status" -ne 0 || "$completed" -lt 3 || "$terminating" -eq 1 || "$hydration" -eq 0 || "$core" -eq 0 || "$build_queue" -eq 0 || "$selected" -eq 0 ]]; then
    keep_tmp=1
    echo "fixture assertions failed identity_mode=$identity_mode completed_polls=$completed" >&2
    echo "eval_status=$eval_status terminating=$terminating hydration=$hydration core=$core build_queue=$build_queue selected=$selected" >&2
    tail -n 80 "$log_file" "$report_file" "$tmp_root/state-$identity_mode/daemon.log" 2>/dev/null || true
    exit 1
  fi
  echo "daemon dispatch fixture passed identity_mode=$identity_mode completed_polls=$completed"
done

# #8264: held tracker label reads must not keep the dashboard endpoint from binding.
blocked_log="$tmp_root/daemon-blocked-label-read.log"
blocked_report="$tmp_root/report-blocked-label-read.log"
export AIUR_CI_DISPATCH_STATE_DIR="$tmp_root/state-blocked-label-read"
export AIUR_CI_DISPATCH_REPORT="$blocked_report"
export AIUR_BG_STATE_DIR="$tmp_root/aiur-state-blocked-label-read"
export AIUR_LOGS_ROOT="$tmp_root/logs-blocked-label-read"
export AIUR_LOG_FILE="$blocked_log"
touch "$blocked_report"
if ! timeout 120s "$release_root/bin/aiur" eval "Code.require_file(\"$script_dir/ci-dispatch-fixture/tracker.exs\"); Code.require_file(\"$script_dir/ci-dispatch-fixture/boot.exs\"); Aiur.CiDispatchBoot.run_blocked_label_read(\"$tmp_root/config-single_account.yaml\", \"$blocked_report\")" >"$blocked_log" 2>&1 \
  || ! grep -q 'CI fixture endpoint bound with a held label read' "$tmp_root/state-blocked-label-read/daemon.log" 2>/dev/null; then
  keep_tmp=1
  echo "fixture assertions failed: endpoint did not bind while tracker label reads were held" >&2
  tail -n 80 "$blocked_log" "$blocked_report" "$tmp_root/state-blocked-label-read/daemon.log" 2>/dev/null || true
  exit 1
fi
echo "daemon dispatch fixture passed blocked_label_read"
