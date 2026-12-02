# Control verbs: status through commands, cleanup-stale and set. Sourced by aiur-engine.sh.

elixir_list_literal() {
  local first=1 item
  printf '['
  for item in "$@"; do
    [ "$first" -eq 0 ] && printf ', '
    printf '"%s"' "$item"
    first=0
  done
  printf ']'
}

# Parse issue-id targets (e.g. `44 45,46` or `--all`) into parsed_targets/parsed_all.
parsed_targets=()
parsed_all=0
parse_issue_targets() {
  parsed_targets=()
  parsed_all=0
  [ "$#" -gt 0 ] || return 1

  if [ "$#" -eq 1 ] && [ "$1" = "--all" ]; then
    parsed_all=1
    return 0
  fi

  local raw part parts
  for raw in "$@"; do
    [ "$raw" = "--all" ] && return 1
    IFS=',' read -ra parts <<<"$raw"
    for part in "${parts[@]}"; do
      part="$(trim "$part")"
      if [ -z "$part" ] || [[ ! "$part" =~ ^[0-9]+$ ]]; then return 1; fi
      parsed_targets+=("$part")
    done
  done

  [ "${#parsed_targets[@]}" -gt 0 ]
}
# Identify the caller for read-only wake hints. An unnamed remote caller or
# ticket worker cannot be attributed to the daemon's local default principal.
executor_report_rpc() {
  local function="$1" opts="${2:-}" caller="${AIUR_EXECUTOR_ID:-}"
  local AIUR_EXECUTOR_REPORT_FALLBACK=""
  if [ -n "${AIUR_AGENT_WORKSPACE+x}" ] && [ -z "${AIUR_REMOTE_INSTANCE:-}" ]; then
    opts="${opts:+$opts, }as: \"\""
  elif [ -n "$caller" ] && [ -z "${AIUR_AGENT_WORKSPACE+x}" ]; then
    AIUR_EXECUTOR_REPORT_FALLBACK="$function($opts)"
    opts="${opts:+$opts, }as: Base.decode64!(\"$(encode_control_value "$caller")\")"
  fi
  run_control_rpc "$function($opts)"
}

cmd_status() {
  if [ -z "${AIUR_REMOTE_INSTANCE:-}" ]; then
    [ ! -f "$engine_dir/aiur-mise-doctor" ] || bash "$engine_dir/aiur-mise-doctor" --check || true
  fi
  if [ "$#" -eq 0 ]; then
    executor_report_rpc "Aiur.AgentControlCLI.status"
  else
    local handoff=0 json=false arg
    for arg in "$@"; do
      case "$arg" in
        --handoff) handoff=1 ;;
        --json) json=true ;;
        *) die "status accepts [--handoff] [--json]" ;;
      esac
    done
    if [ "$handoff" -eq 0 ]; then
      executor_report_rpc "Aiur.AgentControlCLI.status" "json: true"
      return
    fi
    if [ "$json" = true ]; then
      run_control_rpc "Aiur.Handoff.CLI.report(json: true)"
    else
      local rpc_status=0 diagnostic crash_evidence
      aiur_resolve_identity
      run_control_rpc "Aiur.Handoff.CLI.report(json: false)" || rpc_status=$?
      diagnostic="$(aiur_restart_diagnostic_path)"
      if [ -s "$diagnostic" ]; then
        echo "LAST KEEP-AGENTS RESTART (durable launcher evidence):" >&2
        sed 's/^/  /' "$diagnostic" >&2
      fi
      crash_evidence="$(aiur_restart_crash_evidence_path)"
      if [ -s "$crash_evidence" ]; then
        echo "PREVIOUS DAEMON EXIT EVIDENCE:" >&2
        sed 's/^/  /' "$crash_evidence" >&2
      fi
      return "$rpc_status"
    fi
  fi
}

cmd_pause_resume() {
  local command="$1"
  shift

  local clear_park=0
  if [ "$command" = park ] && [ "${1:-}" = "--clear" ]; then
    clear_park=1
    shift
  fi

  [ "$command" != park ] || { [ "$#" -gt 0 ] && parse_issue_targets "$@" && [ "$parsed_all" -eq 0 ]; } || { echo "aiur: park expects explicit issue IDs (e.g. aiur park 44 45)" >&2; exit 64; }
  local fleet_arg
  for fleet_arg in "$@"; do
    if [ "$fleet_arg" = "--all-gateways" ]; then
      [ -z "${AIUR_PROJECT:-}" ] || { echo "aiur: --project cannot be combined with --all-gateways" >&2; exit 64; }
      [ "$command" != park ] || { echo "aiur: park expects explicit issue IDs (e.g. aiur park 44 45)" >&2; exit 64; }
      [ "$1" = "--all-gateways" ] || { echo "aiur: --all-gateways is its own command" >&2; exit 64; }
      shift
      cmd_fleet_pause "$command" "$@"
      return
    fi
  done
  # Bare `aiur pause` / `aiur resume` (no IDs, no --all) flips the single
  # global pause switch: a daemon-wide halt distinct from per-agent pause.
  if [ "$#" -eq 0 ]; then
    if [ -n "${AIUR_PROJECT:-}" ]; then
      run_control_rpc "Aiur.AgentControlCLI.${command}_project(\"$(printf '%s' "$AIUR_PROJECT" | tr '[:upper:]' '[:lower:]')\")"
    else
      run_control_rpc "Aiur.AgentControlCLI.${command}_global()"
    fi
    return
  fi

  if ! parse_issue_targets "$@"; then
    echo "aiur: $command expects issue IDs or --all (e.g. aiur $command 44 45,46; aiur $command --all; or bare aiur $command for the global switch)" >&2
    exit 64
  fi

  if [ "$parsed_all" -eq 1 ]; then
    [ -z "${AIUR_PROJECT:-}" ] || { echo "aiur: omit --all to $command a whole project with --project" >&2; exit 64; }
    run_control_rpc "Aiur.AgentControlCLI.${command}(:all)"
  else
    local action="$command"
    [ "$clear_park" -eq 0 ] || action=resume
    aiur_ticket_rpc "$action" "$(elixir_list_literal "${parsed_targets[@]}")"
  fi
}

cmd_redispatch() {
  local backend=""
  local backend_seen=0
  local targets=()
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --backend)
        [ "$backend_seen" -eq 0 ] || { echo "aiur: --backend may be specified once" >&2; exit 64; }
        [ "$#" -ge 2 ] || { echo "aiur: --backend requires a configured backend name" >&2; exit 64; }
        backend="$2"
        backend_seen=1
        shift 2
        ;;
      *) targets+=("$1"); shift ;;
    esac
  done
  if [ "${#targets[@]}" -eq 0 ] || ! parse_issue_targets "${targets[@]}" || [ "$parsed_all" -eq 1 ]; then
    echo "aiur: redispatch expects explicit issue IDs (e.g. aiur redispatch 44 45 --backend codex)" >&2
    exit 64
  fi
  if [ "$backend_seen" -eq 1 ] && [[ ! "$backend" =~ ^[A-Za-z0-9.-]+$ ]]; then
    echo "aiur: --backend expects a backend name using letters, digits, dots, or dashes" >&2
    exit 64
  fi
  local literal
  literal="$(elixir_list_literal "${parsed_targets[@]}")"
  if [ "$backend_seen" -eq 1 ]; then
    aiur_ticket_rpc redispatch "$literal, \"$backend\""
  else
    aiur_ticket_rpc redispatch "$literal, nil"
  fi
}

cmd_executor_ownership() {
  local command="$1"
  shift
  local owner="${AIUR_EXECUTOR_OWNER:-${USER:-executor}}"
  owner="$(printf '%s' "$owner" | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9-]/-/g' | sed 's/^-*//; s/-*$//' | cut -c1-30)"
  [ -n "$owner" ] || owner=executor
  if ! parse_issue_targets "$@" || [ "$parsed_all" -eq 1 ]; then
    echo "aiur: $command expects explicit issue IDs (e.g. aiur $command 44 45)" >&2
    exit 64
  fi
  aiur_ticket_rpc "$command" "$(elixir_list_literal "${parsed_targets[@]}"), \"$owner\""
}

# `aiur reset-budget <id>...` — clear the lifetime dispatch latch for one or
# more tickets (the supported exit from the #1453 latch; no JSON hand-editing).
cmd_reset_budget() {
  if ! parse_issue_targets "$@"; then
    echo "aiur: reset-budget expects issue IDs (e.g. aiur reset-budget 44 45,46)" >&2
    exit 64
  fi

  # --all is rejected (exit 64 with guidance) rather than silently no-opping:
  # clearing every ticket's latch at once is not a documented operation and
  # would mask which tickets are structurally stuck (#1453 review P2d).
  if [ "$parsed_all" -eq 1 ]; then
    echo "aiur: reset-budget does not accept --all; name ticket IDs explicitly (e.g. aiur reset-budget 44 45,46)" >&2
    exit 64
  fi

  local expression
  expression="Aiur.AgentControlCLI.reset_budget($(elixir_list_literal "${parsed_targets[@]}"))"
  run_control_rpc "$expression"
}

# Requires the operator to name the exact ticket and generation shown by
# status. The daemon independently verifies the recorded boot proof.
cmd_workspace_recover() {
  [ "$#" -eq 2 ] || { echo "aiur: workspace-recover expects a ticket identifier and generation (e.g. aiur workspace-recover ENG-123 7)" >&2; exit 64; }
  local ticket="$1" generation="$2" encoded
  [[ "$generation" =~ ^[1-9][0-9]*$ ]] || { echo "aiur: workspace-recover generation must be a positive integer" >&2; exit 64; }
  encoded="$(printf '%s' "$ticket" | base64 | tr -d '\n')"
  run_control_rpc "Aiur.AgentControlCLI.recover_workspace(Base.decode64!(\"$encoded\"), $generation)"
}

# `aiur message <issue> <text>` — deliver Executor text to one running agent.
# The text is base64-encoded for the RPC hop so arbitrary content (quotes,
# backslashes, `#{}`, newlines) survives without Elixir-string escaping.
cmd_message() {
  local usage="aiur: message expects an issue ID and text (e.g. aiur message 44 \"ship it\" or aiur message 44 --message-id ID \"ship it\")"
  local message_id="" message_id_given=0

  if [ "${1:-}" = "--status" ]; then
    shift
    if [ "$#" -ne 1 ] || [[ ! "$1" =~ ^[1-9][0-9]*$ ]]; then
      echo "aiur: message --status expects a positive request id" >&2
      exit 64
    fi
    aiur_ticket_rpc message_status "$1"
    return
  fi

  local issue="${1:-}"
  if [ -z "$issue" ] || [[ ! "$issue" =~ ^[0-9]+$ ]]; then
    echo "$usage" >&2
    exit 64
  fi
  shift

  # `--message-id ID` names this send, so a retry after an unknown outcome
  # returns the first copy instead of queueing a second one (#2717).
  case "${1:-}" in
    --message-id)
      [ "$#" -gt 1 ] || { echo "aiur: message --message-id requires a value" >&2; exit 64; }
      message_id="$2"
      message_id_given=1
      shift 2
      ;;
    --message-id=*)
      message_id="${1#--message-id=}"
      message_id_given=1
      shift
      ;;
  esac
  if [ "$message_id_given" = 1 ] && [[ ! "$message_id" =~ ^[A-Za-z0-9._:-]{1,128}$ ]]; then
    echo "aiur: message --message-id must be 1-128 letters, digits, '.', '_', ':' or '-' (it cannot be empty)" >&2
    exit 64
  fi

  local text="$*"
  if [ -z "$text" ]; then
    echo "$usage" >&2
    exit 64
  fi

  local encoded
  encoded="$(printf '%s' "$text" | base64 | tr -d '\n')"
  # The daemon may use one 30 s queue write plus one 30 s keyed lookup to
  # reconcile a boundary timeout. Leave headroom for the CLI's own reply.
  export AIUR_CONTROL_RPC_TIMEOUT_SECONDS=70
  if [ -n "$message_id" ]; then
    aiur_ticket_rpc message "\"$issue\", Base.decode64!(\"$encoded\"), \"$message_id\""
  else
    aiur_ticket_rpc message "\"$issue\", Base.decode64!(\"$encoded\")"
  fi
}

# `aiur agents` — concise one-line-per-agent state + current activity from a
# live node (the headless equivalent of the dashboard / aiur-status skill).
cmd_agents() {
  if [ "$#" -eq 1 ] && [ "$1" = --json ]; then
    executor_report_rpc "Aiur.Handoff.CLI.agents"
  elif [ "$#" -eq 1 ] && [ "$1" = --all ]; then
    executor_report_rpc "Aiur.AgentControlCLI.agents" "all: true"
  else
    [ "$#" -eq 0 ] || die "agents accepts only --all or --json"
    executor_report_rpc "Aiur.AgentControlCLI.agents"
  fi
}

# `aiur ledger` — stale-ticket report from the daemon's event-backed snapshot.
cmd_ledger() {
  [ "$#" -eq 0 ] || die "ledger accepts no arguments"
  run_control_rpc "Aiur.AgentControlCLI.ledger()"
}

# `aiur commands repair` — the one mutation under `commands`: quarantine journal
# records that fail verification and restore write access (#7577).
cmd_commands_repair() {
  case "$*" in
    "") run_control_rpc "Aiur.AgentControlCLI.commands_repair([])" ;;
    --json) run_control_rpc "Aiur.AgentControlCLI.commands_repair([json: true])" ;;
    *) echo "aiur: commands repair only accepts --json" >&2; exit 64 ;;
  esac
}

# `aiur commands` — read the dashboard's retained Decision projection without
# exposing any dispatch or answer mutation path.
cmd_commands() {
  local filter="open" blocking=0 json=0 decision_id="" ticket="" search="" cursor="" limit="" arg
  if [ "${1:-}" = "repair" ]; then
    shift
    cmd_commands_repair "$@"
    return
  fi

  while [ "$#" -gt 0 ]; do
    arg="$1"
    case "$arg" in
      --filter) [ "$#" -gt 1 ] || { echo "aiur: commands --filter requires a value" >&2; exit 64; }; shift; filter="$1" ;;
      --filter=*) filter="${arg#--filter=}" ;;
      --blocking) blocking=1 ;;
      --ticket) [ "$#" -gt 1 ] || { echo "aiur: commands --ticket requires a value" >&2; exit 64; }; shift; ticket="$1" ;;
      --ticket=*) ticket="${arg#--ticket=}" ;;
      --search) [ "$#" -gt 1 ] || { echo "aiur: commands --search requires a value" >&2; exit 64; }; shift; search="$1" ;;
      --search=*) search="${arg#--search=}" ;;
      --cursor) [ "$#" -gt 1 ] || { echo "aiur: commands --cursor requires a value" >&2; exit 64; }; shift; cursor="$1" ;;
      --cursor=*) cursor="${arg#--cursor=}" ;;
      --limit) [ "$#" -gt 1 ] || { echo "aiur: commands --limit requires a value" >&2; exit 64; }; shift; limit="$1" ;;
      --limit=*) limit="${arg#--limit=}" ;;
      --json) json=1 ;;
      -*) echo "aiur: commands received an unknown option: $arg" >&2; exit 64 ;;
      *)
        if [ -n "$decision_id" ]; then
          echo "aiur: commands accepts at most one decision ID" >&2
          exit 64
        fi
        decision_id="$arg"
        ;;
    esac
    shift
  done

  case "$filter" in all|open|blocking|resolved|needs-you|with-executor|from-executor) ;; *) echo "aiur: commands --filter accepts all, open, blocking, resolved, needs-you, with-executor, or from-executor" >&2; exit 64 ;; esac
  [ -z "$limit" ] || { [[ "$limit" =~ ^[1-9][0-9]{0,2}$ ]] && [ "$limit" -le 100 ]; } || { echo "aiur: commands --limit must be between 1 and 100" >&2; exit 64; }
  [ -z "$ticket" ] || [ "$filter" = "all" ] || { echo "aiur: commands --ticket requires --filter all" >&2; exit 64; }
  [ -z "$search" ] || [ "$filter" = "all" ] || { echo "aiur: commands --search requires --filter all" >&2; exit 64; }

  local opts="filter: :$filter"
  case "$filter" in needs-you|with-executor|from-executor) opts="filter: :\"$filter\"" ;; esac
  [ "$blocking" -eq 1 ] && opts="$opts, blocking: true"
  [ "$json" -eq 1 ] && opts="$opts, json: true"
  [ -n "$limit" ] && opts="$opts, limit: $limit"
  local key raw encoded
  for key in decision_id ticket search cursor; do
    raw="${!key}"
    [ -n "$raw" ] || continue
    encoded="$(printf '%s' "$raw" | base64 | tr -d '\n')"
    opts="$opts, $key: Base.decode64!(\"$encoded\")"
  done

  run_control_rpc "Aiur.AgentControlCLI.commands([$opts])"
}

cmd_cleanup_stale() {
  local dry_run=0 arg
  for arg in "$@"; do
    case "$arg" in
      --dry-run) dry_run=1 ;;
      *)
        echo "aiur: cleanup-stale only accepts --dry-run" >&2
        exit 64
        ;;
    esac
  done

  aiur_resolve_identity
  if [ "$dry_run" -eq 1 ]; then
    report_stale_manual_smoke || true
  else
    report_stale_manual_smoke || true
    reap_stale_manual_smoke 1
  fi
}

# Caller evidence for set/unset. A remote call names a project instead of sending a cwd that is a path on another machine.
set_caller_opts() {
  local opts="caller_agent_workspace_env: Base.decode64!(\"$encoded_caller_agent_workspace_env\")"
  [ -n "${AIUR_REMOTE_INSTANCE:-}" ] || opts="caller_cwd: Base.decode64!(\"$encoded_caller_cwd\"), $opts"
  aiur_project_join opts
  SET_CALLER_OPTS="$opts"
}

# `aiur set <key> <value>` — runtime config overrides without editing
# `.aiur/config`. `max-agents` remains the session-only compatibility path.
cmd_set() {
  local key="${1:-}" caller_cwd caller_agent_workspace_env="${AIUR_AGENT_WORKSPACE:-}"
  shift 2>/dev/null || true

  caller_cwd="$(pwd -P)"
  local encoded_caller_cwd encoded_caller_agent_workspace_env
  encoded_caller_cwd="$(printf '%s' "$caller_cwd" | base64 | tr -d '\n')"
  encoded_caller_agent_workspace_env="$(printf '%s' "$caller_agent_workspace_env" | base64 | tr -d '\n')"

  case "$key" in
    --help)
      cat <<'EOF'
Usage: aiur set <key> <json> | --list [--json] | --unset <key>
       aiur set max-agents <n>

Store or remove an allowlisted runtime setting for this Aiur instance.
Local mutations require AIUR_CLIENT_TOKEN with write scope and the config category.
Runtime settings persist across restarts and apply live. `max-agents` is a
session-only concurrent-agent cap and resets when the daemon restarts.

To change `.aiur/config`, edit the file directly. The running daemon checks it
about once a second and reloads valid changes without a restart. Confirm with
`aiur status`; rejected changes keep the last good config and show
`CONFIG RELOAD REJECTED` until a corrected file reloads.
EOF
      exit 0
      ;;
    max-agents)
      local n="${1:-}"
      if [ -z "$n" ] || [[ ! "$n" =~ ^[0-9]+$ ]] || [ "$n" -lt 1 ]; then
        echo "aiur: set max-agents expects a positive integer (e.g. aiur set max-agents 5)" >&2
        exit 64
      fi
      run_control_rpc "Aiur.AgentControlCLI.set_max_agents($n)"
      ;;
    --list)
      if [ "$#" -eq 0 ]; then
        run_control_rpc "Aiur.AgentControlCLI.list_settings()"
      elif [ "$#" -eq 1 ] && [ "$1" = "--json" ]; then
        run_control_rpc "Aiur.AgentControlCLI.list_settings(json: true)"
      else
        echo "aiur: usage: aiur set --list [--json]" >&2
        exit 64
      fi
      ;;
    --unset)
      if [ "$#" -ne 1 ] || [ -z "${1:-}" ]; then
        echo "aiur: usage: aiur set --unset <key>" >&2
        exit 64
      fi
      local unset_key
      unset_key="$(printf '%s' "$1" | base64 | tr -d '\n')"
      set_caller_opts
      aiur_settings_mutation=1 run_control_rpc "Aiur.AgentControlCLI.unset_setting(Base.decode64!(\"$unset_key\"), $SET_CALLER_OPTS)"
      ;;
    "")
      echo "aiur: usage: aiur set <key> <json> | --list [--json] | --unset <key>" >&2
      exit 64
      ;;
    *)
      if [ "$#" -ne 1 ]; then
        echo "aiur: usage: aiur set <key> <json>" >&2
        exit 64
      fi
      local encoded_key encoded_value
      encoded_key="$(printf '%s' "$key" | base64 | tr -d '\n')"
      encoded_value="$(printf '%s' "$1" | base64 | tr -d '\n')"
      set_caller_opts
      aiur_settings_mutation=1 run_control_rpc "Aiur.AgentControlCLI.set_setting(Base.decode64!(\"$encoded_key\"), Base.decode64!(\"$encoded_value\"), $SET_CALLER_OPTS)"
      ;;
  esac
}

cmd_config() {
  local sub="${1:-}" key="" project="" json=false
  [ "$sub" = "explain" ] || { echo "aiur: usage: aiur config explain <key> [--project owner/repo] [--json]" >&2; exit 64; }
  shift
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --json) json=true ;;
      --project) shift; project="${1:-}"; [ -n "$project" ] || { echo "aiur: --project needs owner/repo" >&2; exit 64; } ;;
      -*) echo "aiur: unknown option $1" >&2; exit 64 ;;
      *) [ -z "$key" ] || { echo "aiur: config explain takes one key" >&2; exit 64; }; key="$1" ;;
    esac
    shift
  done
  [ -n "$key" ] || { echo "aiur: usage: aiur config explain <key> [--project owner/repo] [--json]" >&2; exit 64; }
  local opts="json: $json"
  [ -z "$project" ] || opts+=", project: Base.decode64!(\"$(encode_control_value "$project")\")"
  run_control_rpc "Aiur.ControlCLI.ConfigExplain.explain(Base.decode64!(\"$(encode_control_value "$key")\"), $opts)"
}

cmd_listen_mode() {
  local ticket="${1:-}" encoded_args="" arg
  [ -n "$ticket" ] || { echo 'aiur: listen-mode requires a ticket' >&2; exit 64; }
  shift
  for arg in "$@"; do
    [ -z "$encoded_args" ] || encoded_args+=", "
    encoded_args+="Base.decode64!(\"$(encode_control_value "$arg")\")"
  done
  export AIUR_CONTROL_RPC_TIMEOUT_SECONDS=70
  run_control_rpc "Aiur.ListenModeCli.run(Base.decode64!(\"$(encode_control_value "$ticket")\"), [$encoded_args])"
}
