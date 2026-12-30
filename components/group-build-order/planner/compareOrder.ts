import { analyzeOrder } from './analyzeOrder.ts'
import { readOrder } from './readOrder.ts'

type Pin = { project: string, revision: string, grant: string }
type Ticket = { id: string, rank: number, needs: readonly string[] | null, closed?: boolean }
type Observation = Pin & { observedMs: number }
type Evidence = Observation & { landed: readonly string[], live: readonly string[] }
type Delivery = 'unknown' | 'landed' | 'live'
type Gap = { ticket: string, on?: string, reason: 'missing prerequisite' | 'unknown prerequisites' | 'restricted prerequisite' }
type Conflict = { ticket: string, on: string, reason: 'prerequisite ranked later' | 'prerequisite later in tie' }

/** One authorized observation. Lower ranks come first. A tracker closure alone proves no landing. */
export type RankedOrder = Observation & { rows: readonly Ticket[], evidence?: Evidence }

/** Independently supplied current access and freshness limits in milliseconds. */
export type OrderReader = Pin & { readable: readonly string[], asOfMs: number, maxAgeMs: number }

const key = (value: string) => typeof value === 'string' && value !== '' && value.trim() === value
const matches = (a: Pin, b: Pin) => a.project === b.project && a.revision === b.revision && a.grant === b.grant
const ms = (value: number) => Number.isSafeInteger(value) && value >= 0
const distinct = (ids: readonly string[]) =>
  Array.isArray(ids) && new Set(ids).size === ids.length && Array.from(ids).every(key)

/** Compare the creator's ranking with hard prerequisites. No work is scheduled. */
export function compareOrder(snapshot: RankedOrder, reader: OrderReader | null) {
  const denied = { kind: 'denied' } as const
  const invalid = { kind: 'invalid' } as const
  if (!snapshot || !reader || ![reader.project, reader.revision, reader.grant].every(key)
    || !matches(snapshot, reader) || !distinct(reader.readable)) return denied
  const { revision, observedMs, evidence } = snapshot
  const { asOfMs, maxAgeMs } = reader
  if (evidence !== undefined) {
    if (!evidence || !matches(evidence, reader)) return denied
    if (!ms(evidence.observedMs) || evidence.observedMs > asOfMs
      || !distinct(evidence.landed) || !distinct(evidence.live)) return invalid
  }
  if (!ms(asOfMs) || !ms(maxAgeMs) || !ms(observedMs) || observedMs > asOfMs
    || !Array.isArray(snapshot.rows)) return invalid
  const readable = new Set(reader.readable)
  for (const row of snapshot.rows) {
    if (!row || !readable.has(row.id)) return denied
    if (!Number.isSafeInteger(row.rank) || (row.closed !== undefined && typeof row.closed !== 'boolean')
      || (row.needs !== null && !distinct(row.needs))) return invalid
  }
  const stale = asOfMs - Math.min(observedMs, evidence?.observedMs ?? observedMs) > maxAgeMs
  const landed = new Set(evidence?.landed), live = new Set(evidence?.live)
  const delivery = (id: string): Delivery =>
    stale || !landed.has(id) ? 'unknown' : live.has(id) ? 'live' : 'landed'
  const ranked: readonly Ticket[] = snapshot.rows.toSorted((a, b) => a.rank - b.rank)
  const rows = ranked.map(({ id, rank, closed }) => ({ id, rank, closed: closed ?? null, delivery: delivery(id) }))
  const byId = new Map(rows.map(({ id, closed }, index) => [id, { index, closed }]))
  for (const id of [...landed, ...live]) if (!byId.has(id)) return denied
  for (const id of live) if (!landed.has(id)) return invalid

  // Only pass exact, visible endpoints. The planner also supports short aliases.
  const edges = [], gaps: Gap[] = [], conflicts: Conflict[] = []
  for (const [i, { id, needs, rank }] of ranked.entries()) {
    if (needs === null) {
      gaps.push({ ticket: id, reason: 'unknown prerequisites' })
      continue
    }
    let restricted = false
    for (const on of needs) {
      const target = byId.get(on)
      if (!readable.has(on)) restricted = true
      else if (target === undefined) gaps.push({ ticket: id, on, reason: 'missing prerequisite' })
      else {
        edges.push({ kind: 'depends_on', from: id, to: on })
        if (target.index > i) conflicts.push({ ticket: id, on,
          reason: rank === rows[target.index].rank ? 'prerequisite later in tie' : 'prerequisite ranked later' })
      }
    }
    if (restricted) gaps.push({ ticket: id, reason: 'restricted prerequisite' })
  }

  const view = { revision, observedMs, evidenceObservedMs: evidence?.observedMs ?? null, stale,
    counts: { input: snapshot.rows.length, output: rows.length }, rows, conflicts }
  const saved = readOrder({ revision, tickets: rows, edges, gates: [] })
  if (!saved.ok) return saved.cycle
    ? { kind: 'cycle', ...view, cycle: saved.cycle, gaps, waves: null } as const
    : invalid
  const analysis = analyzeOrder(saved.value, { revision, checks: stale ? [] : [...landed], gates: [] })
  if (!analysis.ok) return invalid
  const holds = analysis.holds.map(({ ticket, on }) => ({
    ticket, on, reason: stale ? 'stale evidence' : byId.get(on)?.closed ? 'closed without landing evidence' : 'unverified',
  } as const))
  return { kind: 'compared', ...view, holds: [...gaps, ...holds], waves: gaps.length ? null : analysis.waves } as const
}
