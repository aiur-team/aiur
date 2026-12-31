#!/usr/bin/env bash
# Use the same trusted checkout and toolchain as the creator journey.
set -euo pipefail
test "$#" = 1
case "$1" in /*) ;; *) exit 2 ;; esac
test "$(git rev-parse HEAD)" = d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b
test -z "$(git status --porcelain)"
here=$(cd "$(dirname "$0")" && pwd)
out=$1
test ! -e "$out"
umask 077
node -e "console.log('Playwright',require('playwright/package.json').version)"
bash "$here/../creator-journey/replay.sh" "$out"
export TMPDIR="$out/tmp"
cd "$out/consumer"
cp "$here"/{flight.html,observe.mjs,input.mjs,agree.mjs,judge.mjs} .
node agree.mjs "$out/browser"
node observe.mjs "$out/browser"
node judge.mjs "$out/browser"
cmp "$out/browser/decisions.json" "$here/decisions.json"
cmp "$out/browser/reads.csv" "$here/reads.csv"
printf '%s\n' 'The full local journey, browser probes and Tickets decisions matched.'
