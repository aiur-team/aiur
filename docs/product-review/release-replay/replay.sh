#!/usr/bin/env bash
# Run in the trusted checkout. Keep both research folders together outside it.
set -euo pipefail
umask 077
test "$#" = 1
case "$1" in /*) ;; *) exit 2 ;; esac
test "$(git rev-parse HEAD)" = d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b
test -z "$(git status --porcelain)"
here=$(cd "$(dirname "$0")" && pwd)
previous=$(cd "$here/../review-restart" && pwd)
out=$1
mkdir "$out"
mkdir "$out/consumer" "$out/packs" "$out/tmp"
export npm_config_update_notifier=false
export TMPDIR="$out/tmp" npm_config_offline=true npm_config_ignore_scripts=true
export npm_config_cache="$out/npm-cache" npm_config_audit=false npm_config_fund=false
node --version
npm --version
node scripts/packages/pack.mts "$out/packs" group-providers group-runner group-tickets group-triggers \
  group-workflow merge-queue message-delivery repository-mirror request-service review-policy \
  work-claims group-skills group-discovery pr-evidence-check group-testing verify attention-inbox \
  main-branch-health release-automation > "$out/build.log"
cp scripts/packages/cases/{review-cycle,review-post}.handoff.test.mjs "$out/consumer/"
cp "$previous"/{check,coordinator,game,landing,listen,pair,project,unify}.mjs "$out/consumer/"
cp "$here"/*.mjs "$out/consumer/"
cd "$out/consumer"
printf '%s\n' '{"private":true,"type":"module"}' > package.json
npm install --offline --ignore-scripts --no-fund --no-audit --workspaces=false ../packs/*.tgz
node --test review-cycle.handoff.test.mjs review-post.handoff.test.mjs > "$out/cases.log"
node pair.mjs
node unify.mjs
node --no-warnings check.mjs cold no-link > "$out/landing.jsonl"
node --no-warnings build.mjs > "$out/branch.jsonl"
node --no-warnings exercise.mjs > "$out/registry.jsonl"
node --no-warnings serving.mjs > "$out/players.jsonl"
node --no-warnings audit.mjs > "$out/audit.json"
cat "$out"/{branch,registry,players}.jsonl > "$out/results.jsonl"
wc -l "$out"/{landing,branch,registry,players}.jsonl
cmp "$here/landing.jsonl" "$out/landing.jsonl"
cmp "$here/results.jsonl" "$out/results.jsonl"
cmp "$here/audit.json" "$out/audit.json"
cat "$out/audit.json"
printf '%s\n' 'Matched the branch, offline registry and independent local read outcomes.'
