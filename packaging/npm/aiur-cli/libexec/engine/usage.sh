# One launcher module owns the usage namespace and its compatibility aliases.
# @cli-reference aiur usage [<provider>] [--json] [--summary] | Show a shared usage summary with one row per account, or one provider's versioned observation envelope; `--summary` omits the account rows. JSON uses the same envelope as the authenticated API. | aiur usage codex --json
# @cli-reference aiur usage codex --refresh | Queue a Codex usage probe on the running daemon. | aiur usage codex --refresh
cmd_usage() {
  if [ "$#" -eq 2 ] && [ "$1" = codex ] && [ "$2" = --refresh ]; then
    run_control_rpc "Aiur.Usage.CLI.refresh_codex()"
    return $?
  fi

  local provider="" json=false summary=false arg
  for arg in "$@"; do
    case "$arg" in
      --json) [ "$json" = false ] || die "usage accepts --json only once"; json=true ;;
      --summary) summary=true ;;
      --refresh) die "use aiur usage codex --refresh by itself" ;;
      -*) die "usage accepts a provider, --json and --summary" ;;
      *) [ -z "$provider" ] || die "usage accepts one provider"; provider="$arg" ;;
    esac
  done

  if [ -n "$provider" ] && [[ ! "$provider" =~ ^(claude|codex|github|broker|ticket|netlify|openrouter)$ ]]; then
    die "unknown usage provider: $provider"
  fi
  local encoded_provider expression flags="$json"
  [ "$summary" = false ] || flags="$json, true"
  encoded_provider="$(encode_control_value "$provider")"
  expression="Aiur.Usage.CLI.rpc(Base.decode64!(\"$encoded_provider\"), $flags)"
  [ -n "$provider" ] || expression="Aiur.Usage.CLI.rpc(nil, $flags)"
  run_control_rpc "$expression"
}

# @cli-reference aiur capacity [--json] | Show the capacity ("Energy") view: how much work Aiur can still start, per source and account, read from the same policy and ledger dispatch uses. JSON is the `aiur.capacity` v1 contract the authenticated API serves. | aiur capacity --json
cmd_capacity() {
  local json=false arg
  for arg in "$@"; do
    case "$arg" in
      --json) [ "$json" = false ] || die "capacity accepts --json only once"; json=true ;;
      *) die "capacity accepts only --json" ;;
    esac
  done
  run_control_rpc "Aiur.Capacity.View.rpc($json)"
}

usage_alias() {
  local command="$1"
  local replacement provider arg json=false positional="" all=false
  shift
  case "$command" in
    accounts) replacement="aiur usage"; provider="" ;;
    github-cost|github-usage) replacement="aiur usage github"; provider="github" ;;
    ticket-usage) replacement="aiur usage ticket"; provider="ticket" ;;
    *) die "unknown usage alias: $command" ;;
  esac
  echo "aiur: '$command' is deprecated; use '$replacement'" >&2

  # Keep the established GitHub reports during the deprecation release. They
  # expose rankings and the budget/format selectors that the shared snapshot
  # intentionally does not model.
  case "$command" in
    github-cost) cmd_github_cost "$@"; return ;;
    github-usage) cmd_github_usage "$@"; return ;;
  esac

  for arg in "$@"; do
    case "$arg" in
      --json)
        [ "$json" = false ] || die "$command accepts --json only once"
        json=true
        ;;
      --all)
        [ "$command" = accounts ] || die "$command does not accept --all"
        all=true
        ;;
      --*) die "$command does not accept $arg; use $replacement" ;;
      *)
        if [ -z "$positional" ] && { [ "$command" = accounts ] || [ "$command" = ticket-usage ]; }; then
          positional="$arg"
        else
          die "$command accepts at most one positional argument; use $replacement"
        fi
        ;;
    esac
  done

  if [ "$command" = accounts ]; then
    # Keep the old account rows and harness filter during the deprecation release.
    if [ -z "${AIUR_REMOTE_INSTANCE:-}" ]; then
      resolve_release || return $?
      prepare_distribution || die "distribution setup failed; cannot contact aiur"
      resolve_control_identity_from_records
    fi
    if [ -z "${AIUR_REMOTE_INSTANCE:-}" ] && [ "$(probe_node_liveness)" = "down" ]; then
      run_local_cli accounts "$@"
      return
    fi

    local encoded_harness expression
    encoded_harness="$(encode_control_value "$positional")"
    expression="Aiur.Usage.CLI.legacy_accounts($json, Base.decode64!(\"$encoded_harness\"))"
    [ -n "$positional" ] || expression="Aiur.Usage.CLI.legacy_accounts($json, nil)"
    run_control_rpc "$expression"
    return
  fi

  if [ "$command" = ticket-usage ]; then
    [[ "$positional" =~ ^[1-9][0-9]*$ ]] || die "ticket-usage requires a numeric ticket id"
    local encoded_ticket expression
    encoded_ticket="$(encode_control_value "$positional")"
    expression="Aiur.TicketUsageCLI.rpc(Base.decode64!(\"$encoded_ticket\"), json: $json)"
    run_control_rpc "$expression"
    return
  fi

  local args=()
  [ -z "$provider" ] || args+=("$provider")
  [ "$json" = false ] || args+=(--json)
  cmd_usage "${args[@]}"
}
