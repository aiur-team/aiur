# The keeper shares restart's build lock, handoff and rollback transaction.
aiur_release_keeper=0
aiur_keeper_urgent=0
aiur_keeper_swap_open=0

cmd_release_keeper() {
  [ -z "${AIUR_REMOTE_INSTANCE:-}${AIUR_AGENT_WORKSPACE:-}" ] ||
    die "release-keeper must run locally from the operator's checkout"
  [ -n "${AIUR_RESTART_REPO_ROOT:-}" ] && [ -n "${AIUR_RESTART_BUILD_CMD:-}" ] && [ "${AIUR_RESTART_BUILD_VERIFIES:-0}" = 1 ] ||
    die "release-keeper requires aiurdev and a staged build"
  case "${1:-}" in
    --urgent) aiur_keeper_urgent=1; shift ;;
  esac
  if [ "$#" -gt 0 ]; then
    [ "$1" = -- ] || die "release-keeper expects [--urgent] [-- run flags]"
    shift
  fi
  local arg
  for arg in "$@"; do
    case "$arg" in
      --no-build|--container*|--test*|--todo*|--only|--force|--pause)
        die "release-keeper does not accept $arg" ;;
    esac
  done

  aiur_release_keeper=1
  cmd_restart --keep-agents "$@"
}

keeper_policy() {
  "${AIUR_JS_RUNTIME:-node}" "$engine_dir/engine/release_keeper.mts" "$@"
}

keeper_prepare() {
  local dirty settings daemon_sha
  aiur_keeper_state="$(dirname "$AIUR_RELEASE_DIR")/.aiur-release-keeper.json"
  local pending
  pending="$(keeper_policy pending-swap "$aiur_keeper_state")" || return 1
  if [ -n "$pending" ]; then
    keeper_recover_interrupted "$pending" || return $?
    return 78
  fi
  keeper_flush_decision || return 1
  aiur_keeper_previous="$(sed -n 's/^source_sha=//p' "$AIUR_RELEASE_DIR/AIUR_BUILD_STAMP")" || return 1
  [[ "$aiur_keeper_previous" =~ ^[0-9a-f]{40}$ ]] || die "release-keeper needs a stamped running release to roll back to"
  aiur_keeper_sha="$(git -C "$AIUR_RESTART_REPO_ROOT" rev-parse --verify HEAD)" || return 1
  dirty="$(git -C "$AIUR_RESTART_REPO_ROOT" status --porcelain)" || return 1
  [ -z "$dirty" ] || die "release-keeper requires a clean candidate checkout"
  # Read the raw block through the current daemon, including versions that do
  # not have the Release schema yet. Never default after an RPC failure.
  settings="$(run_control_rpc 'case Aiur.Workflow.load_base() do
    {:ok, %{config: config}} ->
      if Code.ensure_loaded?(Aiur.BuildStamp) and function_exported?(Aiur.BuildStamp, :running, 0) do
        IO.puts(Aiur.BuildStamp.running()["source_sha"] || "unknown")
      else
        IO.puts("legacy")
      end
      IO.puts(Jason.encode!(Map.get(config, "release", %{})))
      IO.puts("__AIUR_CONTROL_EXIT__:0")
    {:error, reason} -> IO.puts("__AIUR_CONTROL_ERROR__:cannot load release config: #{inspect(reason)}"); IO.puts("__AIUR_CONTROL_EXIT__:1")
  end')" || return 1
  daemon_sha="${settings%%$'\n'*}"
  [ "$daemon_sha" = legacy ] || [ "$daemon_sha" = "$aiur_keeper_previous" ] ||
    die "running build $daemon_sha differs from on-disk release $aiur_keeper_previous"
  aiur_keeper_config="${settings#*$'\n'}"
  if [ "$aiur_keeper_previous" = "$aiur_keeper_sha" ]; then
    echo "aiur release keeper: checkout already installed ($aiur_keeper_previous)" >&2
    return 3
  fi

  keeper_policy admit "$aiur_keeper_state" "$aiur_keeper_sha" "$aiur_keeper_urgent" 0 "$aiur_keeper_config" >/dev/null || return $?
  keeper_require_dispatch_opportunity
}

keeper_reserve_window() {
  local stamp="$aiur_restart_candidate/AIUR_BUILD_STAMP"
  [ "$(sed -n 's/^source_sha=//p' "$stamp")" = "$aiur_keeper_sha" ] &&
    [ "$(sed -n 's/^dirty=//p' "$stamp")" = no ] ||
    die "release-keeper candidate no longer matches the selected clean commit"

  keeper_require_dispatch_opportunity || return $?
  aiur_keeper_timeout="$(keeper_policy admit "$aiur_keeper_state" "$aiur_keeper_sha" "$aiur_keeper_urgent" 1 "$aiur_keeper_config")" || return $?
  aiur_keeper_proof="$aiur_restart_build_root/dispatch-proof"
}

keeper_require_dispatch_opportunity() {
  local opportunity
  # The predecessor may predate the keeper. Read its current dispatch policy
  # and candidate snapshot without polling the tracker or claiming a ticket.
  opportunity="$(run_control_rpc '
    alias Aiur.Orchestrator.{DispatchPolicy, Slots}
    state = :sys.get_state(Aiur.Project.whereis(Aiur.Orchestrator), 5_000)
    result = cond do
      Slots.available_slots(state) == 0 -> "no free agent slot"
      not state.candidate_snapshot_fresh? -> "dispatch snapshot unavailable"
      DispatchPolicy.queued_dispatch_demand?(Map.values(state.last_polled_issues), state) -> "ready"
      true -> "no dispatchable ticket"
    end
    IO.puts(result)
    IO.puts("__AIUR_CONTROL_EXIT__:0")
  ')" || opportunity="dispatch opportunity unavailable"
  [ "$opportunity" = ready ] && return 0
  echo "aiur release keeper: deferring dispatch proof ($opportunity)" >&2
  return 3
}

keeper_begin_swap() {
  keeper_policy begin-swap "$aiur_keeper_state" "$aiur_keeper_sha" "$aiur_keeper_previous" \
    "${aiur_restart_build_root##*/}" "$AIUR_RESTART_HANDOFF_ID" || return 1
  aiur_keeper_swap_open=1
}

keeper_end_swap() {
  keeper_policy end-swap "$aiur_keeper_state" "$@" || return 1
  aiur_keeper_swap_open=0
}

keeper_recover_interrupted() {
  local sha previous stage handoff timeout extra current snapshot
  read -r sha previous stage handoff timeout extra <<<"$1"
  [[ "$sha" =~ ^[0-9a-f]{40}$ && "$previous" =~ ^[0-9a-f]{40}$ &&
     "$stage" =~ ^\.aiur-restart-build\.[A-Za-z0-9]+$ &&
     "$handoff" =~ ^[A-Za-z0-9_,-]+$ && -z "$extra" &&
     ( -z "$timeout" || "$timeout" =~ ^[1-9][0-9]{0,2}$ ) ]] || return 1
  aiur_keeper_swap_open=1
  aiur_restart_build_root="$(dirname "$AIUR_RELEASE_DIR")/$stage"
  snapshot="$aiur_restart_build_root/previous"
  current="$(sed -n 's/^source_sha=//p' "$AIUR_RELEASE_DIR/AIUR_BUILD_STAMP" 2>/dev/null || true)"
  local aiur_restart_handoff_id="$handoff"
  AIUR_RESTART_HANDOFF_ID="$handoff"
  export AIUR_RESTART_HANDOFF_ID

  echo "aiur release keeper: recovering interrupted upgrade of $sha" >&2
  if [ "$current" = "$previous" ]; then
    if ! run_control_rpc 'IO.puts("__AIUR_CONTROL_EXIT__:0")' >/dev/null 2>&1; then
      aiur_restart_start_with_retry || return 1
    fi
  elif [ "$current" = "$sha" ] || [ ! -e "$AIUR_RELEASE_DIR" ]; then
    [ -x "$snapshot/bin/aiur" ] &&
      [ "$(sed -n 's/^source_sha=//p' "$snapshot/AIUR_BUILD_STAMP")" = "$previous" ] ||
      return 1
    if [ "$current" = "$sha" ]; then
      resolve_release && prepare_distribution && resolve_control_identity_from_records || return 1
      [ "${AIUR_CONTROL_ADOPTED_RECORD:-0}" -ne 1 ] || prepare_distribution || return 1
      if [ "$(probe_node_liveness)" = up ]; then
        aiur_keeper_sha="$sha"
        aiur_keeper_proof="$aiur_restart_build_root/dispatch-proof"
        aiur_keeper_timeout="${timeout:-300}"
        if { keeper_policy await "$aiur_keeper_proof" "$sha" 0 ||
             { [ -n "$timeout" ] && keeper_require_dispatch_opportunity && keeper_policy await "$aiur_keeper_proof" "$sha" "$timeout"; }; } &&
           [ "$(probe_node_liveness)" = up ]; then
          echo "aiur release keeper: confirmed live dispatch on $sha" >&2
          keeper_end_swap || return 1
          return 3
        fi
        if [ "$(probe_node_liveness)" = up ] && ! keeper_require_dispatch_opportunity; then
          keeper_defer_validation || return 1
          return 3
        fi
      fi
      keeper_stop_unverified_release || return 1
      aiur_restart_handoff_id="$AIUR_RESTART_HANDOFF_ID"
    fi
    aiur_keeper_proof=""
    aiur_restart_previous_release="$snapshot"
    rollback_restart_release "$previous" "interrupted dispatch validation" "$snapshot" || return 1
  else
    echo "aiur release keeper: current release differs from both interrupted swap commits" >&2
    return 1
  fi

  keeper_end_swap "$sha" || return 1
  keeper_flush_decision || true
}

keeper_verify_live_dispatch() {
  local proved=0
  keeper_policy await "$aiur_keeper_proof" "$aiur_keeper_sha" "$aiur_keeper_timeout" && proved=1
  [ "$(probe_node_liveness)" = up ] || return 1
  if [ "$proved" -eq 0 ]; then
    keeper_require_dispatch_opportunity || return $?
    return 1
  fi
  echo "aiur release keeper: confirmed live dispatch on $aiur_keeper_sha" >&2
}

keeper_defer_validation() {
  keeper_policy defer-swap "$aiur_keeper_state" "$aiur_keeper_timeout" || return 1
  echo "aiur release keeper: candidate is running; dispatch validation remains pending" >&2
}

keeper_stop_unverified_release() {
  AIUR_RESTART_HANDOFF_ID=""
  AIUR_STOP_FOUND_NOTHING=0
  if [ "$(probe_node_liveness)" = up ]; then
    if ! prepare_restart_handoff; then
      echo "aiur: could not prepare a second handoff; restoring dispatch may interrupt workers" >&2
      AIUR_RESTART_HANDOFF_ID=""
    fi
  fi
  cmd_stop || [ "${AIUR_STOP_FOUND_NOTHING:-0}" -eq 1 ] || return 1
  wait_for_node_name_release "$AIUR_RELEASE_NODE"
}

keeper_flush_decision() {
  local sha
  sha="$(keeper_policy pending-decision "$aiur_keeper_state")" || return 1
  [ -n "$sha" ] || return 0
  [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || return 1
  if run_control_rpc "Aiur.AgentControlCLI.command_request(
    question: \"Release $sha failed validation and was rolled back. Keep the restored release while the failure is investigated?\",
    options: [\"keep=Keep the restored release\"], blocking: false, urgency: \"high\",
    executor_id: \"release-keeper\", idempotency_key: \"release-keeper-$sha\")"; then
    keeper_policy decision-delivered "$aiur_keeper_state"
  else
    echo "aiur: could not record the release rollback Command for $sha; will retry on the next keeper check" >&2
    return 1
  fi
}
