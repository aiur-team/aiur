import { observeTime, transactLease, validTime } from './lease-store.ts'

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
type ChildGrant = Grant & { scopes: string[] }
type Lease = Grant & { holder: string, scopes: string[], children: Map<string, ChildGrant> }
/**
 * One repository's leases, receipts and latest authority time in milliseconds. Only a new empty
 * repository may omit the time. Persist each child's scopes, generation and original expiry together.
 */
export type RepositoryState = {
  leases: Map<string, Lease>
  receipts: Map<string, { input: string, result: Result }>
  observedAtMs?: number
}

/**
 * Serialize all tickets in one repository. Sample nonnegative authority milliseconds after locking.
 * Commit the entire state, including observedAtMs on refusals and receipt lookups, across restarts.
 */
export interface ConditionalStore {
  /** Run one synchronous decision against the locked state and the store's clock. */
  transact(repoId: string, decide: (state: RepositoryState, now: number) => Result): Result
}

/** Match the original child, parent holder, generation and requested resource IDs. */
export type ChildJob = Pick<Claim, 'repoId' | 'workKey' | 'holder' | 'expectedGeneration' | 'scopes'> & { child: string }

/**
 * Check a child's original scope, generation and expiry against the current parent and store time.
 * This answers only the ownership part of admission. It cannot prove cleanup or fence a later write.
 */
export function ownsChild(job: ChildJob, store: ConditionalStore): boolean {
  const { repoId, workKey, holder, expectedGeneration, child, scopes } = job
  let confirmedUntil: number | undefined
  const entitlement = store.transact(repoId, (state, now) => {
    confirmedUntil = undefined
    if (!observeTime(state, now)) return 'lost'
    const lease = state.leases.get(workKey)
    if (!lease || lease.holder !== holder || lease.generation !== expectedGeneration ||
        !validTime(lease.expiresAtMs) || now >= lease.expiresAtMs) return 'lost'
    const grant = lease.children?.get(child)
    if (!grant || grant.generation !== expectedGeneration || !validTime(grant.expiresAtMs) ||
        now >= grant.expiresAtMs || grant.expiresAtMs > lease.expiresAtMs ||
        !Array.isArray(grant.scopes) || !Array.isArray(lease.scopes) || !Array.isArray(scopes) || !scopes.length ||
        ![...scopes].every(scope => typeof scope === 'string' && scope && lease.scopes.includes(scope) && grant.scopes.includes(scope))) return 'lost'
    confirmedUntil = grant.expiresAtMs
    return { generation: grant.generation, expiresAtMs: grant.expiresAtMs }
  })
  // Require the store's synchronous reply to match the decision it just ran.
  return confirmedUntil !== undefined && entitlement !== null && typeof entitlement === 'object' &&
    !('then' in entitlement) && entitlement.generation === expectedGeneration && entitlement.expiresAtMs === confirmedUntil
}

/**
 * Acquire or release resources atomically. A matching replay returns history, never fresh authority.
 * Invalid time returns conflict. Child expiry ends admission but does not prove the worker stopped,
 * so the child's scope stays reserved for the generation.
 */
export function claim(request: Claim, store: ConditionalStore): Result {
  const { repoId, workKey, holder, op, expectedGeneration, ttlMs, action, child } = request
  const scopes = [...new Set(request.scopes)].sort()
  if (!repoId || !holder || !workKey || !op || !scopes.length || scopes.some(s => !s) ||
      !Number.isSafeInteger(ttlMs) || ttlMs <= 0 || !/^(0|[1-9][0-9]*)$/.test(expectedGeneration) ||
      (action !== 'acquire' && action !== 'release') ||
      (child !== undefined && (!child || action !== 'acquire'))) return 'conflict'
  const input = JSON.stringify([workKey, holder, scopes, expectedGeneration, ttlMs, action, child])

  return transactLease(store, request, input, (leases, now) => {
    const current = leases.get(workKey)
    if ((current?.generation ?? '0') !== expectedGeneration) return 'lost'
    const overlaps = (held: string[]) => scopes.some(scope => held.includes(scope))

    if (action === 'release' || child !== undefined) {
      if (!current || current.holder !== holder || !validTime(current.expiresAtMs) || now >= current.expiresAtMs ||
          !scopes.every(scope => current.scopes.includes(scope))) return 'lost'
      if (child !== undefined) {
        if (!current.children || current.children.has(child)) return 'lost'
        for (const sibling of current.children.values()) {
          if (!Array.isArray(sibling?.scopes) || overlaps(sibling.scopes)) return 'lost'
        }
        const grant = { generation: current.generation, expiresAtMs: Math.min(current.expiresAtMs, now + ttlMs) }
        current.children.set(child, { ...grant, scopes })
        return grant
      }
      if (scopes.length !== current.scopes.length) return 'lost'
      current.expiresAtMs = now
      return { generation: current.generation, expiresAtMs: now }
    }

    for (const lease of leases.values()) {
      if ((!validTime(lease.expiresAtMs) || now < lease.expiresAtMs) &&
          (lease === current || overlaps(lease.scopes))) return 'lost'
    }
    const grant = { generation: String(BigInt(expectedGeneration) + 1n), expiresAtMs: now + ttlMs }
    leases.set(workKey, { ...grant, holder, scopes, children: new Map() })
    return grant
  })
}
