# Stage and verify dev builds before stopping, then swap and start again.
# @cli-reference aiur restart --keep-agents --allow-plain-fallback|Lets a keep-agents restart fall back to a plain restart (agents killed) when the handoff preflight fails after its retries. Without it the restart refuses and leaves the daemon running.|aiur restart --keep-agents --allow-plain-fallback
aiur_restart_daemon_state="untouched"
aiur_restart_phase="idle"
aiur_restart_reason=""
aiur_restart_keep_agents=0

aiur_write_restart_diagnostic() {
  [ "$aiur_restart_keep_agents" -eq 1 ] || return 0
  local path tmp
  path="$(aiur_restart_diagnostic_path)" || return 0
  mkdir -p "$(dirname "$path")" 2>/dev/null || return 0
  tmp="$(mktemp "${path}.XXXXXX" 2>/dev/null)" || return 0
  {
    printf 'timestamp=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || echo unknown)"
    printf 'handoff_id=%s\n' "${AIUR_RESTART_HANDOFF_ID:-${aiur_restart_fallback_handoff_id:-unknown}}"
    printf 'phase=%s\n' "$aiur_restart_phase"
    printf 'reason=%s\n' "${aiur_restart_reason:-none}"
    printf 'daemon_state=%s\n' "$aiur_restart_daemon_state"
    printf 'startup_attempted=%s\n' "${aiur_restart_start_attempted:-0}"
    printf 'prepare_rpc_seconds=%s\n' "${aiur_restart_prepare_seconds:-unknown}"
    printf 'stop_seconds=%s\n' "${aiur_restart_stop_seconds:-unknown}"
    printf 'boot_seconds=%s\n' "${aiur_restart_boot_seconds:-unknown}"
    [ -z "${aiur_restart_report_line:-}" ] || printf 'handoff_at_restart=%s\n' "$aiur_restart_report_line"
    local crash_marker crash_evidence
    crash_marker="$(aiur_crash_marker_path)"
    if [ -s "$crash_marker" ]; then
      printf 'unexpected_exit_evidence_begin\n'
      sed 's/^/  /' "$crash_marker"
      printf 'unexpected_exit_evidence_end\n'
    else
      crash_evidence="$(aiur_restart_crash_evidence_path)"
      if [ -s "$crash_evidence" ]; then
        printf 'unexpected_exit_evidence_begin\n'
        sed 's/^/  /' "$crash_evidence"
        printf 'unexpected_exit_evidence_end\n'
      fi
    fi
  } >"$tmp" || { rm -f "$tmp"; return 0; }
  chmod 600 "$tmp" 2>/dev/null || true
  mv -f "$tmp" "$path" 2>/dev/null || rm -f "$tmp" 2>/dev/null || true
}

# Keep the failure trap armed through confirmed start.
aiur_restart_report_state() {
  if [ "$aiur_restart_daemon_state" = "stopped" ]; then
    aiur_write_restart_diagnostic

    # release_dir is resolved by the stop; fall back to the caller's declared dir
    # for the paths that fail before that.
    local dir="${release_dir:-${AIUR_RELEASE_DIR:-}}"

    echo "aiur: the daemon is STOPPED and was NOT restarted" >&2
    if [ -n "${AIUR_RESTART_HANDOFF_ID:-}" ]; then
      if [ "${aiur_restart_start_attempted:-0}" -eq 1 ]; then
        echo "aiur: handoff $AIUR_RESTART_HANDOFF_ID; startup was attempted, so provider survival is unknown. Inspect 'aiur status --handoff --json' after recovery." >&2
      else
        echo "aiur: handoff $AIUR_RESTART_HANDOFF_ID and providers retained until the configured relay orphan timeout (default 30 minutes); start aiur to adopt." >&2
      fi
    fi
    if [ -n "$dir" ] && [ -x "$dir/bin/aiur" ]; then
      echo "aiur: fix the cause and run 'aiur restart' again, or 'aiur restart --no-build' to start" >&2
      echo "      on the release already on disk" >&2
    else
      echo "aiur: no complete release is left on disk, so --no-build has nothing to start —" >&2
      echo "      fix the build and run 'aiur restart' again" >&2
    fi
  fi
  if [ "${aiur_keeper_swap_open:-0}" -eq 1 ]; then
    echo "aiur: unfinished release upgrade retained for recovery at $aiur_restart_build_root" >&2
    release_aiur_launch_lock "$aiur_restart_build_lock"
  else
    aiur_restart_cleanup_artifacts
    aiur_restart_cleanup_build
  fi
}

cmd_restart() {
  local skip_build=0 keep_agents=0 allow_plain=0 arg aiur_restart_preflight_output="" fallback_reason=""
  local AIUR_RESTART_WITHOUT_HANDOFF=""
  aiur_restart_prepare_seconds="" aiur_restart_stop_seconds="" aiur_restart_boot_seconds="" aiur_restart_report_line=""
  AIUR_RESTART_HANDOFF_ID="" aiur_restart_start_attempted=0 aiur_restart_fallback_handoff_id=""
  local run_args=()

  # Refuse a stale config before stopping a healthy daemon. dispatch_run also
  # checks this for ordinary launches, but restart mutates state before it gets
  # that far.
  reject_legacy_config "$@"

  for arg in "$@"; do
    case "$arg" in
      --no-build) skip_build=1 ;;
      --keep-agents) keep_agents=1 ;;
      --allow-plain-fallback) allow_plain=1 ;;
      *) run_args+=("$arg") ;;
    esac
  done

  # Before the stop nothing has changed, so a signal simply aborts; the EXIT
  # trap reports. Resuming after the trap would carry on with a half-run restart.
  aiur_restart_deferred_signal=""
  trap aiur_restart_report_state EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  trap 'exit 129' HUP

  local canonical_release="${AIUR_RELEASE_DIR:-}" previous_sha="unknown" snapshot_dir=""
  local keeper_status=0
  if [ "$aiur_release_keeper" -eq 1 ]; then
    lock_restart_build
    keeper_prepare || keeper_status=$?
    case "$keeper_status" in 0) ;; 3) return 0 ;; *) return "$keeper_status" ;; esac
  fi
  if [ -n "${AIUR_RESTART_BUILD_CMD:-}" ] && [ "$skip_build" -eq 0 ]; then
    stage_restart_build
    # A first restart may have no usable release to issue the stop with.
    # Use the verified candidate for control until it can be installed.
    if ! (resolve_release) >/dev/null 2>&1; then
      local AIUR_RELEASE_DIR="$aiur_restart_candidate"
    fi
  elif [ "$skip_build" -eq 1 ]; then
    echo "aiur: --no-build — restarting on the release already on disk" >&2
  fi

  if [ "$aiur_release_keeper" -eq 1 ]; then
    keeper_reserve_window || keeper_status=$?
    case "$keeper_status" in 0) ;; 3) return 0 ;; *) return "$keeper_status" ;; esac
  fi

  # Nothing running means nothing to hand off: start it instead of refusing.
  if [ "$keep_agents" -eq 1 ] && restart_daemon_confirmed_down; then
    echo "aiur: nothing is running, so there are no agents to keep; restart will start aiur" >&2
    [ "$aiur_release_keeper" -eq 0 ] || die "the daemon went down before the keeper could prepare a handoff"
    keep_agents=0
  fi

  aiur_restart_keep_agents="$keep_agents"
  if [ "$keep_agents" -eq 1 ]; then
    aiur_restart_phase="preflight"
    aiur_restart_reason="preflight_started"
    rm -f "$(aiur_restart_crash_evidence_path)" 2>/dev/null || true
    aiur_write_restart_diagnostic
    local prepare_started="$SECONDS" prepare_status=0
    prepare_restart_handoff defer_diagnostic || prepare_status=$?
    aiur_restart_prepare_seconds=$((SECONDS - prepare_started))
    if [ "$prepare_status" -ne 0 ]; then
      [ -z "$aiur_restart_preflight_output" ] || printf '%s\n' "$aiur_restart_preflight_output" >&2
      [ "$aiur_release_keeper" -eq 0 ] || die "release upgrade aborted before stop: handoff preflight failed"
      fallback_reason="$aiur_restart_reason"
      [ "$allow_plain" -eq 1 ] || die "restart --keep-agents refused ($fallback_reason): the handoff could not be prepared; the running daemon and its agents are untouched. Retry, or pass --allow-plain-fallback to accept a plain restart"
      restart_without_handoff "$fallback_reason"
      keep_agents=0
    else
      aiur_restart_phase="preflight_complete"
      aiur_restart_reason="handoff_prepared"
      aiur_write_restart_diagnostic
    fi
  fi

  if [ "$aiur_release_keeper" -eq 1 ]; then
    keeper_begin_swap || die "cannot record release swap; nothing stopped"
  fi

  # From the stop on, a signal would abandon a stopped fleet (a caller's
  # `timeout` reaches the whole process group, start subshell included), so it
  # is held until the start has finished.
  trap 'aiur_restart_defer_signal INT' INT
  trap 'aiur_restart_defer_signal TERM' TERM
  trap 'aiur_restart_defer_signal HUP' HUP
  restart_stop_for_boot

  AIUR_RELEASE_DIR="$canonical_release"
  release_dir="$canonical_release"
  if [ -n "$aiur_restart_candidate" ]; then
    install_restart_build "$canonical_release"
    previous_sha="$RESTART_PREVIOUS_SHA"
    snapshot_dir="$aiur_restart_snapshot_dir"
  fi
  unset AIUR_RESTART_REPO_ROOT

  # Always detached; --interactive opts into an attachable session, while a
  # foreground restart remains `aiur stop && aiur run`.
  aiur_restart_start_attempted=1
  aiur_restart_phase="startup"
  aiur_restart_reason="startup_started"
  aiur_write_restart_diagnostic
  aiur_restart_startup_capture_file="$(mktemp "${TMPDIR:-/tmp}/aiur-restart-startup.XXXXXX")" || die "restart aborted before start: could not preserve startup output"
  aiur_restart_alert_path_capture_file="$(mktemp "${TMPDIR:-/tmp}/aiur-restart-alert-path.XXXXXX")" || die "restart aborted before start: could not preserve alert path"
  AIUR_RESTART_STARTUP_CAPTURE="$aiur_restart_startup_capture_file"
  AIUR_RESTART_ALERT_PATH_CAPTURE="$aiur_restart_alert_path_capture_file"
  export AIUR_RESTART_STARTUP_CAPTURE AIUR_RESTART_ALERT_PATH_CAPTURE
  local boot_status=0 start_status=0 report_status=0 failure_phase=startup
  aiur_restart_start_with_retry || boot_status=$?
  if [ "$aiur_release_keeper" -eq 1 ]; then
    local proof_status=0
    if [ "$boot_status" -eq 0 ]; then
      keeper_verify_live_dispatch || proof_status=$?
    fi
    if [ "$proof_status" -eq 3 ]; then
      aiur_restart_daemon_state="running"
      aiur_restart_phase="validation_deferred"
      aiur_restart_reason="dispatch_opportunity_unavailable"
      report_restart_handoff || report_status=$?
      if [ "$report_status" -ne 0 ]; then aiur_restart_reason="handoff_outcome_unavailable"; fi
      aiur_write_restart_diagnostic
      keeper_defer_validation || return 1
      aiur_restart_snapshot_dir=""
      aiur_restart_cleanup_artifacts
      aiur_restart_exit_if_signalled
      return "$report_status"
    elif [ "$proof_status" -ne 0 ]; then
      aiur_restart_daemon_state="running"
      failure_phase="dispatch proof"
      boot_status=78
      echo "no live dispatch proved within ${aiur_keeper_timeout}s" >"$aiur_restart_startup_capture_file"
      if ! keeper_stop_unverified_release; then
        # Preserve the old release if the candidate could not be stopped.
        die "could not stop unverified release; previous release retained at $snapshot_dir"
      fi
      aiur_restart_daemon_state="stopped"
    fi
    aiur_keeper_proof=""
  fi
  restart_after_start_attempt "$boot_status" "$aiur_restart_startup_capture_file" "$previous_sha" "$snapshot_dir" "$failure_phase" || start_status=$?
  if [ "$start_status" -eq 0 ] && [ "$keep_agents" -eq 1 ]; then
    report_restart_handoff || report_status=$?
  fi
  if [ "$keep_agents" -eq 1 ] && [ "$aiur_release_keeper" -eq 0 ]; then
    if [ "$start_status" -ne 0 ]; then
      fallback_reason="handoff_startup_failed"
    elif [ "$report_status" -ne 0 ]; then
      fallback_reason="handoff_outcome_unavailable"
    fi
    if [ -n "$fallback_reason" ]; then
      restart_without_handoff "$fallback_reason"
      retire_restart_watchdog || die "plain restart aborted before stop: the previous boot watchdog is still cleaning up"
      restart_stop_for_boot
      : >"$aiur_restart_startup_capture_file"
      boot_status=0 start_status=0 report_status=0
      aiur_restart_start_with_retry || boot_status=$?
      restart_after_start_attempt "$boot_status" "$aiur_restart_startup_capture_file" "$previous_sha" "$aiur_restart_snapshot_dir" "plain restart startup" || start_status=$?
    fi
  fi
  if [ -n "$fallback_reason" ]; then
    record_restart_handoff_fallback_alert "$fallback_reason"
  fi
  if [ "$start_status" -ne 0 ]; then
    aiur_restart_phase="startup_failed"
    aiur_restart_reason="startup_failed_exit_${start_status}"
    report_restart_handoff_failure
    aiur_restart_report_state
    trap - EXIT INT TERM
    exit "$start_status"
  fi

  aiur_restart_daemon_state="running"
  if [ -n "$fallback_reason" ]; then
    aiur_restart_phase="plain_restart_complete"
    aiur_restart_reason="$fallback_reason"
  elif [ "$report_status" -ne 0 ]; then
    aiur_restart_phase="handoff_unconfirmed"
    aiur_restart_reason="handoff_outcome_unavailable"
  elif [ "$boot_status" -ne 0 ]; then
    aiur_restart_phase="rollback_complete"
    aiur_restart_reason="new_release_failed_rolled_back"
  else
    aiur_restart_phase="complete"
    aiur_restart_reason="restart_succeeded"
  fi
  aiur_write_restart_diagnostic
  local keeper_result="$report_status"
  if [ "$aiur_release_keeper" -eq 1 ] && [ "$boot_status" -ne 0 ]; then
    keeper_result="$boot_status"
    keeper_flush_decision || true
  fi
  aiur_restart_cleanup_artifacts
  trap - EXIT
  aiur_restart_cleanup_build
  aiur_restart_exit_if_signalled
  return "$keeper_result"
}

restart_without_handoff() {
  echo "aiur: keep-agents handoff could not be confirmed ($1); falling back to a plain restart" >&2
  aiur_restart_fallback_handoff_id="$AIUR_RESTART_HANDOFF_ID"
  AIUR_RESTART_HANDOFF_ID=""
  export AIUR_RESTART_WITHOUT_HANDOFF=1
}

restart_stop_for_boot() {
  # Restarting something that is already down is a start, not an error: the
  # operator asked for a running daemon on current code, and that is what they
  # get. Any other stop failure leaves the candidate uninstalled.
  local stop_status=0 stop_started="$SECONDS" previous_stop_seconds="${aiur_restart_stop_seconds:-0}"
  cmd_stop || stop_status=$?
  aiur_restart_stop_seconds=$((previous_stop_seconds + SECONDS - stop_started))
  if [ "$stop_status" -ne 0 ]; then
    if [ "${AIUR_STOP_FOUND_NOTHING:-0}" -eq 1 ]; then
      echo "aiur: nothing was running; restart will start a fresh session" >&2
    else
      die "restart aborted: stop failed (exit $stop_status); the daemon may still be running"
    fi
  fi

  # cmd_stop's tmux teardown is best-effort (`|| true`), so a stop can report
  # success while the session survives. Refuse to replace its release.
  # release_bin is unset only when the stop was stubbed out, i.e. in tests.
  if [ -n "${release_bin:-}" ] && [ "$(probe_control_liveness)" = "up" ]; then
    die "restart aborted: the previous session still answers after the stop; the staged release was not installed"
  fi

  aiur_restart_daemon_state="stopped"
  aiur_restart_phase="daemon_stopped"
  aiur_restart_reason="stop_completed"
  aiur_write_restart_diagnostic

  # TERM can end the BEAM process just before epmd releases its node name.
  # Wait before installing the candidate or booting a new node.
  if [ -n "${release_bin:-}" ] && ! wait_for_node_name_release "${AIUR_RELEASE_NODE}"; then
    aiur_restart_phase="node_name_wait_failed"
    aiur_restart_reason="old_node_name_not_released"
    die "restart aborted: node name ${AIUR_RELEASE_NODE} is still registered; the staged release was not installed"
  fi
  aiur_restart_stop_seconds=$((previous_stop_seconds + SECONDS - stop_started))
}

restart_daemon_confirmed_down() {
  # Require a resolved control release before trusting an empty liveness probe.
  [ -n "${release_bin:-}" ] || return 1
  local state
  state="$({ resolve_release && prepare_distribution && resolve_control_identity_from_records &&
    { [ "${AIUR_CONTROL_ADOPTED_RECORD:-0}" -ne 1 ] || prepare_distribution; } && probe_node_liveness; } 2>/dev/null)" || return 1
  [ "$state" = "down" ]
}

aiur_restart_defer_signal() {
  [ -z "$aiur_restart_deferred_signal" ] || return 0
  aiur_restart_deferred_signal="$1"
  echo "aiur: restart received SIG$1 after the stop; finishing the start before exiting" >&2 || true
}

aiur_restart_exit_if_signalled() {
  local code
  case "$aiur_restart_deferred_signal" in
    INT) code=130 ;;
    TERM) code=143 ;;
    HUP) code=129 ;;
    *) trap - INT TERM HUP; return 0 ;;
  esac
  trap - EXIT INT TERM HUP
  echo "aiur: the daemon is running; exiting $code for the SIG$aiur_restart_deferred_signal received during the restart" >&2 || true
  exit "$code"
}
