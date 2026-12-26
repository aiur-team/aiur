import type { claim, Claim, ConditionalStore } from './claim.ts'
import { transactLease, validTime } from './lease-store.ts'

/** Renew a live lease or transfer all its resources to a confirmed successor. */
export type HolderChange = Omit<Claim, 'action' | 'child'> &
  ({ action: 'renew', nextHolder?: never } | { action: 'transfer', nextHolder: string })

/**
 * Renew or transfer the live lease. Renewal preserves each child's original expiry. Unreliable time
 * returns conflict. Exact retries return the historical result without changing authority.
 */
export function changeHolder(request: HolderChange, store: ConditionalStore): ReturnType<typeof claim> {
  const { repoId, workKey, holder, op, expectedGeneration, ttlMs, action, nextHolder } = request
  const scopes = [...new Set(request.scopes)].sort()
  if (!repoId || !workKey || !holder || !op || !scopes.length || scopes.some(s => !s) ||
      !Number.isSafeInteger(ttlMs) || ttlMs <= 0 || !/^(0|[1-9][0-9]*)$/.test(expectedGeneration) ||
      (action === 'transfer' ? !nextHolder || nextHolder === holder : action !== 'renew' || nextHolder !== undefined))
    return 'conflict'
  // Receipts share the claim namespace. The action keeps the inputs distinct.
  const input = JSON.stringify([workKey, holder, scopes, expectedGeneration, ttlMs, action, nextHolder])

  return transactLease(store, request, input, (leases, now) => {
    const current = leases.get(workKey)
    if (!current || current.generation !== expectedGeneration || current.holder !== holder ||
        !validTime(current.expiresAtMs) || now >= current.expiresAtMs ||
        scopes.length !== current.scopes.length || !scopes.every(scope => current.scopes.includes(scope))) return 'lost'
    if (nextHolder === undefined) {
      // Keep the generation and child grants. A short TTL never cuts a live lease.
      current.expiresAtMs = Math.max(current.expiresAtMs, now + ttlMs)
      return { generation: current.generation, expiresAtMs: current.expiresAtMs }
    }
    // Child grants belong to the old generation. The successor starts with none.
    const result = { generation: String(BigInt(current.generation) + 1n), expiresAtMs: now + ttlMs }
    leases.set(workKey, { ...result, holder: nextHolder, scopes, children: new Map() })
    return result
  })
}
