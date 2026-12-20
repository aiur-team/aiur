#!/usr/bin/env bash
# Exercise V0's Linux gate with dummy programs, never a real build.
set -euo pipefail
root=$(cd "$(dirname "$0")/../../../../.." && pwd)
work=$(mktemp -d)
trap 'exec 9>&-; wait; rm -rf -- "$work"' EXIT
mkdir "$work/bin" "$work/locks"
cat > "$work/bin/mix" <<'STUB'
#!/bin/sh
echo "${0##*/} $1" >> "$EVENTS"
STUB
chmod +x "$work/bin/mix"
ln -s mix "$work/bin/cargo"
export EVENTS="$work/events"

# A distinct file description holds the only slot until the two controls finish.
exec 9>"$work/locks/slot-1.lock"
flock -n 9
run_hook() {
  env -i PATH="$work/bin:/usr/bin:/bin" HOME="$work" EVENTS="$EVENTS" \
    HOOK="$root/src/priv/build_gate.bash" AIUR_BUILD_GATE_SLOTS=1 \
    AIUR_BUILD_GATE_LOCK_DIR="$work/locks" AIUR_BUILD_GATE_DIR="$work/gate" \
    AIUR_BUILD_GATE_TIMEOUT_SECONDS=12 bash -c 'source "$HOOK" && "$@"' probe "$@" 9>&-
}
run_hook mix test 9>&- &
worker=$!
for ((n=0; n<100; ++n)); do
  if compgen -G "$work/gate/queue/lease-v2-*" > /dev/null; then break; fi
  sleep 0.05
done
((n < 100))
run_hook mix help
run_hook cargo test
diff -u <(printf '%s\n' 'mix help' 'cargo test') "$EVENTS"
exec 9>&-
wait "$worker"
diff -u <(printf '%s\n' 'mix help' 'cargo test' 'mix test') "$EVENTS"
echo 'V0 Linux hook: mix help and cargo test passed the held slot, mix test waited.'
