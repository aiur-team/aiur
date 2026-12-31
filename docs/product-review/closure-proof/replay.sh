#!/usr/bin/env bash
# Use a trusted V1 checkout, a fresh output directory and an absolute path to Lean.
set -euo pipefail
test "$(git rev-parse HEAD)" = d2faed5f0f98d0d5e08a2a8dacf3b30e1248255b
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
  '72b227b43548b1cc8482d4718a8aecbb019e26ad0949db4eed1721678d36d910  components/group-tickets/src/acceptance.ts' \
  'b8c04b61e0ca8b545af2e953ca48b634149f61171f562e925914083f9538efa2  components/group-tickets/src/close.ts' \
  '07f7567f9ce699da49d4d198be4ab97e6c752a6eec21a48cef9791dab2ef4b4f  components/group-tickets/src/decide.ts' | sha256sum -c -
cp "$here"/{Audit,Promises,Table}.lean "$here"/reject.mjs "$out/"
cp "$here"/{controls,compare,scenarios}.mjs "$out/consumer/"
node scripts/packages/pack.mts "$out/packs" group-tickets
(
  cd "$out/consumer"
  printf '%s\n' '{"private":true,"type":"module"}' > package.json
  npm install --offline --ignore-scripts --no-audit --no-fund --workspaces=false ../packs/*.tgz
)
cd "$out"
export LEAN_PATH="$PWD"
"$LEAN" -DwarningAsError=true -o Promises.olean Promises.lean
"$LEAN" -DwarningAsError=true Audit.lean > axioms.txt
"$LEAN" -DwarningAsError=true --run Table.lean > oracle.csv
test "$(wc -l < oracle.csv)" = 24905
node reject.mjs "$LEAN" > rejected.json
node consumer/compare.mjs < oracle.csv > comparison.json
node consumer/controls.mjs < oracle.csv > controls.json
cat comparison.json
for file in axioms.txt comparison.json controls.json rejected.json
do
  cmp "$file" "$here/$file"
done
printf '%s\n' '13c502ed34a9f55391cd32d568a1bb390c290af9875696f633f48b4350b82145  oracle.csv' | sha256sum -c -
printf '%s\n' 'All recorded checks matched.'
