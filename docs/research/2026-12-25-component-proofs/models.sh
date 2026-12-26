#!/usr/bin/env bash
# models.sh JAVA TLA_JAR OUT : run every TLC case. Each deliberate failure must name its property.
set -euo pipefail
java=$1 jar=$2 out=$3
here=$(dirname "$(realpath "$0")")
mkdir -p "$out"
cp "$here"/*.tla "$here/../2026-12-17-reuse-options/probes/RunnerRecovery.tla" "$out/"

run() { # name module constants properties expected-violation [extra TLC flags]
  local name=$1 module=$2 constants=$3 rules=$4 broken=$5 code=0
  shift 5
  { printf '%s\n' "$constants"; printf '%s\n' "$rules"; echo 'CHECK_DEADLOCK FALSE'; } > "$out/$name.cfg"
  (cd "$out" && "$java" -Xmx2g -XX:+UseParallelGC -cp "$jar" tlc2.TLC -workers 1 -metadir "$out/meta-$name" \
    -config "$name.cfg" "$@" "$module.tla") > "$out/$name.log" 2>&1 || code=$?
  if [ -z "$broken" ]; then
    [ "$code" = 0 ] && grep -q '^Model checking completed. No error' "$out/$name.log" || { tail -30 "$out/$name.log"; exit 1; }
    echo "holds    $name: $(grep -E 'distinct states found' "$out/$name.log" | tail -1)"
  else
    grep -qE "(Invariant|property|Action property) $broken (is|was) violated|Action property .*violated" "$out/$name.log" && [ "$code" != 0 ] ||
      { tail -30 "$out/$name.log"; exit 1; }
    echo "violated $name: $broken in $(grep -cE '^State [0-9]+:' "$out/$name.log") states"
  fi
}

a='AtMostOneAdmission OnePayload LostReplyIsRecovered'
attempt() { printf 'SPECIFICATION Spec\nCONSTANTS Conditional = %s SavedFirst = %s' "$1" "$2"; }
run attempt-guarded AttemptAdmission "$(attempt TRUE TRUE)" "INVARIANT $a" ''
run attempt-unconditional AttemptAdmission "$(attempt FALSE TRUE)" 'INVARIANT AtMostOneAdmission' AtMostOneAdmission
run attempt-grant-first AttemptAdmission "$(attempt TRUE FALSE)" 'INVARIANT LostReplyIsRecovered' LostReplyIsRecovered
run attempt-reachable AttemptAdmission "$(attempt TRUE TRUE)" 'INVARIANT NothingAdmitted' NothingAdmitted
run attempt-stale-grant AttemptAdmission "$(attempt TRUE TRUE)" 'PROPERTY GrantHeldAtWrite' GrantHeldAtWrite

c='INVARIANT Exclusive OneWinner KidsDisjoint
PROPERTY GenerationsGrow ReceiptsStay'
claim() { printf 'SPECIFICATION Spec\nCONSTANTS Atomic = %s Overlap = %s TimeBack = %s' "$1" "$2" "$3"; }
run claim-guarded ClaimGrants "$(claim TRUE TRUE FALSE)" "$c" '' -dump dot "$out/claim.dot"
run claim-split ClaimGrants "$(claim FALSE TRUE FALSE)" 'INVARIANT OneWinner' OneWinner
run claim-no-overlap ClaimGrants "$(claim TRUE FALSE FALSE)" 'INVARIANT Exclusive' Exclusive
run claim-clock-back ClaimGrants "$(claim TRUE TRUE TRUE)" 'INVARIANT Exclusive' Exclusive
run claim-second-owner ClaimGrants "$(claim TRUE TRUE FALSE)" 'INVARIANT NoSecondOwner' NoSecondOwner
run claim-parallel ClaimGrants "$(claim TRUE TRUE FALSE)" 'INVARIANT NoSharedWork' NoSharedWork

# The later provider-start question (#9063), unchanged from the earlier probe.
start() { printf 'INIT Init\nNEXT Next\nCONSTANT Mode = "%s"' "$1"; }
run start-observe RunnerRecovery "$(start observe)" 'INVARIANT AtMostOne HonestLookup' ''
run start-keyed RunnerRecovery "$(start keyed)" 'INVARIANT AtMostOne HonestLookup' ''
run start-blind RunnerRecovery "$(start blind)" 'INVARIANT AtMostOne' AtMostOne
run start-missing RunnerRecovery "$(start missing)" 'INVARIANT AtMostOne' AtMostOne
run start-stalled RunnerRecovery "$(start observe)" 'INVARIANT AlwaysStarted' AlwaysStarted
