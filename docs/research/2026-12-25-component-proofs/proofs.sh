#!/usr/bin/env bash
# proofs.sh LEAN OUT : check the three proofs, then require a named theorem to fail for each weakened rule.
set -euo pipefail
lean=$1 out=$2
here=$(dirname "$(realpath "$0")")
evidence=$here/../2026-12-17-reuse-options/probes/EvidenceScope.lean
mkdir -p "$out"

for file in "$here/ReviewLinks.lean" "$here/AssessRows.lean" "$evidence"; do
  "$lean" -DwarningAsError=true "$file" > "$out/$(basename "$file").log" 2>&1 || { cat "$out/$(basename "$file").log"; exit 1; }
  if grep -q sorryAx "$out/$(basename "$file").log"; then exit 1; fi
  echo "accepted $(basename "$file")"
done

weaken() { # name file theorem-or-text old new
  python3 - "$2" "$out/$1.lean" "$4" "$5" <<'PY'
import sys
source, target, old, new = sys.argv[1:]
text = open(source).read()
assert text.count(old) == 1, (old, text.count(old))
open(target, 'w').write(text.replace(old, new))
PY
  if "$lean" -DwarningAsError=true "$out/$1.lean" > "$out/$1.log" 2>&1; then echo "$1 was accepted"; exit 1; fi
  grep -qE "$3" "$out/$1.log" || { cat "$out/$1.log"; exit 1; }
  echo "rejected $1"
}
links=$here/ReviewLinks.lean rows=$here/AssessRows.lean
weaken any-pr "$links" "exception_is_scoped.*sorryAx" ' && decide (r.pr = some f.pr)

-- true' '

-- true'
weaken link-exempts "$links" "links_only_strengthen.*sorryAx" 'def exempt (f : Fixed) (_links : List Link) : Bool :=
  f.rules.any fun r => !r.required && decide (f.ticket = some r.ticket)' 'def exempt (f : Fixed) (links : List Link) : Bool :=
  f.rules.any fun r => !r.required && (decide (f.ticket = some r.ticket) || linked f links r.ticket)'
weaken foreign-link "$links" "foreign_links_ignored.*sorryAx" 'links.any fun l => decide (l.repo = f.repo) && decide (l.ticket = t)

def' 'links.any fun l => decide (l.ticket = t)

def'
weaken any-checker "$rows" "(passed_is_exact_and_latest|unrelated_ignored).*sorryAx" 'judge (all.filter fun r => decide (r.scope = need))' 'judge (all.filter fun r => decide ({ r.scope with checker := need.checker } = need))'
weaken old-success "$rows" "passed_is_exact_and_latest.*sorryAx" 'rows.find? fun r => rows.all fun s => decide (s.id = r.id) || before s r' 'rows.find? fun r => decide (r.result = .pass)'
for field in plan kind; do weaken "scope-$field" "$evidence" 'is false' "decide (got.$field = need.$field)" true; done
