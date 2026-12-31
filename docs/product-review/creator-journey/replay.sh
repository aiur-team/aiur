#!/usr/bin/env bash
# Run in the trusted checkout with the two previous research folders beside this one.
set -euo pipefail
umask 077
test "$#" = 1
case "$1" in /*) ;; *) exit 2 ;; esac
test "$(git rev-parse HEAD)" = d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b
test -z "$(git status --porcelain)"
here=$(cd "$(dirname "$0")" && pwd)
previous=$(cd "$here/../review-restart" && pwd)
delivery=$(cd "$here/../release-replay" && pwd)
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
  main-branch-health release-automation group-intake group-tracker group-build-order > "$out/build.log"
cp scripts/packages/cases/{review-cycle,review-post,creator-pickup,creator-order,creator-delivery}.handoff.test.mjs "$out/consumer/"
cp "$previous"/{check,coordinator,game,landing,listen,pair,project,unify}.mjs "$out/consumer/"
cp "$delivery"/*.mjs "$out/consumer/"
cp "$here"/*.mjs "$out/consumer/"

cd "$out/consumer"
printf '%s\n' '{"private":true,"type":"module"}' > package.json
npm install --offline --ignore-scripts --no-fund --no-audit --workspaces=false ../packs/*.tgz
node --test *.handoff.test.mjs > "$out/cases.log"
node pair.mjs
node unify.mjs
node pickup-host.mjs
stop_at() {
  local expected=$1
  local caller=$2
  local rc=0
  node --no-warnings "$caller.mjs" || rc=$?
  test "$rc" = "$expected"
}
stop_at 61 request
stop_at 62 request
node --no-warnings request.mjs > "$out/input.json"
node --no-warnings request.mjs > "$out/recovered.json"
cmp "$out/input.json" "$out/recovered.json"
node --no-warnings connect.mjs
node --no-warnings check.mjs cold no-link > "$out/landing.jsonl"
node --no-warnings build.mjs > "$out/branch.jsonl"
node --no-warnings exercise.mjs > "$out/registry.jsonl"
node --no-warnings serving.mjs > "$out/players.jsonl"
node --no-warnings audit.mjs > "$out/audit.json"
cat "$out"/{branch,registry,players}.jsonl > "$out/results.jsonl"
cmp "$out/results.jsonl" "$delivery/results.jsonl"
cmp "$out/audit.json" "$delivery/audit.json"
node --no-warnings close.mjs alternatives > "$out/choices.jsonl"
stop_at 63 close
node --no-warnings close.mjs > "$out/receipt.json"
node --no-warnings close.mjs > "$out/again.json"
cmp "$out/receipt.json" "$out/again.json"
for f in input.json landing.jsonl choices.jsonl receipt.json; do
  cmp "$here/$f" "$out/$f"
done
cat "$out"/{input,audit,receipt}.json
tail -8 "$out/cases.log"
