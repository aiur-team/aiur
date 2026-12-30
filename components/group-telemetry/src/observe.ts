import { createHash } from 'node:crypto'

/** One source event for a run attempt, including its sequence, revision and original bytes. */
export type Observation = {
  scope: { project: string, run: string, attempt: string }
  source?: string // Original producer, never the mirror's delivery ID.
  epoch: string
  seq: number
  revision: number
  occurredMs?: number | null
  kind: string
  bytes: Uint8Array
  dataRef: string
  carriedFromSeq?: number
}

type RecordEntry = Readonly<{
  revision: number
  occurredMs: number | null
  kind: string
  digest: string
  dataRef: string
  carriedFromSeq: number | null
}>

/** Recorded observation revisions indexed by the original event identity. */
export type Store = Map<string, readonly RecordEntry[]>

function counter(value: number) {
  return Number.isSafeInteger(value) && value >= 0
}

/**
 * Record one revision under its original event identity using a single synchronous writer.
 * A mirror can move the data reference. Compare bytes and semantic metadata to distinguish duplicates from conflicts.
 * Revisions append in arrival order. The greatest revision at a position supplies the current value.
 * @returns `superseded` for a new revision of a known event, even when that revision arrived late.
 */
export function observe(event: Observation, store: Pick<Store, 'get' | 'set'>) {
  const { scope, source, epoch, seq, revision, kind, bytes, dataRef } = event
  const origin = [scope?.project, scope?.run, scope?.attempt, source, epoch]
  const occurredMs = event.occurredMs ?? null
  const carriedFromSeq = event.carriedFromSeq ?? null
  if (![...origin, kind, dataRef].every(s => typeof s === 'string' && s.trim()) ||
      !counter(seq) || !counter(revision) || !(bytes instanceof Uint8Array) ||
      (occurredMs !== null && !Number.isSafeInteger(occurredMs)) ||
      (carriedFromSeq !== null && !counter(carriedFromSeq))) return 'unattributed'

  const key = JSON.stringify([...origin, seq])
  const metadata = JSON.stringify([kind, occurredMs, carriedFromSeq])
  const digest = createHash('sha256').update(metadata).update(bytes).digest('hex')
  try {
    const history = store.get(key) ?? []
    const prior = history.find(entry => entry.revision === revision)
    if (prior) return prior.digest === digest ? 'duplicate' : 'conflict'

    store.set(key, [...history, { revision, occurredMs, kind, digest, dataRef, carriedFromSeq }])
    return history.length ? 'superseded' : 'inserted'
  } catch {
    return 'unavailable'
  }
}
