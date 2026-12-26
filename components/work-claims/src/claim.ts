/**
 * Acquire or release a set of scopes for an authenticated holder. Supply canonical resource IDs for all shared
 * files and publishing slots so two names for the same resource cannot bypass the claim.
 */
export type Claim = {
  repoId: string
  workKey: string
  scopes: readonly string[]
  holder: string
  op: string
  expectedGeneration: string
  ttlMs: number
  action: 'acquire' | 'release'
  child?: string
}

type Grant = { generation: string, expiresAtMs: number }
type Result = Grant | 'lost' | 'conflict'
type Lease = Grant & { holder: string, scopes: string[], children: Map<string, string[]> }
/** Current leases and replay receipts held together for one repository. */
export type RepositoryState = {
  leases: Map<string, Lease>
  receipts: Map<string, { input: string, result: Result }>
}

/**
 * Serialize work across tickets in one repository, sample time after locking and commit leases with their
 * receipts.
 */
export interface ConditionalStore {
  transact(repoId: string, decide: (state: RepositoryState, now: number) => Result): Result
}

/**
 * Acquire or release the requested resources atomically, returning the original result for a matching
 * replay.
 */
export function claim(request: Claim, store: ConditionalStore): Result {
  const { repoId, workKey, holder, op, expectedGeneration, ttlMs, action, child } = request
  const scopes = [...new Set(request.scopes)].sort()
  if (!repoId || !holder || !workKey || !op || !scopes.length || scopes.some(s => !s) ||
      !Number.isSafeInteger(ttlMs) || ttlMs <= 0 || !/^(0|[1-9][0-9]*)$/.test(expectedGeneration) ||
      (action !== 'acquire' && action !== 'release') ||
      (child !== undefined && (!child || action !== 'acquire'))) return 'conflict'
  const input = JSON.stringify([workKey, holder, scopes, expectedGeneration, ttlMs, action, child])

  return store.transact(repoId, ({ leases, receipts }, now) => {
    // A replay is a historical receipt. It never restores ownership.
    const prior = receipts.get(op)
    if (prior) return prior.input === input ? structuredClone(prior.result) : 'conflict'
    function record(result: Result) {
      receipts.set(op, { input, result: structuredClone(result) })
      return result
    }
    const current = leases.get(workKey)
    if ((current?.generation ?? '0') !== expectedGeneration) return record('lost')
    if (!Number.isSafeInteger(now) || !Number.isSafeInteger(now + ttlMs)) return 'conflict'
    const overlaps = (held: string[]) => scopes.some(scope => held.includes(scope))

    if (action === 'release' || child !== undefined) {
      if (!current || current.holder !== holder || now >= current.expiresAtMs ||
          !scopes.every(scope => current.scopes.includes(scope))) return record('lost')
      if (child !== undefined) {
        if (current.children.has(child) || [...current.children.values()].some(overlaps)) return record('lost')
        current.children.set(child, scopes)
        return record({ generation: current.generation, expiresAtMs: Math.min(current.expiresAtMs, now + ttlMs) })
      }
      if (scopes.length !== current.scopes.length) return record('lost')
      current.expiresAtMs = now
      return record({ generation: current.generation, expiresAtMs: now })
    }

    for (const lease of leases.values()) {
      if (now < lease.expiresAtMs && (lease === current || overlaps(lease.scopes))) return record('lost')
    }
    const grant = { generation: String(BigInt(expectedGeneration) + 1n), expiresAtMs: now + ttlMs }
    leases.set(workKey, { ...grant, holder, scopes, children: new Map() })
    return record(grant)
  })
}
