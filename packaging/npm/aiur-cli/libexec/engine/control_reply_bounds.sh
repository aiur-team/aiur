# Bounds control RPC reply files and enforces the command deadline.
control_rpc_watchdog() {
  local pid="$1" grouped="$2" timeout="$3" timeout_file="$4"
  local output_file="$5" output_limit_file="$6" max_output_bytes="$7" started="$SECONDS" size
  while kill -0 "$pid" 2>/dev/null; do
    size="$(wc -c <"$output_file" 2>/dev/null || printf '0')"
    size="${size//[[:space:]]/}"
    if [[ "$size" =~ ^[0-9]+$ ]] && [ "$size" -ge "$max_output_bytes" ]; then
      : >"$output_limit_file"
      kill_control_rpc_process "$pid" "$grouped"
      return 0
    fi
    if [ "$((SECONDS - started))" -ge "$timeout" ]; then
      : >"$timeout_file"
      kill_control_rpc_process "$pid" "$grouped"
      return 0
    fi
    sleep 0.1
  done
}
