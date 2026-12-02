#!/usr/bin/env bash
set -euo pipefail
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tsc="$repo/scripts/components/node_modules/.bin/tsc"
if [[ ! -x "$tsc" ]]; then
  echo "TypeScript compiler is missing; run scripts/setup first" >&2
  exit 1
fi
"$tsc" --project "$repo/scripts/ticket-ledger/tsconfig.json"
node --test "$repo/scripts/ticket-ledger/engine.test.mjs"
