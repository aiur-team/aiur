import { isDeepStrictEqual } from 'node:util'
import type { RegistryObservation } from '../observe.ts'
import { planArtifacts, type ArtifactTarget } from '../plan.ts'
import type { PublicationLease, ReleasePlan } from '../publish.ts'

type Previous = PublicationLease['previous']

/**
 * The answers of one call of `observeTarget`, saved with the whole plan that it asked about. `read` names that call and is never used again.
 * Save all of it at once after the call, so that an interrupted call leaves nothing.
 */
export type Batch = { read: string, plan: ReleasePlan, observed: readonly RegistryObservation[] }

/** One target that nobody has verified in this read. The publisher saves no time, so the age stays unknown. */
export type Hold = {
  target: ArtifactTarget, createdMs: null
  /** The saved upload, also one of other bytes. Null means that none is unresolved, and unknown that nobody could read it. */
  attempt: ReturnType<Previous> | 'unknown'
  /** `not observed`: no answer of this read. `ambiguous`: several answers. `uncertain`: the registry gave no usable answer. */
  seen: 'not observed' | 'ambiguous' | 'uncertain' | 'absent' | 'conflict'
}

/** The plan as its owner would make it, or nothing if the saved one is damaged or names one destination twice. */
function usable(saved: ReleasePlan | null) {
  try {
    const { commit, channel, targets } = saved!
    // Anything else, such as {}, would convert to an empty list and look like a plan with nothing left.
    if (!Array.isArray(targets)) return
    const plan = planArtifacts({ commit, channel, changed: ['saved'],
      artifacts: Array.from(targets, (target, i) => ({ ...target, commit, id: String(i).padStart(9, '0'), inputs: ['saved'], requires: [] })) })
    return plan === 'invalid' ? undefined : plan
  } catch { return }
}

function look(target: ArtifactTarget, observed: readonly RegistryObservation[]): Hold['seen'] | 'verified' {
  const { digest: _, ...address } = target
  const rows = observed.filter(row => {
    const { digest: __, ...other } = row?.target ?? {}
    return isDeepStrictEqual(other, address)
  })
  if (!rows.length) return 'not observed'
  const [row] = rows
  if (rows.length > 1 || row.target.digest !== target.digest) return 'ambiguous'
  if (row.kind === 'verified') return row.digest === target.digest ? 'verified' : 'conflict'
  return row.kind === 'absent' || row.kind === 'conflict' ? row.kind : 'uncertain'
}

/**
 * List the targets of one known plan that still need verification. This only reads: it submits, records and retires nothing.
 * An open upload is no reason to list a target, because the publisher can verify it and keep the row. So counting open rows gives too many.
 * Only an exact verification of the same target and bytes takes it off the list, and never the one of a sibling. It does not tell who submitted it.
 * @param saved - The whole saved plan, or null if nobody could read it. A plan that was cut off when it was saved cannot be recognized here.
 * @param read - The newest read that the caller started for this plan, also if it did not finish. The caller saves that name before it asks the registry.
 * @param batch - Counts only with the same plan and the same `read`. Otherwise nothing is verified.
 * @param previous - The saved state of the publisher. It is asked once for each listed target and may throw.
 * @returns `complete` is true only if every target has one clear answer in this read. Then `holds` is exact, and an empty list means that nothing is left.
 * Otherwise some listed targets can be verified already, and an empty list means nothing.
 */
export function publicationHolds(saved: ReleasePlan | null, read: string, batch: Batch | null, previous: Previous): { complete: boolean, holds: Hold[] } {
  const plan = usable(saved)
  if (!plan) return { complete: false, holds: [] }
  const current = !!read && batch?.read === read && Array.isArray(batch.observed) && isDeepStrictEqual(usable(batch.plan), plan)
  const found = plan.targets.map(target => ({ target, seen: look(target, current ? batch.observed : []) }))
  const holds = found.flatMap(({ target, seen }): Hold[] => {
    if (seen === 'verified') return []
    let attempt: Hold['attempt'] = 'unknown'
    try {
      const row = previous(target)
      if (row === null) attempt = null
      else if (['open', 'rejected'].includes(row.kind) && typeof row.digest === 'string') attempt = { kind: row.kind, digest: row.digest }
    } catch { /* Unknown is the answer. */ }
    return [{ target, createdMs: null, attempt, seen }]
  })
  return { complete: current && found.every(({ seen }) => ['verified', 'absent', 'conflict'].includes(seen)), holds }
}
