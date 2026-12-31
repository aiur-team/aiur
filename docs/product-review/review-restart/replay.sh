#!/usr/bin/env bash
# Run from the named clean trusted checkout. The first argument is a new disposable path.
set -euo pipefail
umask 077
test "$#" = 1
case "$1" in /*) ;; *) exit 2 ;; esac
test "$(git rev-parse HEAD)" = de8ecdf30e0984dbba4ee01a7427ee1c9b991b90
test -z "$(git status --porcelain)"
here=$(cd "$(dirname "$0")" && pwd)
out=$1
mkdir "$out"
mkdir "$out/packs" "$out/consumer" "$out/tmp"
export TMPDIR="$out/tmp"
node --version
node scripts/packages/pack.mts "$out/packs" group-providers group-runner group-tickets group-triggers \
  group-workflow merge-queue message-delivery repository-mirror request-service review-policy \
  work-claims group-skills group-discovery pr-evidence-check group-testing verify attention-inbox > "$out/build.log"
cp scripts/packages/cases/{review-cycle,review-post}.handoff.test.mjs "$out/consumer/"
cp "$here"/{check,coordinator,game,landing,listen,pair,project,unify}.mjs "$out/consumer/"
cd "$out/consumer"
printf '%s\n' '{"private":true,"type":"module"}' > package.json
npm install --offline --cache ../npm-cache --ignore-scripts --no-fund --no-audit --workspaces=false ../packs/*.tgz
node --test review-cycle.handoff.test.mjs review-post.handoff.test.mjs > "$out/cases.log"
node pair.mjs
node unify.mjs
node --no-warnings check.mjs > "$out/results.jsonl"
cmp "$here/results.jsonl" "$out/results.jsonl"
wc -l "$out/results.jsonl"
printf '%s\n' 'Reproduced the two installed cases and all 13 local restart scenarios.'
