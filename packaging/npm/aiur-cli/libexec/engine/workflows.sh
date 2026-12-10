cmd_workflows() {
  local opts="" verb="${1:-}"
  local usage='Usage: aiur workflows list | instances | start <type> <ticket-id> [--skip <stage>[,<stage>...]] [--review final|stages] | show <ticket-id>'
  case "$verb:$#" in
    list:1) opts="verb: :list" ;;
    instances:1) opts="verb: :instances" ;;
    start:3 | start:5 | start:7)
      opts="verb: :start, type: Base.decode64!(\"$(aiur_b64 "$2")\"), ticket: Base.decode64!(\"$(aiur_b64 "$3")\")"
      shift 3
      while [ $# -gt 0 ]; do
        case "$1" in
          --skip) opts="$opts, skip: Base.decode64!(\"$(aiur_b64 "$2")\")" ;;
          --review)
            case "$2" in final | stages) opts="$opts, review: \"$2\"" ;; *) printf '%s\n' "$usage" >&2; return 64 ;; esac ;;
          *) printf '%s\n' "$usage" >&2; return 64 ;;
        esac
        shift 2
      done ;;
    show:2) opts="verb: :show, ticket: Base.decode64!(\"$(aiur_b64 "$2")\")" ;;
    *) printf '%s\n' "$usage" >&2; return 64 ;;
  esac
  aiur_project_join opts
  run_control_rpc "Aiur.AgentControlCLI.workflows([$opts])"
}
