import { createHash } from 'node:crypto'
import { windowStart, type Period } from './plan.ts'

/** One named snapshot. A null item list means its coverage is incomplete. */
export type Source = {
  name: string
  // Everything the source holds now, with who wrote it. null when the source is
  // missing, or when part of it could not be read.
  items: readonly { id: string, digest: string, by: string }[] | null
}
/** Evidence the caller saves with a successful reservation for this window. */
export type Checkpoint = { windowUtcMs: number, evidence: string }
/** Inputs for one wakeup, including held work and authors whose own writes should be ignored. */
export type Wake = {
  enabled: boolean
  // Without a period, every change is due and all of them share window zero.
  period?: Period
  nowMs: number
  sources: readonly Source[]
  // The writers whose own records are no new work, such as this trigger's audit.
  ignoreBy: ReadonlySet<string>
  checkpoint?: Checkpoint
  // True while a draft or a hold forbids the action.
  held?: boolean
}

const text = (value: unknown) => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()

/**
 * Check only the latest window after a late wakeup.
 * @returns A reason to wait, missing source names or fresh evidence for the reservation owner.
 */
export function dueWindow({ enabled, period, nowMs, sources, ignoreBy, checkpoint, held = false }: Wake) {
  if (enabled !== true) return 'ignored'
  const lastWindow = checkpoint?.windowUtcMs, prior = checkpoint?.evidence
  if (checkpoint !== undefined && (!Number.isSafeInteger(lastWindow) || !text(prior))) return 'invalidInput'
  const seen = new Map<string, [string, string][] | null>()
  for (const { name, items } of sources) {
    if (!text(name) || seen.has(name)) return 'invalidInput'
    const found = new Map<string, string>(), versions = new Map<string, string>()
    let complete = items !== null
    for (const { id, digest, by } of items ?? []) {
      // Two versions of one item mean the source changed while it was read,
      // whoever wrote them.
      if (![id, digest, by].every(text) || (versions.get(id) ?? digest) !== digest) complete = false
      versions.set(id, digest)
      if (!ignoreBy.has(by)) found.set(id, digest)
    }
    seen.set(name, complete ? [...found].sort(([a], [b]) => a < b ? -1 : 1) : null)
  }
  const windowUtcMs = period === undefined ? 0 : windowStart(period, nowMs)
  if (!seen.size || typeof held !== 'boolean' || ![nowMs, windowUtcMs].every(Number.isSafeInteger)) return 'invalidInput'

  // An unread source could hide a change, so this is not the same as no change.
  const gap = [...seen].filter(([, items]) => !items).map(([name]) => name).sort()
  if (gap.length) return { gap }
  // The clock may also have moved back behind the last window.
  if (period !== undefined && lastWindow !== undefined && windowUtcMs <= lastWindow) return 'notDue'
  const evidence = createHash('sha256').update(JSON.stringify([...seen].sort(([a], [b]) => a < b ? -1 : 1))).digest('hex')
  if (prior !== undefined ? evidence === prior : [...seen.values()].every(items => !items!.length)) return 'unchanged'
  // Nothing is saved while held, so the same work is due once the hold ends.
  if (held) return 'held'
  return { gap: undefined, windowUtcMs, evidence }
}
