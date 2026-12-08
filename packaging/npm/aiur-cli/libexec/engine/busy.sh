# Busy-daemon reporting for a control write the daemon may still apply. Sourced by aiur-engine.sh.

set_max_agents_rpc() {
  AIUR_CONTROL_BUSY_CHANGE="max-agents $1"
  AIUR_CONTROL_BUSY_STARTED=$SECONDS
  run_control_rpc "Aiur.AgentControlCLI.set_max_agents($1)"
}

# Reports a timeout of $1 seconds. Returns 1 for commands that did not opt in.
control_report_busy_change() {
  [ -n "${AIUR_CONTROL_BUSY_CHANGE:-}" ] || return 1
  control_rpc_say "aiur: daemon busy, timed out after $1s; the change may still apply (${AIUR_CONTROL_BUSY_CHANGE}). Check with 'aiur status'."
}

# A live node that could not be connected to only counts as a timeout when the
# attempt took long enough to be one; a fast refusal keeps its own diagnosis.
control_report_busy_connect() {
  local elapsed=$((SECONDS - ${AIUR_CONTROL_BUSY_STARTED:-$SECONDS}))
  case "$1" in *:noconnection*) ;; *) return 1 ;; esac
  [ "$elapsed" -ge 5 ] && [ -n "${AIUR_CONTROL_BUSY_CHANGE:-}" ] || return 1
  control_rpc_say "aiur: daemon busy, timed out after ${elapsed}s connecting; the change may not have been sent (${AIUR_CONTROL_BUSY_CHANGE}). Check with 'aiur status', then retry."
}
