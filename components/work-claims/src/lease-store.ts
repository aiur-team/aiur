import type { Claim, ConditionalStore, RepositoryState } from './claim.ts'

type Result = ReturnType<ConditionalStore['transact']>

/** @internal Reject missing, negative and imprecise millisecond values. */
export const validTime = (ms: number) => Number.isSafeInteger(ms) && ms >= 0

/** @internal Advance time on every observation, including decisions which do not grant work. */
export function observeTime(state: RepositoryState, now: number): boolean {
  if (!validTime(now)) return false
  const last = state.observedAtMs
  if (last === undefined) {
    if (state.leases.size || state.receipts.size) return false
  } else if (!validTime(last) || now < last) return false
  state.observedAtMs = now
  return true
}

/** @internal Keep one clock and receipt order for every operation on a repository's leases. */
export function transactLease(store: ConditionalStore, { repoId, op, ttlMs }: Pick<Claim, 'repoId' | 'op' | 'ttlMs'>,
  input: string, decide: (leases: RepositoryState['leases'], now: number) => Result): Result {
  return store.transact(repoId, (state, now) => {
    // Even a lookup can be the only observation of expiry. A bad sample cannot hide an old receipt.
    const reliable = observeTime(state, now)
    const prior = state.receipts.get(op)
    if (prior) return prior.input === input ? structuredClone(prior.result) : 'conflict'
    if (!reliable || !validTime(now + ttlMs)) return 'conflict'
    const result = decide(state.leases, now)
    state.receipts.set(op, { input, result: structuredClone(result) })
    return result
  })
}
