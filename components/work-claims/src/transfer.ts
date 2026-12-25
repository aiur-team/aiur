import { claim, type Claim, type ConditionalStore } from './claim.ts'

// Name every scope of the lease. A partial renewal or handoff would split it.
// Release and replacement after expiry stay with claim.
export type HolderChange = Omit<Claim, 'action' | 'child'> &
  ({ action: 'renew', nextHolder?: never } | { action: 'transfer', nextHolder: string })

// The caller authenticates the holder and confirms the named successor.
// Only the store's authority time decides expiry. Requests carry no clock.
export function changeHolder(request: HolderChange, store: ConditionalStore): ReturnType<typeof claim> {
  const { repoId, workKey, holder, op, expectedGeneration, ttlMs, action, nextHolder } = request
  const scopes = [...new Set(request.scopes)].sort()
  if (!repoId || !workKey || !holder || !op || !scopes.length || scopes.some(s => !s) ||
      !Number.isSafeInteger(ttlMs) || ttlMs <= 0 || !/^(0|[1-9][0-9]*)$/.test(expectedGeneration) ||
      (action === 'transfer' ? !nextHolder || nextHolder === holder : action !== 'renew' || nextHolder !== undefined))
    return 'conflict'
  // Receipts share the claim namespace. The action keeps the inputs distinct.
  const input = JSON.stringify([workKey, holder, scopes, expectedGeneration, ttlMs, action, nextHolder])

  return store.transact(repoId, ({ leases, receipts }, now) => {
    // A replay is a historical receipt. It never restores ownership.
    const prior = receipts.get(op)
    if (prior) return prior.input === input ? structuredClone(prior.result) : 'conflict'
    if (!Number.isSafeInteger(now) || !Number.isSafeInteger(now + ttlMs)) return 'conflict'

    const current = leases.get(workKey)
    let result: ReturnType<typeof claim> = 'lost'
    if (current && current.generation === expectedGeneration && current.holder === holder &&
        now < current.expiresAtMs && scopes.length === current.scopes.length &&
        scopes.every(scope => current.scopes.includes(scope))) {
      if (nextHolder === undefined) {
        // Keep the generation and child grants. A short TTL never cuts a live lease.
        current.expiresAtMs = Math.max(current.expiresAtMs, now + ttlMs)
        result = { generation: current.generation, expiresAtMs: current.expiresAtMs }
      } else {
        // Child grants belong to the old generation. The successor starts with none.
        result = { generation: String(BigInt(current.generation) + 1n), expiresAtMs: now + ttlMs }
        leases.set(workKey, { ...result, holder: nextHolder, scopes, children: new Map() })
      }
    }
    receipts.set(op, { input, result: structuredClone(result) })
    return result
  })
}
