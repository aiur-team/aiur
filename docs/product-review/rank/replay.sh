#!/usr/bin/env bash
# Run in a clean V1 checkout with a fresh output directory. The history can be a separate bare Git repository.
set -euo pipefail
test "$#" = 1
case "$1" in /*) ;; *) exit 2 ;; esac
umask 077
base=d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b
test "$(git rev-parse HEAD)" = "$base"
test -z "$(git status --porcelain)"
here=$(cd "$(dirname "$0")" && pwd)
out=$1
history=${HISTORY:-$PWD}
mkdir "$out"
mkdir "$out/consumer" "$out/packs" "$out/tmp"
export TMPDIR="$out/tmp"
scope=docs/research/2026-12-15-aiur-v1-component-review/implementation
printf '%s\n' \
  "b3cbad3d43c0e5067f8eda419fb5851bd37537298843fe4bdaa96cef904c91d3  $scope/graph.json" \
  "67a54f68ca3148d472e3580affafc93cb08340139f4ad118ca067c394da7c6ab  $scope/tracker.json" \
  "a811ed556656cbc5bfb6441ec527ae1a501402519ca8705734573813d5a1a75b  $scope/launch/order.json" \
  'b06e80592a1c1d35088ee6363084b1be5dc41c8fee649bc9caa85f6a0010b24f  components/donate/project.json' | sha256sum -c -
# Need a parent for the oldest diff. Never treat the shallow edge as a file addition.
test "$(git --no-lazy-fetch -C "$history" rev-list --max-count=665 --first-parent --count "$base")" = 665
git --no-lazy-fetch -C "$history" log "$base" --first-parent --no-renames --max-count=664 \
  --format='@%H %ct' --name-status > "$out/landing.txt"
cp "$here"/{open,game}.json "$here"/landings-{1,2,3}.csv "$here"/{compare,evidence}.mjs "$out/consumer/"
node --version
node scripts/packages/pack.mts "$out/packs" group-build-order
(
  cd "$out/consumer"
  printf '%s\n' '2e3cb71e94b2cb54a950606da049c0175d5a9eb852e1aa5a728db25fe10b8016  ../packs/aiur-group-build-order-0.0.0-local.tgz' | sha256sum -c -
  printf '%s\n' '{"private":true,"type":"module"}' > package.json
  npm install --offline --ignore-scripts --no-audit --no-fund --workspaces=false ../packs/*.tgz
)
node "$out/consumer/compare.mjs" "$out/landing.txt" > "$out/results.json"
cmp "$out/results.json" "$here/results.json"
printf '%s\n' 'The installed reader reproduced the recorded comparison.'
