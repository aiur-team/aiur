#!/usr/bin/env bash
# broken.sh COMPONENTS OUT : copies of the components, each with one deliberate mistake.
set -euo pipefail
from=$1 out=$2
broken() { # name file old new
  mkdir -p "$out/$1/$(dirname "$2")"
  python3 - "$from/$2" "$out/$1/$2" "$3" "$4" <<'PY'
import sys
source, target, old, new = sys.argv[1:]
text = open(source).read()
assert text.count(old) == 1, (source, old, text.count(old))
open(target, 'w').write(text.replace(old, new))
PY
}
policy=review-policy/policy.ts assess=group-testing/src/assess.ts attempt=group-runner/src/attempt.ts claim=work-claims/src/claim.ts
broken review-any-pr $policy "rule.mode === 'off' && rule.ticket === ticket && rule.pr === pr" "rule.mode === 'off' && rule.ticket === ticket"
broken review-link-exempts $policy "rule.mode === 'off' && rule.ticket === ticket && rule.pr === pr" "rule.mode === 'off' && (rule.ticket === ticket || linked.has(rule.ticket)) && rule.pr === pr"
broken review-foreign-link $policy 'link.repository === repository' 'link.repository'
broken evidence-kind $assess 'id.environment, id.kind, id.checkRef' 'id.environment, id.checkRef'
broken evidence-checker $assess 'id.kind, id.checkRef' 'id.kind'
broken evidence-digest $assess 'row.digest !== digest || ' ''
broken evidence-superseded $assess 'row.order! > current.order!' 'row.order! < current.order!'
broken evidence-conflict $assess "if (!isDeepStrictEqual(prior, row)) return 'invalid_evidence'" ''
broken attempts-unconditional $attempt 'WHERE attempt=? AND binding IS NULL' 'WHERE attempt=?'
broken attempts-grant-first $attempt 'if (row.binding !== null) return' "if (grant?.owned !== true) return 'denied'
  if (row.binding !== null) return"
broken claims-overlap $claim '(lease === current || overlaps(lease.scopes))' 'lease === current'
broken claims-replay $claim "if (prior) return prior.input === input ? structuredClone(prior.result) : 'conflict'" ''
broken claims-expiry $claim 'if (now < lease.expiresAtMs &&' 'if (now <= lease.expiresAtMs &&'
ls "$out"
