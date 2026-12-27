import type { Claim, RepositoryState } from './claim.ts'
import { observeTime, validTime } from './lease-store.ts'

/** The authenticated holder's operation. The digest binds the intended change and target revision. */
export type Effect = Readonly<Pick<Claim, 'repoId' | 'workKey' | 'holder' | 'op'> & {
  generation: string
  scope: string
  place?: string
  digest: string
}>

type Outcome = { id: string } | 'lost' | 'conflict' | 'unsupported' | 'uncertain'

/** Locked destination state for this repository, sharing the claim store's authoritative millisecond clock. */
export interface EffectTransaction {
  claims: RepositoryState
  nowMs: number
  receipts: Map<string, Effect>
  /** Current authority for this exact operation, including target, capacity, holds and any repair exception. */
  access: 'publish' | 'history' | 'denied' | 'unknown'
  /**
   * Stage this operation in the same transaction as its receipt, before returning. Throw to abort both.
   * Any returned value, such as a promise, is refused, because an unfinished write proves nothing.
   */
  write(): undefined
}

/** A backend offering only a preflight check must omit transactEffect. */
export interface Destination {
  /**
   * After waiting, decide and commit synchronously with current access and lease. Persist clock observations on refusal.
   * Return the answer of decide unchanged, only after the commit. If decide throws, roll back and let the error pass.
   */
  transactEffect?(effect: Effect, decide: (transaction: EffectTransaction) => Outcome): Outcome
}

// Keep a rejection of a refused promise from ending the process. Never call another object's own then method:
// a lazy query would start its write there.
function silence(value: unknown) {
  try {
    void Promise.prototype.then.call(value, undefined, () => {})
  } catch { /* Not a promise. */ }
}

function publish(effect: Effect, tx: EffectTransaction): Outcome {
  const reliable = observeTime(tx.claims, tx.nowMs)
  if (tx.access === 'denied') return 'lost'
  if (tx.access !== 'publish' && tx.access !== 'history') return 'uncertain'

  const { repoId, workKey, holder, generation, scope, op, digest, place } = effect
  const saved = tx.receipts.get(op)
  if (saved) {
    if (saved.repoId !== repoId || saved.workKey !== workKey || saved.holder !== holder ||
        saved.generation !== generation || saved.scope !== scope || saved.op !== op ||
        saved.digest !== digest || saved.place !== place) return 'conflict'
    return { id: op }
  }

  if (tx.access !== 'publish') return 'lost'
  if (!reliable) return 'uncertain'
  const lease = tx.claims.leases.get(workKey)
  if (!lease || lease.holder !== holder || lease.generation !== generation ||
      !validTime(lease.expiresAtMs) || tx.nowMs >= lease.expiresAtMs ||
      !Array.isArray(lease.scopes) || !lease.scopes.includes(scope) ||
      (place !== undefined && !lease.scopes.includes(place))) return 'lost'

  const pending: unknown = tx.write()
  if (pending !== undefined) {
    silence(pending)
    throw new TypeError('write must finish before it returns')
  }
  tx.receipts.set(op, effect)
  return { id: op }
}

/**
 * Publish once, or recover the same repository-scoped operation ID with current read access.
 * A receipt is historical. Reconcile an uncertain answer with the same key and content.
 * A destination that answers with a promise, or with anything but the decision, is uncertain: it may have acted.
 * This cannot undo a write that escaped the destination's own transaction.
 */
export function commitEffect(request: Effect, destination: Destination): Outcome {
  if (typeof destination.transactEffect !== 'function') return 'unsupported'
  const { repoId, workKey, holder, op, generation, scope, digest, place } = request
  const ids = [repoId, workKey, holder, op, generation, scope, digest]
  if (place !== undefined) ids.push(place)
  if (ids.some(id => typeof id !== 'string' || !id) || !/^[1-9][0-9]*$/.test(generation)) return 'conflict'
  const effect = Object.freeze({ repoId, workKey, holder, op, generation, scope, digest, place })
  let decision: Outcome | undefined, open = true
  try {
    const answer: unknown = destination.transactEffect(effect, tx => {
      if (!open) throw new Error('the transaction is over')
      decision = undefined
      return decision = publish(effect, tx)
    })
    if (decision !== undefined && answer === decision) return decision
    silence(answer)
  } catch { /* The destination may have acted before it failed. */ } finally {
    open = false
  }
  return 'uncertain'
}
