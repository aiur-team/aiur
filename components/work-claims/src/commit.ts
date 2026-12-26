import type { RepositoryState } from './claim.ts'

// The caller authenticates the holder and names one canonical scope from its lease.
// op is the operation key. A retry keeps it, even over a new connection.
// digest identifies the exact prepared effect.
export type Commit = {
  repoId: string
  workKey: string
  scope: string
  holder: string
  generation: string
  op: string
  digest: string
}

type State = Pick<RepositoryState, 'leases'> & { receipts: ReadonlyMap<string, Commit> }
type Result = { receipt: Commit } | 'lost' | 'conflict' | 'unsupported'
export interface Destination {
  // True only if every lease change, the effect and its receipt share one serialized write here.
  // A backend that can only read the lease first must say false.
  fenced: boolean
  // Run decide after any lock wait, on live leases and this repository's receipts, with the
  // destination's own clock. If write is present, save that receipt and the effect with that
  // digest together. Otherwise save nothing. Throw if the outcome is unclear.
  transact(repoId: string, decide: (state: State, now: number) => { write?: Commit, result: Result }): Promise<Result>
}

// Only the lease holder commits. A child grant carries no saved expiry, so it cannot be checked here.
export async function commitEffect(request: Commit, destination: Destination): Promise<Result | 'uncertain'> {
  const { repoId, workKey, scope, holder, generation, op, digest } = request
  if (![repoId, workKey, scope, holder, op, digest].every(s => s?.trim()) || !/^[1-9][0-9]*$/.test(generation)) return 'conflict'
  if (destination.fenced !== true) return 'unsupported'
  const wanted: Commit = { repoId, workKey, scope, holder, generation, op, digest }

  try {
    return await destination.transact(repoId, ({ leases, receipts }, now) => {
      // A replay is a historical receipt. It writes nothing and never restores ownership.
      const prior = receipts.get(op)
      if (prior) {
        const same = (Object.keys(wanted) as (keyof Commit)[]).every(name => prior[name] === wanted[name])
        return { result: same ? { receipt: prior } : 'conflict' }
      }
      if (!Number.isSafeInteger(now)) return { result: 'unsupported' }
      const lease = leases.get(workKey)
      // An unchanged generation is not enough. Equality with expiry is too late.
      if (!lease || lease.holder !== holder || lease.generation !== generation ||
          !(now < lease.expiresAtMs) || !lease.scopes.includes(scope)) return { result: 'lost' }
      return { write: wanted, result: { receipt: wanted } }
    })
  } catch {
    // The write may have happened. Recover with the same op.
    return 'uncertain'
  }
}
