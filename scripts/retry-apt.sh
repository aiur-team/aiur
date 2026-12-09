#!/usr/bin/env bash
# Retry a command that installs Ubuntu packages when the mirror stalls or is mid-sync.
# The command must run apt-get update itself, so each attempt refreshes stale indexes.
set -euo pipefail

attempts=3
log_file="$(mktemp "${TMPDIR:-/tmp}/aiur-apt.XXXXXX")"
trap 'rm -f "$log_file"' EXIT

for ((attempt = 1; attempt <= attempts; attempt++)); do
  if "$@" 2>&1 | tee "$log_file"; then
    exit 0
  else
    status=${PIPESTATUS[0]}
  fi

  if ! grep -Eiq \
    'Failed to fetch|Unable to fetch some archives|Hash Sum mismatch|File has unexpected size|Mirror sync in progress|has no installation candidate|Unable to locate package|Temporary failure resolving|Could not (connect|resolve)|Connection (timed out|reset|failed)|[0-9]{3} +(Not Found|Bad Gateway|Service Unavailable|Gateway Time-?out)' \
    "$log_file"; then
    exit "$status"
  fi

  if ((attempt < attempts)); then
    delay_seconds=$((attempt == 1 ? 15 : 45))
    echo "Ubuntu package download failed (attempt $attempt/$attempts); retrying in ${delay_seconds}s" >&2
    sleep "$delay_seconds"
  fi
done

echo "Ubuntu package install failed after $attempts attempts" >&2
exit "$status"
