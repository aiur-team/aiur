# Handoff restart helpers. Sourced by aiur-engine.sh.

# Evaluated on the running node, which may predate #4529 and lack the handoff
# module, so it may only use what every build has.
AIUR_HANDOFF_PREPARE_EXPRESSION='m = Aiur.Handoff.CLI
if Code.ensure_loaded?(m) and function_exported?(m, :prepare, 0) do
  m.prepare()
else
  stamp = File.read(Path.join(to_string(:code.root_dir()), "AIUR_BUILD_STAMP"))
  sha = with {:ok, text} <- stamp, [_, sha] <- Regex.run(~r/^source_sha=(\S+)/m, text), do: sha, else: (_ -> "unknown")
  IO.puts("__AIUR_CONTROL_ERROR__:running daemon #{sha} predates keep-agents (#4529); use a plain restart once, then keep-agents works")
  IO.puts("__AIUR_CONTROL_EXIT__:1")
end'

prepare_restart_handoff() {
  local output handoff_id attempt=1 rpc_failed=0
  local tries="${AIUR_RESTART_PREFLIGHT_ATTEMPTS:-3}" backoff="${AIUR_RESTART_PREFLIGHT_BACKOFF_SECONDS:-10}"
  local rpc_seconds="${AIUR_CONTROL_RPC_TIMEOUT_SECONDS:-}"
  [[ "$rpc_seconds" =~ ^[1-9][0-9]*$ ]] || rpc_seconds=120
  [[ "$tries" =~ ^[1-9][0-9]*$ ]] || tries=3
  [[ "$backoff" =~ ^[0-9]+$ ]] || backoff=10
  # A blocked RPC is retried; a daemon that predates keep-agents never recovers.
  while ! output="$(AIUR_CONTROL_RPC_TIMEOUT_SECONDS="$rpc_seconds" run_control_rpc "$AIUR_HANDOFF_PREPARE_EXPRESSION" 2>&1)"; do
    if [ "$attempt" -ge "$tries" ] || [[ "$output" == *"predates keep-agents"* ]]; then
      rpc_failed=1
      break
    fi
    echo "aiur: handoff preflight attempt $attempt/$tries failed; retrying in $((backoff * attempt))s" >&2
    sleep "$((backoff * attempt))"
    attempt=$((attempt + 1))
  done
  if [ "$rpc_failed" -eq 1 ]; then
    aiur_restart_phase="preflight_failed"
    aiur_restart_reason="handoff_preflight_rpc_failed"
    aiur_write_restart_diagnostic
    if [ "${1:-}" = defer_diagnostic ]; then
      aiur_restart_preflight_output="$output"
    elif [ -n "$output" ]; then
      printf '%s\n' "$output" >&2
    fi
    return 1
  fi
  printf '%s\n' "$output" | sed '/^__AIUR_HANDOFF__:/d; /^__AIUR_CONTROL_EXIT__:/d' >&2
  handoff_id="$(printf '%s\n' "$output" | sed -n 's/^__AIUR_HANDOFF__://p')"
  if ! [[ "$handoff_id" =~ ^[A-Za-z0-9_,-]+$ ]]; then
    aiur_restart_phase="preflight_failed"
    aiur_restart_reason="handoff_preflight_missing_id"
    aiur_write_restart_diagnostic
    echo "aiur: handoff preflight returned no valid handoff id" >&2
    return 1
  fi
  AIUR_RESTART_HANDOFF_ID="$handoff_id"
}

report_restart_handoff() {
  # The daemon's report wait is bounded; leave room for its RPC envelope.
  local output status=0 fallback_count reasons slow_after="${AIUR_RESTART_HANDOFF_SLOW_SECONDS:-90}"
  [[ "$slow_after" =~ ^[1-9][0-9]{0,8}$ ]] || slow_after=90
  output="$(AIUR_CONTROL_RPC_TIMEOUT_SECONDS=130 run_control_rpc \
    "Aiur.Handoff.CLI.report(expected_id: \"$AIUR_RESTART_HANDOFF_ID\", wait_ms: 120_000, slow_after_seconds: $slow_after)" 2>&1)" || status=$?
  if [ "$status" -ne 0 ]; then
    echo "aiur: daemon started; handoff outcome unavailable. Run 'aiur status --handoff --json'." >&2
    [ -z "$output" ] || printf '%s\n' "$output" >&2
    return "$status"
  fi

  fallback_count="$(printf '%s\n' "$output" | sed -n 's/.*fallback=\([0-9][0-9]*\).*/\1/p' | head -n 1)"
  reasons="$(printf '%s\n' "$output" | awk '$2 == "fallback" { split($3, parts, ":"); print parts[1] }' | sort -u | paste -sd, -)"
  if [ -n "$fallback_count" ] && [ "$fallback_count" -gt 0 ]; then
    echo "aiur: $fallback_count handoff session(s) lost: ${reasons:-fallback reason unavailable}" >&2
  fi
  print_restart_handoff "$output"
}

print_restart_handoff() {
  local output="$1" line
  [ -n "$output" ] || return 0
  while IFS= read -r line; do
    if [[ "$line" == HANDOFF\ *\ adopted=* ]]; then
      line="$line prepare_rpc=${aiur_restart_prepare_seconds:-unknown}s stop=${aiur_restart_stop_seconds:-unknown}s boot=${aiur_restart_boot_seconds:-unknown}s"
      aiur_restart_report_line="$line"
    fi
    printf '%s\n' "$line"
  done <<<"$output"
}

aiur_restart_start_with_retry() {
  local started="$SECONDS" status=0
  aiur_restart_attempt_boot || status=$?
  aiur_restart_boot_seconds=$((${aiur_restart_boot_seconds:-0} + SECONDS - started))
  return "$status"
}

aiur_restart_attempt_boot() {
  local attempt=1 status=0 max_attempts="${AIUR_RESTART_START_ATTEMPTS:-2}"
  if ! [[ "$max_attempts" =~ ^[1-9][0-9]*$ ]]; then max_attempts=2; fi
  while [ "$attempt" -le "$max_attempts" ]; do
    # Background startup failure exits from run_session, so contain that exit
    # here; otherwise it terminates cmd_restart before retry/report handling.
    # A subshell resets the parent's signal handlers, so hold signals here too:
    # a signal that kills this boot would make the retry below reap a healthy
    # successor.
    if [ -n "${aiur_keeper_proof:-}" ]; then
      rm -f -- "$aiur_keeper_proof" || return 1
    fi
    if ( trap : INT TERM HUP; export AIUR_RELEASE_KEEPER_PROOF="${aiur_keeper_proof:-}"; dispatch_run --bg "${run_args[@]+"${run_args[@]}"}" ); then return 0; else status=$?; fi
    # The attempt's launch lock is owned by this pid (a subshell's $$ is ours),
    # so a lock a dead attempt left behind would block every retry.
    [ -z "${AIUR_BG_STATE_DIR:-}" ] || release_aiur_launch_lock "$(aiur_launch_lock_path)"
    [ "$attempt" -lt "$max_attempts" ] || break
    echo "aiur: restart startup attempt $attempt failed (exit $status); retrying after cleanup" >&2
    if [ -n "${release_bin:-}" ]; then
      local tmux_bin socket session conf
      tmux_bin="$(command -v tmux || true)"
      socket="${AIUR_SESSION_PREFIX}-${USER:-user}${AIUR_INSTANCE_KEY:+-$AIUR_INSTANCE_KEY}"
      session="${socket}-default"
      conf="$(resolve_tmux_conf)"
      [ -z "$tmux_bin" ] || "$tmux_bin" -L "$socket" -f "$conf" kill-session -t "$session" 2>/dev/null || true
      kill_beams_matching "-name ${AIUR_RELEASE_NODE}" 300
      wait_for_node_name_release "${AIUR_RELEASE_NODE}" || {
        echo "aiur: restart retry aborted; node name ${AIUR_RELEASE_NODE} is still held" >&2
        return 1
      }
    fi
    sleep "${AIUR_RESTART_RETRY_DELAY_SECONDS:-1}"
    attempt=$((attempt + 1))
  done
  echo "❌ restart startup failed after $attempt attempt(s) (exit $status)" >&2
  return "$status"
}

report_restart_handoff_failure() {
  # Called only after every startup attempt failed. The report has per-session
  # fallback reasons, so make the loss visible in the command's own output too.
  local handoff_id="${AIUR_RESTART_HANDOFF_ID:-${aiur_restart_fallback_handoff_id:-}}" output status=0
  [ -n "$handoff_id" ] || return 0
  output="$(AIUR_CONTROL_RPC_TIMEOUT_SECONDS=130 run_control_rpc \
    "Aiur.Handoff.CLI.report(expected_id: \"$handoff_id\", wait_ms: 120_000)" 2>&1)" || status=$?

  if [ "$status" -ne 0 ]; then
    echo "aiur: restart handoff $handoff_id outcome unavailable; sessions may be lost. Run 'aiur status --handoff --json' after recovery." >&2
    [ -z "$output" ] || printf '%s\n' "$output" >&2
    return 0
  fi

  local fallback_count reasons
  fallback_count="$(printf '%s\n' "$output" | sed -n 's/.*fallback=\([0-9][0-9]*\).*/\1/p' | head -n 1)"
  reasons="$(printf '%s\n' "$output" | awk '$2 == "fallback" { split($3, parts, ":"); print parts[1] }' | sort -u | paste -sd, -)"
  if [ -n "$fallback_count" ] && [ "$fallback_count" -gt 0 ]; then
    echo "aiur: $fallback_count handoff session(s) lost: ${reasons:-fallback reason unavailable}" >&2
  else
    echo "aiur: handoff report did not confirm adoption; inspect 'aiur status --handoff --json'." >&2
  fi
  print_restart_handoff "$output" >&2
}

write_handoff_stop() {
  local sentinel="$1" pidfile="$2"
  printf 'handoff=%s\n' "$AIUR_RESTART_HANDOFF_ID" >"$sentinel" || return 1
  # Per-launch marker also protects a foreground launcher's EXIT trap. It
  # outlives the shared stop sentinel, which the next launch clears.
  [ -z "$pidfile" ] || cp "$sentinel" "$pidfile.handoff"
}

inherit_handoff_pidfile() {
  local previous
  previous="$(agent_pidfile_from_instance_record 2>/dev/null || true)"
  if [ -n "$previous" ] && [ -s "$previous.handoff" ] && [ -f "$previous" ]; then
    cat "$previous" >>"$AIUR_AGENT_TMPFILE" || return 1
  fi
}
