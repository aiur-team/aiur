cmd_workflows() {
  local opts="" verb="${1:-}"
  case "$verb:$#" in
    list:1) opts="verb: :list" ;;
    instances:1) opts="verb: :instances" ;;
    start:3) opts="verb: :start, type: Base.decode64!(\"$(aiur_b64 "$2")\"), ticket: Base.decode64!(\"$(aiur_b64 "$3")\")" ;;
    start:5)
      [ "$4" = "--skip" ] || { printf '%s\n' 'Usage: aiur workflows start <type> <ticket-id> [--skip <stage>[,<stage>...]]' >&2; return 64; }
      opts="verb: :start, type: Base.decode64!(\"$(aiur_b64 "$2")\"), ticket: Base.decode64!(\"$(aiur_b64 "$3")\"), skip: Base.decode64!(\"$(aiur_b64 "$5")\")" ;;
    show:2) opts="verb: :show, ticket: Base.decode64!(\"$(aiur_b64 "$2")\")" ;;
    *) printf '%s\n' 'Usage: aiur workflows list | instances | start <type> <ticket-id> [--skip <stage>[,<stage>...]] | show <ticket-id>' >&2; return 64 ;;
  esac
  aiur_project_join opts
  run_control_rpc "Aiur.AgentControlCLI.workflows([$opts])"
}
