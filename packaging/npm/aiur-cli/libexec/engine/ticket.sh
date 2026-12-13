# External claims share the gateway ownership ref and carry an epoch for fencing.
cmd_claim() {
  local verb=claim target="" repo="" ticket="" host="" epoch="" message_id="" action="" json=0 opts
  case "${1:-}" in list|heartbeat|release|ack|resolve) verb="$1"; shift ;; esac
  if [ "$verb" != list ]; then
    target="${1:-}"
    [[ "$target" =~ ^([A-Za-z0-9._-]+/[A-Za-z0-9._-]+)#([1-9][0-9]{0,9})$ ]] || { echo 'aiur: claim expects owner/repo#number' >&2; return 64; }
    repo="${BASH_REMATCH[1]}"; ticket="${BASH_REMATCH[2]}"; shift
  fi
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --host|--message-id) [ "$#" -ge 2 ] || { echo "aiur: $1 requires a value" >&2; return 64; }; if [ "$1" = --host ]; then host="$2"; else message_id="$2"; fi; shift 2 ;;
      --epoch) [ "$#" -ge 2 ] || { echo 'aiur: --epoch requires a value' >&2; return 64; }; epoch="$2"; shift 2 ;;
      --action) [ "$#" -ge 2 ] || { echo 'aiur: --action requires a value' >&2; return 64; }; action="$2"; shift 2 ;;
      --json) json=1; shift ;;
      *) echo "aiur: unknown claim option: $1" >&2; return 64 ;;
    esac
  done
  if [ "$verb" != list ] || [ -n "$host" ]; then
    [[ "$host" =~ ^[A-Za-z0-9_-]{1,64}$ ]] || { echo 'aiur: claim requires a valid --host' >&2; return 64; }
  fi
  if [ "$verb" = heartbeat ] || [ "$verb" = release ] || [ "$verb" = ack ] || [ "$verb" = resolve ]; then
    [[ "$epoch" =~ ^[1-9][0-9]{0,9}$ ]] || { echo 'aiur: claim heartbeat, release, ack and resolve require --epoch' >&2; return 64; }
  elif [ -n "$epoch" ]; then echo 'aiur: --epoch is only valid for heartbeat, release, ack or resolve' >&2; return 64; fi
  if [ "$verb" = ack ] || [ "$verb" = resolve ]; then [[ "$message_id" =~ ^[1-9][0-9]{0,9}$ ]] || { echo 'aiur: claim ack or resolve requires --message-id' >&2; return 64; }; elif [ -n "$message_id" ]; then echo 'aiur: --message-id is only valid for claim ack or resolve' >&2; return 64; fi
  if [ "$verb" = resolve ]; then case "$action" in replay|dismiss) ;; *) echo 'aiur: claim resolve requires --action replay or dismiss' >&2; return 64 ;; esac; elif [ -n "$action" ]; then echo 'aiur: --action is only valid for claim resolve' >&2; return 64; fi
  if [ -n "$repo" ]; then
    if [ -n "${AIUR_PROJECT:-}" ] && [ "${AIUR_PROJECT,,}" != "${repo,,}" ]; then echo 'aiur: claim repository does not match --project' >&2; return 64; fi
    AIUR_PROJECT="$repo"
  fi
  opts="verb: :$verb"
  [ -z "$ticket" ] || opts="$opts, ticket: \"$ticket\", repo: \"$repo\""
  [ -z "$host" ] || opts="$opts, host: \"$host\""
  [ -z "$epoch" ] || opts="$opts, epoch: $epoch"
  [ -z "$message_id" ] || opts="$opts, message_id: $message_id"
  [ -z "$action" ] || opts="$opts, action: :$action"
  [ "$json" -eq 0 ] || opts="$opts, json: true"
  aiur_ticket_project_join opts
  AIUR_CONTROL_COMMAND=claim run_control_rpc "Aiur.AgentControlCLI.claim_ticket([$opts])"
}

# Durable estimate overrides; every unchecked string crosses RPC as base64.
cmd_ticket() {
  case "${1:-}" in
    owner|assign) cmd_ticket_ownership "$@"; return ;;
    reopen) shift; cmd_ticket_reopen "$@"; return ;;
    consolidate) shift; cmd_ticket_consolidate "$@"; return ;;
    find|create|update) cmd_ticket_intake "$@"; return ;;
    estimate) ;;
    *) echo 'aiur: unknown ticket subcommand (expected find, create, update, estimate, reopen, consolidate, owner or assign)' >&2; exit 64 ;;
  esac
  shift
  local id="${1:-}" hours="" reason="" by="cli:${USER:-unknown}" clear=0 json=0 arg opts
  [[ "$id" =~ ^[0-9]+$ ]] && [[ "$id" =~ [1-9] ]] || { echo 'aiur: ticket estimate expects a positive numeric id' >&2; exit 64; }
  shift
  while [ "$#" -gt 0 ]; do
    arg="$1"
    case "$arg" in
      --reason)
        [ "$#" -gt 1 ] || { echo "aiur: --reason requires a value" >&2; exit 64; }
        shift; reason="$1" ;;
      --by)
        [ "$#" -gt 1 ] || { echo "aiur: --by requires a value" >&2; exit 64; }
        shift; by="$1" ;;
      --clear) clear=1 ;;
      --json) json=1 ;;
      -*) echo "aiur: unknown ticket estimate option: $arg" >&2; exit 64 ;;
      *) [ -z "$hours" ] || { echo 'aiur: ticket estimate accepts one hours value' >&2; exit 64; }; hours="$arg" ;;
    esac
    shift
  done
  [[ "$by" =~ ^[A-Za-z0-9._:@-]{1,64}$ ]] || { echo 'aiur: invalid --by actor' >&2; exit 64; }
  if [ -n "$hours" ]; then
    [[ "$hours" =~ ^[0-9]{1,3}(\.(0|00|25|5|50|75))?$ ]] && awk -v hours="$hours" 'BEGIN {exit !(hours > 0 && hours <= 999)}' || {
      echo 'aiur: hours must be a multiple of 0.25 from 0.25 to 999' >&2; exit 64;
    }
    [ "$clear" -eq 0 ] || { echo 'aiur: --clear cannot be combined with hours' >&2; exit 64; }
  fi
  if [ -n "$hours" ] || [ "$clear" -eq 1 ]; then
    [[ "$reason" =~ [^[:space:]] ]] && ! [[ "$reason" =~ [[:cntrl:]] ]] && [ "${#reason}" -le 500 ] || {
      echo 'aiur: --reason requires 1..500 characters without controls' >&2; exit 64;
    }
  elif [ -n "$reason" ]; then
    echo 'aiur: --reason requires hours or --clear' >&2; exit 64
  fi
  # Decimal id is normalized so leading zeros cannot create an invalid Elixir literal.
  id="$(printf '%s' "$id" | sed 's/^0*//')"
  opts="id: $id"
  [ -z "$hours" ] || opts="$opts, hours: \"$hours\""
  [ "$clear" -eq 0 ] || opts="$opts, clear: true"
  if [ -n "$hours" ] || [ "$clear" -eq 1 ]; then
    opts="$opts, reason: Base.decode64!(\"$(encode_control_value "$reason")\"), by: Base.decode64!(\"$(encode_control_value "$by")\")"
  fi
  [ "$json" -eq 0 ] || opts="$opts, json: true"
  run_control_rpc "Aiur.AgentControlCLI.ticket_estimate([$opts])"
}

cmd_ticket_intake() {
  local operation="$1" path="${2:-}" payload project_opts=""
  if [ "$#" -ne 2 ]; then
    printf '%s\n' "usage: aiur ticket $operation <request.json|->" >&2
    return 64
  fi
  if [ -n "${AIUR_AGENT_WORKSPACE:-}" ] && [ "$operation" != find ]; then
    printf '%s\n' 'aiur: worker ticket writes use the aiur_ticket_follow_up tool' >&2
    return 64
  fi
  if [ "$path" = - ]; then
    payload="$(LC_ALL=C head -c 45001)" || return 64
  else
    payload="$(LC_ALL=C head -c 45001 -- "$path")" || return 64
  fi
  if [ "$(printf '%s' "$payload" | wc -c)" -gt 45000 ]; then
    printf '%s\n' 'aiur: ticket request exceeds 45000 bytes' >&2
    return 64
  fi
  aiur_ticket_project_join project_opts
  AIUR_CONTROL_COMMAND="ticket $operation" run_control_rpc "Aiur.ControlCLI.TicketIntake.rpc(\"$operation\", Base.decode64!(\"$(encode_control_value "$payload")\")${project_opts:+, $project_opts})"
}

# `owner <n> [--json]` and `assign <n> --to <gateway> --reason <text> [--force] [--as <id>] [--json]`.
# --force is local and human only: it never crosses --gateway/--instance and never pairs with --as.
cmd_ticket_ownership() {
  local sub="$1" id="${2:-}" to="" reason="" as="" force=0 json=0 arg opts peer_data="" peer_observed_at="" peer_daemon_key="" encoded_projects="" peer_runtime=""
  [[ "$id" =~ ^(pr-)?[1-9][0-9]{0,9}$ ]] || { echo "aiur: ticket $sub expects a positive numeric id or pr-<n>" >&2; exit 64; }
  shift 2
  while [ "$#" -gt 0 ]; do
    arg="$1"
    case "$arg" in
      --json) json=1 ;;
      --force) [ "$sub" = assign ] || { echo "aiur: unknown ticket owner option: $arg" >&2; exit 64; }; force=1 ;;
      --to|--reason|--as)
        [ "$sub" = assign ] || { echo "aiur: unknown ticket owner option: $arg" >&2; exit 64; }
        [ "$#" -gt 1 ] || { echo "aiur: $arg requires a value" >&2; exit 64; }
        shift
        case "$arg" in --to) to="$1" ;; --reason) reason="$1" ;; --as) as="$1" ;; esac ;;
      *) echo "aiur: unknown ticket $sub option: $arg" >&2; exit 64 ;;
    esac
    shift
  done
  opts="ticket: \"$id\""
  [ "$json" -eq 0 ] || opts="$opts, json: true"
  if [ "$sub" = assign ]; then
    if [ "$force" -eq 1 ] && { [ -n "${AIUR_REMOTE_INSTANCE:-}" ] || [ -n "$as" ]; }; then
      echo 'aiur: --force is local and human only' >&2; exit 64
    fi
    [ -n "$to" ] || { echo 'aiur: ticket assign requires --to <gateway>' >&2; exit 64; }
    [[ "$reason" =~ [^[:space:]] ]] && ! [[ "$reason" =~ [[:cntrl:]] ]] && [ "${#reason}" -le 500 ] || {
      echo 'aiur: --reason requires 1..500 characters without controls' >&2; exit 64;
    }
    [ -z "$as" ] || [[ "$as" =~ ^[A-Za-z0-9._-]{1,64}$ ]] || { echo 'aiur: invalid --as executor id' >&2; exit 64; }
    # Fetch a fresh, bounded peer project observation before assigning. The daemon still validates
    # the payload and resolves the configured gateway pin before persisting it.
    peer_runtime="$(remote_js_runtime)"
    if [ -n "$peer_runtime" ] && peer_data="$(gateway_collect "$to" 2>/dev/null)"; then
      peer_data="$(printf '%s' "$peer_data" | "$peer_runtime" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const rows=JSON.parse(s),r=rows[0];if(r?.status!==0)process.exit(1);const m=r.output.match(/^\s*(\{[^\n]*\})/m);if(!m)process.exit(1);const p=JSON.parse(m[1]);if(!Array.isArray(p.projects)||p.projects.length>500||!p.projects.every(x=>typeof x==="string"&&x.length<=256)||typeof p.daemon_key!=="string"||! /^[A-Za-z0-9_-]{1,64}$/.test(p.daemon_key))process.exit(1);process.stdout.write(JSON.stringify({projects:p.projects,observed_at:new Date().toISOString(),daemon_key:p.daemon_key}))}catch{process.exit(1)}})' 2>/dev/null)" || peer_data=""
    fi
    if [ -n "$peer_data" ]; then
      peer_observed_at="$("$peer_runtime" -e 'process.stdout.write(JSON.parse(process.argv[1]).observed_at)' "$peer_data")"
      peer_daemon_key="$("$peer_runtime" -e 'process.stdout.write(JSON.parse(process.argv[1]).daemon_key)' "$peer_data")"
    fi
    # A remote caller is never a human: the daemon may not take the actor from the caller.
    [ -z "${AIUR_REMOTE_INSTANCE:-}" ] || [ -n "$as" ] || as=remote
    opts="$opts, to: Base.decode64!(\"$(encode_control_value "$to")\"), reason: Base.decode64!(\"$(encode_control_value "$reason")\")"
    if [ -n "$peer_data" ]; then
      encoded_projects="$("$peer_runtime" -e 'const p=JSON.parse(process.argv[1]);process.stdout.write(p.projects.map(x=>Buffer.from(x).toString("base64")).join("\n"))' "$peer_data")"
      local project_terms="" project_b64
      while IFS= read -r project_b64; do
        [ -n "$project_b64" ] || continue
        project_terms="${project_terms}${project_terms:+, }Base.decode64!(\"$project_b64\")"
      done <<<"$encoded_projects"
      opts="$opts, peer_projects: [$project_terms], peer_observed_at: Base.decode64!(\"$(encode_control_value "$peer_observed_at")\"), peer_daemon_key: \"$peer_daemon_key\""
    fi
    [ -z "$as" ] || opts="$opts, as: \"$as\""
    [ "$force" -eq 0 ] || opts="$opts, force: true"
  fi
  aiur_ticket_project_join opts
  run_control_rpc "Aiur.AgentControlCLI.ticket_$sub([$opts])"
}

# `ownership migrate --map <prefix>=<gateway> [--map ...] [--apply] [--json]`. Dry run unless --apply.
cmd_ownership() {
  [ "${1:-}" = migrate ] || { echo 'aiur: unknown ownership subcommand (expected migrate)' >&2; exit 64; }
  shift
  local maps="" apply=0 json=0 opts
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --json) json=1 ;;
      --apply) apply=1 ;;
      --map)
        [ "$#" -gt 1 ] || { echo 'aiur: --map requires a value' >&2; exit 64; }
        shift
        maps="$maps${maps:+, }Base.decode64!(\"$(encode_control_value "$1")\")" ;;
      *) echo "aiur: unknown ownership migrate option: $1" >&2; exit 64 ;;
    esac
    shift
  done
  [ -n "$maps" ] || { echo 'aiur: ownership migrate requires --map <prefix>=<gateway>' >&2; exit 64; }
  opts="maps: [$maps]"
  [ "$apply" -eq 0 ] || opts="$opts, apply: true"
  [ "$json" -eq 0 ] || opts="$opts, json: true"
  run_control_rpc "Aiur.AgentControlCLI.ownership_migrate([$opts])"
}

# `reopen <n> --reason <text> [--state todo|rework] [--json]`: reopen a closed ticket and restore its links.
cmd_ticket_reopen() {
  local usage='usage: aiur ticket reopen <id> --reason <text> [--state todo|rework] [--json]'
  local id="${1:-}" reason="" state=todo json=0 by="cli:${USER:-unknown}" opts
  [[ "$id" =~ ^[1-9][0-9]{0,9}$ ]] || { echo 'aiur: ticket reopen expects a positive numeric id' >&2; echo "$usage" >&2; exit 64; }
  shift
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --json) json=1 ;;
      --reason)
        [ "$#" -gt 1 ] || { echo 'aiur: --reason requires a value' >&2; exit 64; }
        reason="$2"; shift ;;
      --state)
        [ "$#" -gt 1 ] || { echo 'aiur: --state requires a value' >&2; exit 64; }
        state="$2"; shift ;;
      *) echo "aiur: unknown ticket reopen option: $1" >&2; exit 64 ;;
    esac
    shift
  done
  [[ "$reason" =~ [^[:space:]] ]] && ! [[ "$reason" =~ [[:cntrl:]] ]] && [ "${#reason}" -le 500 ] || {
    echo 'aiur: ticket reopen requires --reason with 1..500 characters without controls' >&2; echo "$usage" >&2; exit 64;
  }
  case "$state" in todo|rework) ;; *) echo 'aiur: --state must be todo or rework' >&2; exit 64 ;; esac
  opts="id: $id, state: \"$state\", reason: Base.decode64!(\"$(encode_control_value "$reason")\"), by: Base.decode64!(\"$(encode_control_value "$by")\")"
  [ "$json" -eq 0 ] || opts="$opts, json: true"
  run_control_rpc "Aiur.AgentControlCLI.ticket_reopen([$opts])"
}

# `consolidate <a> <b> --reason <text> [--into <n>] [--json]`: fold a confirmed true duplicate into one ticket.
cmd_ticket_consolidate() {
  local usage='usage: aiur ticket consolidate <id> <id> --reason <text> [--into <id>] [--json]'
  local id="${1:-}" other="${2:-}" reason="" into="" json=0 by="cli:${USER:-unknown}" opts
  [[ "$id" =~ ^[1-9][0-9]{0,9}$ && "$other" =~ ^[1-9][0-9]{0,9}$ ]] || { echo 'aiur: ticket consolidate expects two numeric ids' >&2; echo "$usage" >&2; exit 64; }
  shift 2
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --json) json=1 ;;
      --reason)
        [ "$#" -gt 1 ] || { echo 'aiur: --reason requires a value' >&2; exit 64; }
        reason="$2"; shift ;;
      --into)
        [ "$#" -gt 1 ] && [[ "$2" =~ ^[1-9][0-9]{0,9}$ ]] || { echo 'aiur: --into requires a numeric id' >&2; exit 64; }
        into="$2"; shift ;;
      *) echo "aiur: unknown ticket consolidate option: $1" >&2; exit 64 ;;
    esac
    shift
  done
  [[ "$reason" =~ [^[:space:]] ]] && ! [[ "$reason" =~ [[:cntrl:]] ]] && [ "${#reason}" -le 500 ] || {
    echo 'aiur: ticket consolidate requires --reason with 1..500 characters without controls' >&2; echo "$usage" >&2; exit 64;
  }
  opts="id: $id, other: $other, reason: Base.decode64!(\"$(encode_control_value "$reason")\"), by: Base.decode64!(\"$(encode_control_value "$by")\")"
  [ -z "$into" ] || opts="$opts, into: $into"
  [ "$json" -eq 0 ] || opts="$opts, json: true"
  run_control_rpc "Aiur.AgentControlCLI.ticket_consolidate([$opts])"
}

# `rework <n> --reason <text>`: move a ticket back to agent:rework, keep its PR as is, give the worker a turn.
cmd_rework() {
  local usage='usage: aiur rework <id> --reason <text> [--key <key>]'
  local id="${1:-}" reason="" key="" opts=""
  [[ "$id" =~ ^[1-9][0-9]{0,9}$ ]] || { echo 'aiur: rework expects a positive numeric id' >&2; echo "$usage" >&2; exit 64; }
  shift
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --reason)
        [ "$#" -gt 1 ] || { echo 'aiur: --reason requires a value' >&2; exit 64; }
        reason="$2"; shift ;;
      --key)
        [ "$#" -gt 1 ] && [[ "$2" =~ ^[A-Za-z0-9._:-]{1,128}$ ]] || { echo 'aiur: --key requires 1..128 characters from A-Z a-z 0-9 . _ : -' >&2; exit 64; }
        key="$2"; shift ;;
      *) echo "aiur: unknown rework option: $1" >&2; echo "$usage" >&2; exit 64 ;;
    esac
    shift
  done
  [[ "$reason" =~ [^[:space:]] ]] && [ "${#reason}" -le 4000 ] || {
    echo 'aiur: rework requires --reason with 1..4000 characters' >&2; echo "$usage" >&2; exit 64;
  }
  # The reason may hold quotes and newlines, so it crosses the RPC as base64.
  export AIUR_CONTROL_RPC_TIMEOUT_SECONDS=70
  # `--key` makes a retry return the first receipt instead of running again.
  [ -z "$key" ] || opts="key: \"$key\""
  aiur_ticket_project_join opts
  if [ -n "$opts" ]; then
    run_control_rpc "Aiur.AgentControlCLI.rework(\"$id\", Base.decode64!(\"$(encode_control_value "$reason")\"), $opts)"
  else
    run_control_rpc "Aiur.AgentControlCLI.rework(\"$id\", Base.decode64!(\"$(encode_control_value "$reason")\"))"
  fi
}

# `blocker confirm|dismiss <ticket> <blocker>`: the Executor's verdict on a worker-declared blocker.
cmd_blocker() {
  local usage='usage: aiur blocker confirm|dismiss <ticket> <blocker>'
  case "${1:-}" in confirm|dismiss) ;; *) echo "$usage" >&2; exit 64 ;; esac
  [ "$#" -eq 3 ] && [[ "$2" =~ ^[1-9][0-9]{0,9}$ ]] && [[ "$3" =~ ^[1-9][0-9]{0,9}$ ]] || { echo "$usage" >&2; exit 64; }
  run_control_rpc "Aiur.AgentControlCLI.blocker([action: :$1, ticket: \"$2\", blocker: \"$3\"])"
}
