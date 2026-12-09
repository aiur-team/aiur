#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

# Expose failing output as check-run annotations so CI rework can quote it.
guard() {
  if [[ "$mode" != --ci ]]; then
    "$@"
    return
  fi

  local output status=0 line
  output="$(mktemp)"
  "$@" >"$output" 2>&1 || status=$?
  cat "$output"
  if (( status != 0 )); then
    while IFS= read -r line; do
      printf '::error::%s\n' "${line//%/%25}"
    done < <(awk 'NF && !/ baseline keys$/' "$output" | tail -n 3)
  fi
  rm -f "$output"
  return "$status"
}

mode="${1:-}"
guard mise exec -- make -C src lint
guard python3 scripts/generate-reference-tables.py --check
guard python3 scripts/check-config-docs.py
guard bash website/docs-app/scripts/check-cli-reference.sh
guard python3 scripts/check-docker-path-deps.py

toolchain=scripts/components/node_modules
lock=scripts/components/package-lock.json
if [[ ! -f "$toolchain/typescript/package.json" ]] || ! cmp -s "$lock" "$toolchain/.aiur-lock"; then
  guard mise exec -- npm ci --prefix scripts/components --ignore-scripts
  cp "$lock" "$toolchain/.aiur-lock"
fi
guard bash scripts/check-components-ci.sh
guard python3 scripts/check-env-example.py
guard python3 scripts/check-test-isolation.py
guard python3 scripts/check-test-shard-parity.py
guard python3 scripts/check-listener-spec.py
guard mise exec -- node packaging/scripts/check-platform-drift.mjs
guard mise exec -- node scripts/check-aiur-style-duplicates.mjs
