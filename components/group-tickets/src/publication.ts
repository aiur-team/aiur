type Policy = { target: string, revision: string }

/**
 * One intended publication. Bind key to its stable identity from reservation through opening.
 * A repair can only update the named PR at its current head.
 */
export type PublicationIntent = Policy & { key: string } & (
  | { kind: 'reserve' | 'publish' }
  | { kind: 'repair', pull: string, head: string }
)

/**
 * One complete, permission-filtered reading for the project, repository and branch in target.
 * Revision identifies current policy. Use authority milliseconds and an exclusive expiry.
 * Include every open PR, even an external one, and every outstanding reservation key.
 * A PR and its own reservation share a key. Only the authority may establish that link.
 * Resolve overlap against this proposal and head using Repo Events, including previous names.
 * Null overlap means unknown. A null limit forbids additions. Null freezeAbove disables the freeze.
 */
export type PublicationWindow = Policy & {
  observedAtMs: number
  expiresAtMs: number
  complete: boolean
  healthy: boolean
  limit: number | null
  freezeAbove: { nonDrafts: number, conflicts: number } | null
  reserved: readonly string[]
  pulls: readonly {
    id: string, key: string, head: string
    draft: boolean, held: boolean, conflict: boolean, overlap: boolean | null
  }[]
}

const natural = (n: number) => Number.isSafeInteger(n) && n >= 0
const named = (id: string) => typeof id === 'string' && id.isWellFormed() && id.trim() !== ''

function current(intent: PublicationIntent, facts: PublicationWindow, now: number) {
  const { target, revision, limit, freezeAbove, observedAtMs, expiresAtMs } = facts
  return named(target) && named(revision) && named(intent.key) &&
    intent.target === target && intent.revision === revision &&
    (intent.kind === 'reserve' || intent.kind === 'publish' ||
      (intent.kind === 'repair' && named(intent.pull) && named(intent.head))) &&
    facts.complete === true && typeof facts.healthy === 'boolean' &&
    natural(now) && natural(observedAtMs) && natural(expiresAtMs) && observedAtMs <= now && now < expiresAtMs &&
    (limit === null || natural(limit)) && (freezeAbove === null ||
      (natural(freezeAbove?.nonDrafts) && natural(freezeAbove?.conflicts))) &&
    Array.isArray(facts.reserved) && Array.isArray(facts.pulls)
}

/**
 * Check one optional repository limit separately from pacing. A fit grants nothing.
 * Recompute inside the Work Claims transaction that reserves scopes and again at the
 * destination write. Bind target, key, current policy, complete heads, reservations,
 * grant, holds, funding and lease to the exact effect. Reconcile lost replies by key.
 * @param nowMs - Time sampled by the authority after locking the repository.
 * @returns Unknown on stale or ambiguous evidence. A funded repair can reuse its own
 * existing place during a freeze. Only a new reservation increases demand.
 */
export function assessPublication(intent: PublicationIntent, facts: PublicationWindow, nowMs: number) {
  const unknown = { status: 'unknown' } as const
  if (!intent || !facts || !current(intent, facts, nowMs)) return unknown
  const reserved = new Set(facts.reserved)
  if (reserved.size !== facts.reserved.length || ![...reserved].every(named)) return unknown

  const ids = new Set<string>()
  const byKey = new Map<string, PublicationWindow['pulls'][number]>()
  const blocking: string[] = [], held: string[] = [], drafts: string[] = []
  let conflicts = 0
  for (const row of facts.pulls) {
    if (!row || !named(row.id) || !named(row.key) || !named(row.head) ||
        typeof row.overlap !== 'boolean' || typeof row.conflict !== 'boolean' ||
        typeof row.held !== 'boolean' || typeof row.draft !== 'boolean' ||
        ids.has(row.id) || byKey.has(row.key)) return unknown
    ids.add(row.id)
    byKey.set(row.key, row)
    if (row.conflict) conflicts++
    if (row.held) held.push(row.id)
    if (row.draft) drafts.push(row.id)
    if (row.overlap && !(intent.kind === 'repair' && intent.key === row.key)) blocking.push(row.id)
  }

  const { limit, freezeAbove } = facts
  const count = new Set([...reserved, ...byKey.keys()]).size
  const nonDrafts = ids.size - drafts.length
  const frozen = freezeAbove !== null &&
    (!facts.healthy || nonDrafts > freezeAbove.nonDrafts || conflicts > freezeAbove.conflicts)
  const summary = { count, limit, frozen, nonDrafts, conflicts, ageMs: nowMs - facts.observedAtMs,
    blocking: blocking.sort(), held: held.sort(), drafts: drafts.sort() }
  const open = byKey.get(intent.key)

  let fits: boolean
  if (intent.kind === 'repair') {
    fits = open?.id === intent.pull && open.head === intent.head && !open.held && !blocking.length
  } else if (open || frozen || blocking.length || limit === null) {
    fits = false
  } else if (intent.kind === 'reserve') {
    fits = !reserved.has(intent.key) && count < limit
  } else {
    fits = reserved.has(intent.key) && count <= limit
  }
  const status: 'fits' | 'hold' = fits ? 'fits' : 'hold'
  return { ...summary, status }
}
