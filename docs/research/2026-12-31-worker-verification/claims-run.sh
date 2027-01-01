#!/usr/bin/env bash
# claims-run.sh LEAN_BIN CALLER OUT : prove, print the table, replay the installed package, then six faulty copies.
# LEAN_BIN is the bin folder of Lean 4.37.1. CALLER has the packed @aiur/work-claims installed. OUT must be empty.
set -euo pipefail
lean=$(realpath "$1") caller=$(realpath "$2") out=$3 here=$(dirname "$(realpath "$0")")
[[ $("$lean/lean" --version) == *'version 4.37.1,'*'commit 6be762c4573d467cf3159beda61a8e74cc269a36,'* ]] || { echo 'use Lean 4.37.1'; exit 1; }
[[ $(node --version) == v24.* ]] || { echo 'use Node 24'; exit 1; }
mkdir -p "$out"; out=$(realpath "$out"); [ -z "$(ls -A "$out")" ] || { echo 'OUT must be empty'; exit 1; }
# The log must report exactly these theorems, each once, all with standard axioms and none with a sorry.
named() { tr -s '\n ' ' ' < "$1" | grep -oE "'[^']+' $2" | cut -d"'" -f2 | sort; } # log ending
sound() { # log theorem...
  local log=$1 a='(propext|Classical\.choice|Quot\.sound)' want
  shift
  want=$(printf '%s\n' "$@" | sort)
  [ "$(named "$log" "(does not depend on any axioms|depends on axioms: \[$a(, $a)*\])")" = "$want" ] &&
    [ "$(named "$log" '(does not depend|depends) on')" = "$want" ]
}
cp "$here/claims-fence.lean" "$out/ClaimFence.lean"; cp "$here/claims-explore.lean" "$out/Explore.lean"
mkdir "$out/broken"; cp -r "$caller" "$out/real"
cd "$out"
"$lean/lean" -DwarningAsError=true -o ClaimFence.olean -c ClaimFence.c ClaimFence.lean | tee proof.log
sound proof.log ended_generation_never_writes reachable_inv generation_has_one_holder nothing_before_first_sample \
  late_completion_is_history || { echo 'not each of the five theorems once'; exit 1; }
LEAN_PATH=. "$lean/lean" -c Explore.c Explore.lean
"$lean/leanc" -O2 -o explore ClaimFence.c Explore.c
./explore > table.txt
[ "$(wc -l < table.txt)" = 73017 ] || { echo 'not the complete table'; exit 1; }
node "$here/claims-mutate.mjs" "$caller" "$out/broken"
cp "$here/claims-replay.mjs" real/replay.mjs # Once: a copy over a file that Node is loading can empty it.
pids=()
for k in 0 1 2 3; do (cd real; node replay.mjs "$out/table.txt" $k 4) > real$k.json & pids+=($!); done
for p in "${pids[@]}"; do wait "$p"; done # A difference stops here.
grep -ohE '"checked":[0-9]+,"different":[0-9]+,"harm":\[[^]]*\]' real?.json
total=0
for k in 0 1 2 3; do # Each file must come from its own shard. The total alone also fits one shard run twice.
  n=$(sed -nE 's/^.*"shard":"'$k'\/4","checked":([0-9]+),"different":0,"harm":\[\].*$/\1/p' real$k.json 2> /dev/null || true)
  [ "$n" ] || { echo "shard $k of 4 is missing"; exit 1; }
  total=$((total + n))
done
[ "$total" = 5476275 ] || { echo "incomplete replay: $total"; exit 1; }
one() { cp "$2/claims-replay.mjs" "$1/broken/$3/replay.mjs"; cd "$1/broken/$3"; code=0; node replay.mjs "$1/table.txt" 0 4 > "$1/$3.json" || code=$?
  [ "$code" = 3 ] && grep -qE '"checked":1369125,"different":[1-9]' "$1/$3.json" || { echo "NOT CAUGHT $3"; exit 1; }
  echo "caught $3 $(grep -oE '"different":[0-9]+,"harm":\[[^]]*\]' "$1/$3.json")"; }
export -f one
ls broken | xargs -P 4 -I{} bash -c 'one "$@"' _ "$out" "$here" {} | tee caught.log
[ "$(sed -n 's/^caught \([^ ]*\) .*/\1/p' caught.log | sort -u | wc -l)" = 6 ] || { echo 'not all six faulty copies'; exit 1; }
