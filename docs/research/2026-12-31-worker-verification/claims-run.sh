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
for d in real broken/*; do cp "$here/claims-replay.mjs" "$d/replay.mjs"; done # Before any run: a copy over a loaded file can empty it.
# A throw in an exit handler keeps the exit code that the replay chose, so a run must also write nothing to stderr.
# Only Node's ExperimentalWarning is switched off. Any other warning stops the driver.
replay() { # name folder shard exit-code rest-of-line node-option...
  local code=0 file=$out/$1.json
  (cd "$out/$2"; exec node --disable-warning=ExperimentalWarning "${@:6}" replay.mjs "$out/table.txt" "$3" 4) > "$file" 2> "$out/$1.err" || code=$?
  [ ! -s "$out/$1.err" ] || { echo "$1: unexpected diagnostic, exit $code"; cat "$out/$1.err"; return 1; }
  [ "$code" = "$4" ] || { echo "$1: exit $code instead of $4"; return 1; }
  # One complete line from the right shard. The total alone also fits one shard run twice.
  [ "$(wc -l < "$file")" = 1 ] && [ "$(grep -c '' "$file")" = 1 ] &&
    grep -qE '^\{"states":73017,"shard":"'"$3"'/4","checked":[0-9]+,'"$5"'\}$' "$file" || { echo "$1: incomplete output"; head -c 600 "$file"; return 1; }
}
pids=()
for k in 0 1 2 3; do replay real$k real $k 0 '"different":0,"harm":\[\],"outcomes":\{[^{}]+\}' & pids+=($!); done
for p in "${pids[@]}"; do wait "$p"; done # A difference stops here.
grep -ohE '"checked":[0-9]+,"different":[0-9]+,"harm":\[[^]]*\]' real?.json
total=0
for k in 0 1 2 3; do total=$((total + $(sed -E 's/^.*"checked":([0-9]+),.*$/\1/' real$k.json))); done
[ "$total" = 5476275 ] || { echo "incomplete replay: $total"; exit 1; }
# The last control is lastInstant again, with a crash in an exit handler. The same check must refuse it.
one() {
  local rest='"different":[1-9][0-9]*,"harm":\[[^]]*\],"first":\{.+\}' said
  if [ "$1" = late-crash ]; then
    if said=$(replay "$1" broken/lastInstant 0 3 "$rest" --import 'data:text/javascript,process.on("exit",()=>{throw Error("planted after the summary")})')
    then echo 'a late crash was accepted'; exit 1; fi
    [[ $said == 'late-crash: unexpected diagnostic'*'planted after the summary'* ]] || { echo "late crash: $said"; exit 1; }
    echo 'refused a crash after the summary'
  else
    replay "$1" "broken/$1" 0 3 "$rest" && grep -q '"checked":1369125,' "$out/$1.json" || { echo "NOT CAUGHT $1"; exit 1; }
    echo "caught $1 $(grep -oE '"different":[0-9]+,"harm":\[[^]]*\]' "$out/$1.json")"
  fi
}
export out; export -f one replay
{ ls broken; echo late-crash; } | xargs -P 4 -I{} bash -c 'one "$1"' _ {} | tee caught.log
[ "$(sed -n 's/^caught \([^ ]*\) .*/\1/p' caught.log | sort -u | wc -l)" = 6 ] || { echo 'not all six faulty copies'; exit 1; }
grep -q '^refused ' caught.log && cmp late-crash.json lastInstant.json
