#!/usr/bin/env bash
# Use a trusted V1 checkout, a fresh output directory and an absolute path to Lean.
set -euo pipefail
test "$(git rev-parse HEAD)" = de8ecdf30e0984dbba4ee01a7427ee1c9b991b90
test -z "$(git status --porcelain)"
test "$#" = 1
case "$1" in /*) ;; *) exit 2 ;; esac
case "$LEAN" in /*) ;; *) exit 2 ;; esac
here=$(cd "$(dirname "$0")" && pwd)
out=$1
umask 077
mkdir "$out"
mkdir "$out/consumer" "$out/packs" "$out/tmp"
export TMPDIR="$out/tmp"
"$LEAN" --version | grep -F '4.37.1' | grep -F '6be762c4573d467cf3159beda61a8e74cc269a36'
node --version
printf '%s\n' \
  '636b2d7a8841d0c03f6cbb94abd46bb39f391d5607e2ec3cc890a2fb70e2f206  components/group-workflow/round.ts' \
  '75cae45e076cd3f3cba0f57311364e983cb7ff35d1ce746ee897e5c1331a4bfc  components/group-workflow/graph.ts' | sha256sum -c -
cp "$here"/{Audit,Review,Table}.lean "$here"/bad-models.mjs "$out/"
cp "$here"/{controls,compare}.mjs "$out/consumer/"
node scripts/packages/pack.mts "$out/packs" group-workflow
(
  cd "$out/consumer"
  printf '%s\n' '{"private":true,"type":"module"}' > package.json
  npm install --offline --ignore-scripts --no-audit --no-fund --workspaces=false ../packs/*.tgz
)
cd "$out"
export LEAN_PATH="$PWD"
"$LEAN" -DwarningAsError=true -o Review.olean Review.lean
"$LEAN" -DwarningAsError=true Audit.lean > axioms.txt
"$LEAN" -DwarningAsError=true --run Table.lean > oracle.csv
test "$(wc -l < oracle.csv)" = 21828
node bad-models.mjs "$LEAN" > rejected.json
node consumer/compare.mjs < oracle.csv > comparison.json
node consumer/controls.mjs < oracle.csv > controls.json
cat comparison.json
for file in axioms.txt comparison.json controls.json rejected.json
do
  cmp "$file" "$here/$file"
done
sha256sum oracle.csv
printf '%s\n' 'All recorded checks matched.'
