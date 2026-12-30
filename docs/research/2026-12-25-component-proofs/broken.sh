#!/usr/bin/env bash
# broken.sh COMPONENTS OUT [current] : copies of the components, each with one deliberate mistake.
set -euo pipefail
from=$1 out=$2
mode=${3:-original}
[[ $# -le 3 && ( $mode == original || $mode == current ) ]] || exit 2
here=$(dirname "$(realpath "$0")")
broken() { # name file old new
  mkdir -p "$out/$1/$(dirname "$2")"
  if [[ $mode == current ]]; then
    case $1 in
      attempts-*) cp "$from"/group-runner/src/{admission,identity}.ts "$out/$1/group-runner/src/" ;;
      claims-*) cp "$from"/work-claims/src/{claim,lease-store}.ts "$out/$1/work-claims/src/" ;;
    esac
  fi
  node "$here/replace.mts" "$from/$2" "$out/$1/$2" "$3" "$4"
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
if [[ $mode == current ]]; then
  broken evidence-dispute $assess "if (attempts.has(identity)) return 'unverified'" ''
  store=work-claims/src/lease-store.ts
  broken claims-replay "$store" "if (prior) return prior.input === input ? structuredClone(prior.result) : 'conflict'" ''
  broken claims-lost-receipt "$store" 'state.receipts.set(op, { input' "if (result !== 'lost' || !state.receipts.size) state.receipts.set(op, { input"
  broken claims-expiry $claim 'now < lease.expiresAtMs' 'now <= lease.expiresAtMs'
else
  broken claims-replay $claim "if (prior) return prior.input === input ? structuredClone(prior.result) : 'conflict'" ''
  broken claims-lost-receipt $claim 'receipts.set(op, { input' "if (result !== 'lost' || !receipts.size) receipts.set(op, { input"
  broken claims-expiry $claim 'if (now < lease.expiresAtMs &&' 'if (now <= lease.expiresAtMs &&'
fi
ls "$out"
