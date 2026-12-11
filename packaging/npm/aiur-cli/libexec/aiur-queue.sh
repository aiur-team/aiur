# Queue commands shared by the installed CLI and aiurdev.
declare -F aiur_project_join >/dev/null || source "$(dirname "${BASH_SOURCE[0]}")/engine/project.sh"
queue_usage_error() { echo "aiur: queue $*" >&2; exit 64; }
queue_verbs='expects show, add, set, remove, reorder, order, hold, release, recover, or clear'
queue_string() { printf 'Base.decode64!("%s")' "$(printf '%s' "$1" | base64 | tr -d '\n')"; }
queue_workspace_guard() {
  if [ -n "${AIUR_AGENT_WORKSPACE:-}" ] || [[ "$PWD" == */aiur-workspaces/* ]] ||
     [[ "${AIUR_PROJECT_ROOT:-}" == */aiur-workspaces/* ]] || [[ "${AIUR_REPO_ROOT:-}" == */aiur-workspaces/* ]]; then
    echo 'aiur queue changes are blocked inside agent workspaces' >&2
    exit 64
  fi
}

cmd_queue() {
  local verb="${1:-}" json=0 queue="" after="" at="" to="" rank="" root="" feature="" epic="" start_on="" opts="" id status=0 force=0 remove_markers=0 yes=0
  local ids=() arg
  local effort_weight=""
  for arg in "$@"; do
    case "$arg" in -h|--help) echo "aiur: queue $queue_verbs"; return 0 ;; esac
  done
  case "$verb" in
    show|order) ;;
    add|set|remove|reorder|hold|release|recover|clear) queue_workspace_guard ;;
    *) queue_usage_error "$queue_verbs" ;;
  esac
  shift
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --force) [ "$verb" = recover ] && [ "$force" -eq 0 ] || queue_usage_error '--force requires recover'; force=1 ;;
      --remove-markers) [ "$verb" = clear ] && [ "$remove_markers" -eq 0 ] || queue_usage_error '--remove-markers requires clear'; remove_markers=1 ;;
      --yes) [ "$verb" = clear ] && [ "$yes" -eq 0 ] || queue_usage_error '--yes requires clear'; yes=1 ;;
      --json) { [ "$verb" = show ] || [ "$verb" = add ]; } || queue_usage_error '--json requires show or add'; json=1 ;;
      --queue)
        [ "$#" -ge 2 ] && [ -n "$2" ] && [[ "$2" != -* ]] || queue_usage_error '--queue requires a name'
        case "$verb" in show|add|hold|release) ;; *) queue_usage_error "--queue is not valid for $verb" ;; esac
        [ -z "$queue" ] || queue_usage_error 'duplicate --queue'
        queue="$2"; shift ;;
      --start-on)
        { [ "$verb" = add ] || [ "$verb" = set ]; } && [ "$#" -ge 2 ] && [ -z "$start_on" ] || queue_usage_error '--start-on requires add or set and a trigger'
        case "$2" in
          issue_closed|pr_merged|pr_approved|pr_ci_green|pr_opened) ;;
          default) [ "$verb" = set ] || queue_usage_error 'default requires queue set' ;;
          *) queue_usage_error '--start-on must be one of: issue_closed, pr_merged, pr_approved, pr_ci_green, pr_opened (set also accepts default)' ;;
        esac
        start_on="$2"; shift ;;
      --effort-weight)
        [ "$verb" = set ] && [ "$#" -ge 2 ] && [[ "$2" =~ ^[1-9][0-9]*$ ]] && [ -z "$effort_weight" ] || queue_usage_error '--effort-weight requires set and a positive integer'
        effort_weight="$2"; shift ;;
      --after)
        [ "$verb" = add ] && [ "$#" -ge 2 ] && [[ "$2" =~ ^[1-9][0-9]*$ ]] && [ -z "$after" ] || queue_usage_error '--after requires add and a positive ticket ID'
        after="$2"; shift ;;
      --at)
        [ "$verb" = add ] && [ "$#" -ge 2 ] && [[ "$2" =~ ^(0|[1-9][0-9]*)$ ]] && [ -z "$at" ] || queue_usage_error '--at requires add and a non-negative position'
        at="$2"; shift ;;
      --rank)
        [ "$verb" = add ] && [ "$#" -ge 2 ] && [[ "$2" =~ ^(0|[1-9][0-9]*)$ ]] && [ -z "$rank" ] || queue_usage_error '--rank requires add and a non-negative position'
        rank="$2"; shift ;;
      --to)
        { [ "$verb" = reorder ] || [ "$verb" = order ]; } && [ "$#" -ge 2 ] && [[ "$2" =~ ^(0|[1-9][0-9]*)$ ]] && [ -z "$to" ] || queue_usage_error '--to requires reorder or order and a non-negative position'
        to="$2"; shift ;;
      --build-order)
        [ "$verb" = add ] && [ "$#" -ge 2 ] && [[ "$2" =~ ^[1-9][0-9]*$ ]] && [ -z "$root" ] || queue_usage_error '--build-order requires add and a positive root ID'
        root="$2"; shift ;;
      --feature)
        [ "$verb" = add ] && [ "$#" -ge 2 ] && [ -n "$2" ] && [[ "$2" != -* ]] && [ -z "$feature" ] || queue_usage_error '--feature requires add and a feature slug'
        feature="$2"; shift ;;
      --epic)
        [ "$verb" = add ] && [ "$#" -ge 2 ] && [ -n "$2" ] && [[ "$2" != -* ]] && [ -z "$epic" ] || queue_usage_error '--epic requires add and an epic slug'
        epic="$2"; shift ;;
      -*) queue_usage_error "received an unknown argument: $1" ;;
      *)
        if [ "$verb" = set ] || [ "$verb" = order ]; then
          [ -z "$queue" ] && [ -n "$1" ] || queue_usage_error "$verb requires exactly one queue name"
          queue="$1"; shift; continue
        fi
        [[ "$1" =~ ^[1-9][0-9]*$ ]] || queue_usage_error "invalid ticket ID: $1"
        for id in "${ids[@]}"; do [ "$id" != "$1" ] || queue_usage_error "duplicate ticket ID: $1"; done
        ids+=("$1") ;;
    esac
    shift
  done
  case "$verb" in
    show) [ "${#ids[@]}" -eq 0 ] || queue_usage_error 'show does not take ticket IDs' ;;
    add)
      if [ -n "$root" ]; then
        [ "${#ids[@]}" -eq 0 ] && [ -z "$after$at$feature$epic" ] || queue_usage_error '--build-order cannot be combined with ticket IDs, --after, --at, --feature, or --epic'
      elif [ -n "$feature" ]; then
        [ "${#ids[@]}" -eq 0 ] && [ -z "$after$at$epic" ] || queue_usage_error '--feature cannot be combined with ticket IDs, --after, --at, or --epic'
      elif [ -n "$epic" ]; then
        [ "${#ids[@]}" -eq 0 ] && [ -z "$after$at" ] || queue_usage_error '--epic cannot be combined with ticket IDs, --after, or --at'
      else
        [ "${#ids[@]}" -gt 0 ] || queue_usage_error 'add requires ticket IDs, --build-order, --feature, or --epic'
      fi ;;
    order)
      { [ -z "$queue$to" ]; } || { [ -n "$queue" ] && [ -n "$to" ]; } || queue_usage_error 'order requires a queue name and --to POS, or no arguments'
      [ -z "$queue" ] || queue_workspace_guard ;;
    set) [ -n "$queue" ] && { { [ -n "$start_on" ] && [ -z "$effort_weight" ]; } || { [ -z "$start_on" ] && [ -n "$effort_weight" ]; }; } || queue_usage_error 'set requires a queue name and either --start-on or --effort-weight' ;;
    recover) [ "${#ids[@]}" -eq 0 ] || queue_usage_error 'recover does not take ticket IDs' ;;
    clear)
      [ "${#ids[@]}" -eq 0 ] && [ "$remove_markers" -eq 1 ] || queue_usage_error 'clear requires --remove-markers and no ticket IDs'
      [ "$yes" -eq 1 ] || { echo 'aiur: queue clear requires --yes; removes all queue membership and markers, keeping todo' >&2; exit 1; } ;;
    remove) [ "${#ids[@]}" -gt 0 ] || queue_usage_error 'remove requires ticket IDs' ;;
    reorder) [ "${#ids[@]}" -eq 1 ] && [ -n "$to" ] || queue_usage_error 'reorder requires one ticket ID and --to POS' ;;
    hold|release)
      { [ "${#ids[@]}" -eq 1 ] && [ -z "$queue" ]; } ||
        { [ "${#ids[@]}" -eq 0 ] && [ -n "$queue" ]; } || queue_usage_error "$verb requires one ticket ID or --queue NAME" ;;
  esac
  [ -z "$rank" ] || [ -n "$queue" ] || [ -n "$feature" ] || [ -n "$epic" ] || queue_usage_error '--rank requires --queue NAME, --feature SLUG, or --epic SLUG'
  if [ "$verb" != show ]; then
    opts="verb: :$verb, caller_agent_workspace: $(queue_string "${AIUR_AGENT_WORKSPACE:-}")"
  fi
  [ "$force" -eq 1 ] && opts="$opts, force: true"
  [ "$remove_markers" -eq 1 ] && opts="$opts, remove_markers: true"
  [ "$yes" -eq 1 ] && opts="$opts, yes: true"
  [ "$json" -eq 1 ] && opts="${opts:+$opts, }json: true"
  [ -n "$queue" ] && opts="${opts:+$opts, }queue: $(queue_string "$queue")"
  [ -n "$start_on" ] && opts="$opts, start_on: $(queue_string "$start_on")"
  [ -n "$effort_weight" ] && opts="$opts, effort_weight: $effort_weight"
  [ -n "$root" ] && opts="$opts, build_order: $root"
  [ -n "$feature" ] && opts="$opts, feature: $(queue_string "$feature")"
  [ -n "$epic" ] && opts="$opts, epic: $(queue_string "$epic")"
  [ -n "$after" ] && opts="$opts, after: \"$after\""
  [ -n "$at" ] && opts="$opts, at: $at"
  [ -n "$rank" ] && opts="$opts, rank: $rank"
  [ -n "$to" ] && opts="$opts, to: $to"
  if [ "${#ids[@]}" -gt 0 ]; then
    opts="$opts, ids: ["
    for id in "${ids[@]}"; do opts="$opts\"$id\","; done
    opts="${opts%,}]"
  fi
  if [ "$verb" = add ] || [ "$verb" = remove ]; then
    AIUR_CONTROL_RPC_TIMEOUT_SECONDS="$(todo_rpc_seconds "${#ids[@]}" 0)"
  elif [ "$verb" = set ] && ! [[ "${AIUR_CONTROL_RPC_TIMEOUT_SECONDS:-}" =~ ^[1-9][0-9]*$ ]]; then
    AIUR_CONTROL_RPC_TIMEOUT_SECONDS=30
  fi
  aiur_project_join opts
  AIUR_CONTROL_COMMAND="queue $verb" run_control_rpc "Aiur.AgentControlCLI.queue([$opts])" || status=$?
  if [ "$status" -eq 124 ]; then echo 'aiur: queue outcome unknown; run aiur queue show before retrying' >&2; fi
  return "$status"
}
