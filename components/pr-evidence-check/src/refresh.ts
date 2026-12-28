import { isDeepStrictEqual } from 'node:util'
import { verify, type DescriptionRequest, type Inspection } from './verify.ts'

type Target = Pick<DescriptionRequest, 'repo' | 'pr'>

/**
 * Serialize a fresh authorized inspection and one journal insert for this PR.
 * Include all active attempts for the requirement, even if another run reported later.
 * Commit before returning. Retain the key after dispatch and across restarts, so the
 * host's restart policy, never an evidence reader, decides how to resume that request.
 */
export type RefreshHost = {
  transact<T>(target: Target, reserve: (state: {
    authorized: boolean, live: Inspection, journal: Map<string, DescriptionRequest>
  }) => T): T
}

/**
 * Record one request for the existing CI check. This never runs CI or starts a repair.
 * @returns A new durable request, an existing record, or a hold. After an unknown
 * reply ask again with the original key. Only the host can confirm dispatch.
 */
export function requestDescriptionCheck(request: Target & { key: string }, host: RefreshHost):
  'requested' | 'recorded' | 'withheld' | 'unknown' {
  if (!request) return 'withheld'
  const { repo, pr, key } = request
  if (typeof repo !== 'string' || !repo.trim() || !Number.isSafeInteger(pr) || pr < 1 ||
      typeof key !== 'string' || !key.trim()) return 'withheld'
  try {
    return host.transact({ repo, pr }, ({ authorized, live, journal }) => {
      if (authorized !== true || live.repo !== repo || live.pr !== pr) return 'withheld'
      const report = verify(live)
      if (report === 'invalidEvidence') return 'withheld'
      const current = report.descriptions?.find(row => row.kind === 'refresh' && row.request.key === key)
      if (current?.kind !== 'refresh') return 'withheld'
      if (journal.has(key)) return isDeepStrictEqual(journal.get(key), current.request) ? 'recorded' : 'unknown'
      journal.set(key, current.request)
      return 'requested'
    })
  } catch {
    return 'unknown'
  }
}
