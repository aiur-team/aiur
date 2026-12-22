#!/usr/bin/env bash
# Foreground only. Read GitHub metadata, never start a model or run PR content.
set -euo pipefail
if [[ $# -lt 2 || $# -gt 3 || ! $1 =~ ^[1-9][0-9]*$ || ! $2 =~ ^[1-9][0-9]*$ ||
      ( $# == 3 && $3 != --watch ) ]]; then
  echo 'Usage: bash components/donate/review.sh ISSUE PR [--watch]' >&2
  exit 2
fi
cli="$(dirname -- "${BASH_SOURCE[0]}")/donate.mjs"
if [[ $# == 2 ]]; then
  exec node "$cli" review "$1" "$2"
fi

for ((pollNumber=0; pollNumber<10; pollNumber++)); do
  if ((pollNumber)); then sleep 60; fi
  report=$(node "$cli" review "$1" "$2")
  if ((pollNumber)) && [[ "$report" == "$previous" ]]; then continue; fi
  previous=$report
  marker=$(node -e '
    const {head,base,state,owner} = JSON.parse(require("node:fs").readFileSync(0,"utf8"))
    console.log(head+"@"+base,JSON.stringify([state,owner]))
  ' <<< "$report")
  if ((pollNumber == 0)); then
    first=$marker
    printf '%s\n' "$report"
  elif [[ ${first%% *} != "${marker%% *}" ]]; then
    echo 'Revision changed. Stop and check GitHub.' >&2
    exit 1
  elif [[ "$first" != "$marker" ]]; then
    printf '%s\n' "$report"
    exit 0
  fi
done
echo 'No new owner feedback. Watch ended.' >&2
