# Explicit Executor replies in the operator thread. Sourced by aiur-engine.sh.

cmd_executor_thread() {
  local subcommand="${1:-}"
  [ -n "$subcommand" ] || { echo "aiur: executor expects the say subcommand" >&2; exit 64; }
  shift
  case "$subcommand" in
    # @cli-reference aiur executor say TEXT [--attach FILE] | Add a typed message and optional image, audio or video attachments to the operator thread. Repeat --attach for multiple files. | aiur executor say "Screenshot ready" --attach ./screen.png
    say) cmd_executor_say "$@" ;;
    *) echo "aiur: unknown executor command: $subcommand" >&2; exit 64 ;;
  esac
}

cmd_executor_say() {
  local text="" arg expression paths_literal="["
  local -a attachments=()

  while [ "$#" -gt 0 ]; do
    arg="$1"
    case "$arg" in
      --attach)
        [ "$#" -gt 1 ] || { echo "aiur: executor say --attach requires a file path" >&2; exit 64; }
        shift
        attachments+=("$1")
        ;;
      --*) echo "aiur: executor say accepts only --attach <file>" >&2; exit 64 ;;
      *) text="${text:+$text }$arg" ;;
    esac
    shift
  done

  [ -n "$text" ] || { echo "aiur: executor say requires text" >&2; exit 64; }
  for arg in "${attachments[@]}"; do
    [ "$paths_literal" = "[" ] || paths_literal+=", "
    paths_literal+="Base.decode64!(\"$(encode_control_value "$arg")\")"
  done
  paths_literal+="]"
  expression="Aiur.AgentControlCLI.executor_say(Base.decode64!(\"$(encode_control_value "$text")\"), $paths_literal)"
  run_control_rpc "$expression"
}
