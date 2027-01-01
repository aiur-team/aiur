#!/usr/bin/env bash
# tests-deliveries.sh LEAN COMPONENTS OUT : check the theorems, replay their table, then require every fault to be caught.
set -euo pipefail
lean=$1 components=$(realpath "$2") out=$3
here=$(dirname "$(realpath "$0")")
old=$here/../2026-12-25-component-proofs
assess=group-testing/src/assess.ts
[[ $("$lean" --version) == *'version 4.37.1,'*'commit 6be762c4573d467cf3159beda61a8e74cc269a36,'* ]] || { echo 'use Lean 4.37.1'; exit 1; }
[[ $(node --version) == v24.* ]] || { echo 'use Node 24'; exit 1; }
mkdir -p "$out"; out=$(realpath "$out")
[ -z "$(ls -A "$out")" ] || { echo 'OUT must be empty'; exit 1; }
# The log must report exactly these theorems, each once, all with standard axioms and none with a sorry.
named() { tr -s '\n ' ' ' < "$1" | grep -oE "'[^']+' $2" | cut -d"'" -f2 | sort; } # log ending
sound() { # log theorem...
  local log=$1 a='(propext|Classical\.choice|Quot\.sound)' want
  shift
  want=$(printf '%s\n' "$@" | sort)
  [ "$(named "$log" "(does not depend on any axioms|depends on axioms: \[$a(, $a)*\])")" = "$want" ] &&
    [ "$(named "$log" '(does not depend|depends) on')" = "$want" ]
}

# Lean compiles a module only below its working directory.
cp "$old/AssessRows.lean" "$here/TestsDeliveries.lean" "$out/"
cd "$out"
export LEAN_PATH=$out
"$lean" -DwarningAsError=true -o AssessRows.olean AssessRows.lean > AssessRows.log
P4_TABLE=$out/table "$lean" -DwarningAsError=true TestsDeliveries.lean > "$out/proof.log" || { cat "$out/proof.log"; exit 1; }
theorems=(accepted_iff delivery_is_a_set redelivery_counts_once arrival_order_is_irrelevant
  history_keeps_each_once changed_copy_refuses disputed_delivery_blocks pass_over_failure_is_a_later_run)
sound "$out/proof.log" "${theorems[@]/#/AssessRows.}" || { echo 'not each of the eight theorems once'; exit 1; }
echo "accepted 8 theorems"
# Node also exits 0 for an empty script, so require the complete counts.
node "$here/tests-deliveries.mts" "$components/$assess" "$out/table" | tee "$out/replay"
printf '%s\n' 'exhaustive: 191042 comparisons, 0 differences' \
  'sampled: 100000 shuffles with repeats, 80498 accepted batches, 0 differences' | cmp - "$out/replay"

# For each weaker rule, Lean must prove the named theorem false. The statement is copied word for word from the kept proof.
# Only exit 0 with standard axioms counts, so neither a crash nor a proof that stops working refutes anything.
weaken() { # name theorem old new counterexample
  node "$old/replace.mts" "$here/TestsDeliveries.lean" "$out/$1.0" "$3" "$4"
  node -e '
    const [file, theorem, proof] = process.argv.slice(1), text = require("node:fs").readFileSync(file, "utf8")
    const rules = text.split("\ndef Same "), red = text.match(/^private def red .*$/m)
    const claim = text.match(new RegExp("^theorem " + theorem + " ([^]*?\\)) :\\s([^]*?) := by$", "m"))
    if (rules.length !== 2 || !red || !claim) throw Error("no statement for " + theorem)
    console.log([rules[0], red[0], `theorem refuted : ¬ (∀ ${claim[1]},\n    ${claim[2]}) :=\n  fun claim => ${proof}`, "#print axioms refuted", "end AssessRows"].join("\n"))
  ' "$out/$1.0" "$2" "$5" > "$out/$1.lean"
  "$lean" -DwarningAsError=true -Dlinter.unusedVariables=false "$out/$1.lean" > "$out/$1.log" 2>&1 && sound "$out/$1.log" AssessRows.refuted ||
    { echo "$1: $2 was not proved false"; tail -5 "$out/$1.log"; exit 1; }
  echo "refuted $2 when $1" | tee -a "$out/refuted"
}
weaken repeat-counts history_keeps_each_once 'if p = r then scan rest seen else none' 'if p = r then scan rest (seen ++ [r]) else none' \
  'absurd (claim ok.scope [ok, ok] [ok, ok] (by decide)).1 (by decide)'
weaken changed-copy-ignored changed_copy_refuses 'if p = r then scan rest seen else none' 'scan rest seen' \
  'absurd (claim ok.scope [ok, { ok with result := .fail }] ok { ok with result := .fail } (by decide) (by decide) (by decide) (by decide)) (by decide)'
weaken adjacent-only history_keeps_each_once 'match seen.find? fun p => decide (p.id = r.id) with' 'match seen.getLast?.filter fun p => decide (p.id = r.id) with' \
  'absurd (claim ok.scope [ok, red, ok] [ok, red, ok] (by decide)).1 (by decide)'
[ "$(sort -u "$out/refuted" | wc -l)" = 3 ] || { echo 'not all three weaker rules'; exit 1; }

# The replay must finish, report differences and exit with 3. A crash or a kill, at any point, is never a detected fault.
fault() { # name old new
  mkdir -p "$out/$1/$(dirname "$assess")"
  node "$old/replace.mts" "$components/$assess" "$out/$1/$assess" "$2" "$3"
  local code=0
  node "$here/tests-deliveries.mts" "$out/$1/$assess" "$out/table" > "$out/$1.replay" 2>&1 || code=$?
  [ "$code" = 3 ] || { echo "$1 was not caught, exit $code"; exit 1; }
  grep -E '^exhaustive: 191042 comparisons, [1-9][0-9]* differences$' "$out/$1.replay" | sed "s/^/caught $1 · /" | tee -a "$out/caught" | grep . || { cat "$out/$1.replay"; exit 1; }
}
same="if (!isDeepStrictEqual(prior, row)) return 'invalid_evidence'"
# `jobs -p` forgets a check that already ended, so keep each process ID and ask for its status.
pids=()
finish() {
  for pid in "${pids[@]}"; do wait "$pid"; done
  pids=()
}
fault adjacent-only 'seen.set(row.observationId, row)' 'seen.clear(); seen.set(row.observationId, row)' & pids+=($!)
fault changed-copy-ignored "$same" '' & pids+=($!)
fault repeat-in-history "$same
      continue" "$same
      history.push(row); continue" & pids+=($!)
fault conflict-in-scope-only "$same" "if (row.digest === digest && !isDeepStrictEqual(prior, row)) return 'invalid_evidence'" & pids+=($!)
finish
fault dispute-ignored "if (attempts.has(identity)) return 'unverified'" '' & pids+=($!)
fault missing-order-ignored "if (rows.some(row => row.order === undefined)) return 'unverified'" '' & pids+=($!)
fault failure-hidden 'history.push(row)' "if (row.result !== 'fail') history.push(row)" & pids+=($!)
fault last-arrival-wins 'row.order! > current.order!' 'row.order! >= 0' & pids+=($!)
finish
[ "$(sort -u "$out/caught" | wc -l)" = 8 ] || { echo 'not all eight faulty copies'; exit 1; }
