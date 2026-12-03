# Startup rollback helpers for `aiur restart`. Sourced by aiur-engine.sh.
aiur_restart_previous_release=""
aiur_restart_snapshot_dir=""
aiur_restart_startup_capture_file=""
aiur_restart_alert_path_capture_file=""
aiur_restart_failed_release_backup=""

preserve_restart_failure_artifacts() {
  local startup_capture="$1" alert_path_file="$2"
  if [ -n "${AIUR_RESTART_STARTUP_CAPTURE:-}" ] && [ ! -s "$AIUR_RESTART_STARTUP_CAPTURE" ] && [ -r "$startup_capture" ]; then
    cp "$startup_capture" "$AIUR_RESTART_STARTUP_CAPTURE" 2>/dev/null || true
  fi
  if [ -n "${AIUR_RESTART_ALERT_PATH_CAPTURE:-}" ] && [ -r "$alert_path_file" ]; then
    cp "$alert_path_file" "$AIUR_RESTART_ALERT_PATH_CAPTURE" 2>/dev/null || true
  fi
}

aiur_restart_cleanup_artifacts() {
  [ -z "$aiur_restart_snapshot_dir" ] || rm -rf "$aiur_restart_snapshot_dir"
  [ -z "$aiur_restart_failed_release_backup" ] || rm -rf "$aiur_restart_failed_release_backup"
  [ -z "$aiur_restart_startup_capture_file" ] || rm -f "$aiur_restart_startup_capture_file" "$aiur_restart_startup_capture_file.watchdog" "$aiur_restart_startup_capture_file.retire-watchdog"
  [ -z "$aiur_restart_alert_path_capture_file" ] || rm -f "$aiur_restart_alert_path_capture_file"
  aiur_restart_snapshot_dir=""
  aiur_restart_failed_release_backup=""
  aiur_restart_startup_capture_file=""
  aiur_restart_alert_path_capture_file=""
  unset AIUR_RESTART_STARTUP_CAPTURE AIUR_RESTART_ALERT_PATH_CAPTURE
}

start_restart_aware_watchdog() {
  if [ "${aiur_restart_start_attempted:-0}" -ne 1 ] || [ -z "${AIUR_RESTART_STARTUP_CAPTURE:-}" ]; then
    start_beam_death_watchdog "$@"
    return
  fi
  local pid
  pid="$(start_beam_death_watchdog "$@" "$AIUR_RESTART_STARTUP_CAPTURE.retire-watchdog")" || return 1
  record_restart_watchdog "$pid"
  printf '%s\n' "$pid"
}

record_restart_watchdog() {
  local pid="$1" token
  [ -n "${AIUR_RESTART_STARTUP_CAPTURE:-}" ] || return 0
  token="$(agent_pidfile_token "$pid")" || return 0
  printf '%s %s\n' "$pid" "$token" >"$AIUR_RESTART_STARTUP_CAPTURE.watchdog" || true
}

retire_restart_watchdog() {
  local pid token state deadline=$((SECONDS + 30))
  local receipt="$aiur_restart_startup_capture_file.watchdog" retire_file="$aiur_restart_startup_capture_file.retire-watchdog"
  [ -r "$receipt" ] || return 0
  read -r pid token <"$receipt" || return 0
  : >"$retire_file" || return 1
  # Stop owns cleanup once the predecessor's watchdog can no longer reap.
  while agent_pid_matches "$pid" "$token" ""; do
    state="$(ps -p "$pid" -o stat= 2>/dev/null)" || break
    [[ "$state" != *Z* ]] || break
    [ "$SECONDS" -lt "$deadline" ] || return 1
    sleep 0.1
  done
  rm -f "$receipt" "$retire_file"
}

restart_first_error_line() {
  local capture="$1" line
  line="$(awk 'NF { sub(/^[[:space:]]+/, ""); print; exit }' "$capture" 2>/dev/null || true)"
  [ -n "$line" ] || line="startup exited before the daemon became ready"
  printf '%s' "$line"
}

record_restart_alert() {
  local name="$1" severity="$2" message="$3" reason="$4" ledger_path="" timestamp
  if [ -r "$aiur_restart_alert_path_capture_file" ]; then
    IFS= read -r ledger_path <"$aiur_restart_alert_path_capture_file" || true
  fi
  [ -n "$ledger_path" ] || return 1
  timestamp="$(date -u +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || printf unknown)"
  mkdir -p "$(dirname "$ledger_path")" 2>/dev/null || return 1
  printf '{"event":"alert","agent":"system","timestamp":"%s","name":"%s","topic":"%s","message":"%s","reason":"%s","severity":"%s","needs_attention":true}\n' \
    "$timestamp" "$name" "$name" "$(json_escape_alert_field "$message")" "$(json_escape_alert_field "$reason")" "$severity" >>"$ledger_path" 2>/dev/null
}

record_restart_handoff_fallback_alert() {
  if ! record_restart_alert system.restart.handoff_fallback warning \
    "Keep-agents handoff could not be confirmed; falling back to a plain restart" "$1"; then
    echo "aiur: handoff fallback alert could not be recorded because the alert ledger path is unavailable or unwritable" >&2
  fi
}

restore_restart_release_snapshot() {
  local release_dir="$1" snapshot_dir="$2" parent backup
  parent="$(dirname "$release_dir")"
  backup="$(mktemp -d "$parent/.aiur-failed-release.XXXXXX")" || return 1
  rmdir "$backup" || return 1
  if [ -e "$release_dir" ]; then
    mv "$release_dir" "$backup" || return 1
    aiur_restart_failed_release_backup="$backup"
  fi
  if ! mv "$snapshot_dir" "$release_dir"; then
    if [ -n "$aiur_restart_failed_release_backup" ]; then
      mv "$aiur_restart_failed_release_backup" "$release_dir" || true
      aiur_restart_failed_release_backup=""
    fi
    return 1
  fi
  aiur_restart_snapshot_dir=""
  aiur_restart_previous_release="$release_dir"
}

restore_failed_restart_release() {
  local release_dir="$1"
  [ -n "$aiur_restart_failed_release_backup" ] || return 0
  rm -rf "$release_dir"
  mv "$aiur_restart_failed_release_backup" "$release_dir" || return 1
  aiur_restart_failed_release_backup=""
}

rollback_restart_release() {
  local previous_sha="$1" first_error="$2" release_dir="${AIUR_RELEASE_DIR:-}" snapshot_dir="$3"
  [ -n "$aiur_restart_previous_release" ] && [ -x "$aiur_restart_previous_release/bin/aiur" ] || return 1
  restore_restart_release_snapshot "$release_dir" "$snapshot_dir" || return 1
  AIUR_RESTART_HANDOFF_ID="${aiur_restart_handoff_id:-${AIUR_RESTART_HANDOFF_ID:-}}"
  AIUR_RELEASE_DIR="$release_dir"
  export AIUR_RELEASE_DIR AIUR_RESTART_HANDOFF_ID
  local rollback_status=0
  aiur_restart_start_with_retry || rollback_status=$?
  if [ "$rollback_status" -ne 0 ]; then
    if [ "${aiur_keeper_swap_open:-0}" -eq 1 ]; then
      # Keep the restored code and snapshot recoverable if its first boot fails.
      if [ -n "$aiur_restart_failed_release_backup" ] && mv "$release_dir" "$snapshot_dir"; then
        mv "$aiur_restart_failed_release_backup" "$release_dir" || true
      fi
    else
      restore_failed_restart_release "$release_dir" || echo "aiur: could not restore the failed release directory after rollback failure" >&2
    fi
    AIUR_RELEASE_DIR="$release_dir"
    export AIUR_RELEASE_DIR
    return "$rollback_status"
  fi
  printf 'aiur: rolled back to %s: new release failed with %s\n' "$previous_sha" "$first_error" >&2
  AIUR_RELEASE_DIR="$release_dir"
  export AIUR_RELEASE_DIR
  return 0
}

restart_after_start_attempt() {
  local status="$1" capture="$2" previous_sha="$3" snapshot_dir="$4" failure_phase="$5" first_error
  if [ "$status" -eq 0 ]; then
    aiur_restart_daemon_state="running"
    if [ "${aiur_keeper_swap_open:-0}" -eq 1 ]; then
      keeper_end_swap || return 78
    fi
    return 0
  fi

  if [ -z "$snapshot_dir" ]; then return "$status"; fi
  first_error="$(restart_first_error_line "$capture")"
  AIUR_RESTART_HANDOFF_ID="${aiur_restart_handoff_id:-${AIUR_RESTART_HANDOFF_ID:-}}"
  export AIUR_RESTART_HANDOFF_ID
  echo "aiur: new release failed during $failure_phase; attempting rollback to $previous_sha" >&2
  if ! rollback_restart_release "$previous_sha" "$first_error" "$snapshot_dir"; then
    echo "aiur: rollback to $previous_sha failed; the daemon remains stopped" >&2
    return "$status"
  fi
  AIUR_RESTART_HANDOFF_ID="${aiur_restart_handoff_id:-${AIUR_RESTART_HANDOFF_ID:-}}"
  aiur_restart_daemon_state="running"
  if [ "${aiur_keeper_swap_open:-0}" -eq 1 ]; then
    keeper_end_swap "$aiur_keeper_sha" || return 78
  fi
  if ! record_restart_alert system.restart.rollback critical \
    "rolled back to $previous_sha: new release failed with $first_error" \
    "The refreshed release failed during $failure_phase; the previous release was restored"; then
    echo "aiur: critical rollback alert could not be recorded because the alert ledger path is unavailable or unwritable" >&2
  fi
}
