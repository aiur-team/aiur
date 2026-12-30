import { analyzeOrder, type Order } from './analyzeOrder.ts'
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
  const { revision, observedMs, evidence, rows: input } = snapshot
  const { asOfMs, maxAgeMs } = reader
  if (!ms(asOfMs) || !ms(maxAgeMs)) return invalid
  if (evidence !== undefined) {
    if (!evidence || !matches(evidence, reader)) return denied
    if (!ms(evidence.observedMs) || evidence.observedMs > asOfMs
      || !distinct(evidence.landed) || !distinct(evidence.live)) return invalid
  }
  if (!ms(observedMs) || observedMs > asOfMs || !Array.isArray(input)) return invalid
  const readable = new Set(reader.readable)
  const ranked: Ticket[] = []
  for (const row of input) {
    if (!row) return denied
    const { id, rank, closed, needs } = row
    if (!readable.has(id)) return denied
    if (!Number.isSafeInteger(rank) || (closed !== undefined && typeof closed !== 'boolean')
      || (needs !== null && !distinct(needs))) return invalid
    ranked.push({ id, rank, closed, needs })
  }
  const stale = asOfMs - Math.min(observedMs, evidence?.observedMs ?? observedMs) > maxAgeMs
  const landed = new Set(evidence?.landed), live = new Set(evidence?.live)
  const delivery = (id: string): Delivery =>
    stale || !landed.has(id) ? 'unknown' : live.has(id) ? 'live' : 'landed'
  ranked.sort((a, b) => a.rank - b.rank)
  const rows = ranked.map(({ id, rank, closed }) => ({ id, rank, closed: closed ?? null, delivery: delivery(id) }))
  const byId = new Map(rows.map(({ id, closed }, index) => [id, { index, closed }]))
  for (const id of [...landed, ...live]) if (!byId.has(id)) return denied
  for (const id of live) if (!landed.has(id)) return invalid

  const edges: Order['edges'] = [], gaps: Gap[] = [], conflicts: Conflict[] = []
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
    counts: { input: input.length, output: rows.length }, rows, conflicts }
  const hold = (ticket: string, on: string) => ({
    ticket, on, reason: stale ? 'stale evidence' : byId.get(on)?.closed ? 'closed without landing evidence' : 'unverified',
  } as const)

  // Qualify every parser key, including IDs ending in a slash. Otherwise 11 aliases team/11.
  const suffix = '/ticket'
  const saved = readOrder({ revision, gates: [],
    tickets: rows.map(({ id }) => ({ id: id + suffix })),
    edges: edges.map(({ kind, from, to }) => ({ kind, from: from + suffix, to: to + suffix })),
  })
  if (!saved.ok) {
    if (!saved.cycle) return invalid
    const cycle = saved.cycle.map(key => key.slice(0, -suffix.length))
    // No waves can be computed, but direct unmet checks still explain each visible link.
    const lexical = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0
    const holds = edges.filter(({ to }) => delivery(to) === 'unknown')
      .map(({ from, to }) => hold(from, to))
      .sort((a, b) => lexical(a.ticket, b.ticket) || lexical(a.on, b.on))
    return { kind: 'cycle', ...view, cycle, gaps, holds: [...gaps, ...holds], waves: null } as const
  }
  // The analyzer accepts exact keys directly. Keep its lexical order over the host's IDs.
  const analysis = analyzeOrder({ revision, tickets: rows, edges, gates: [] },
    { revision, checks: stale ? [] : [...landed], gates: [] })
  if (!analysis.ok) return invalid
  const holds = analysis.holds.map(({ ticket, on }) => hold(ticket, on))
  return { kind: 'compared', ...view, holds: [...gaps, ...holds], waves: gaps.length ? null : analysis.waves } as const
}

type Link = { ticket: string, on: string }
type HistoricalLink = Link & { lastObserved: 'closed' | 'open' | 'unknown' }

/**
 * Group holds for display, with observed open prerequisites first.
 * @param result - The unchanged result of a current, authorized compareOrder call.
 * @returns Nonempty groups in display order, or the original refusal.
 */
export function summarizePrerequisites(result: ReturnType<typeof compareOrder>) {
  if (result.kind === 'denied' || result.kind === 'invalid') return result
  const { kind, revision, stale, rows, holds } = result
  const byId = new Map(rows.map(({ id, closed }, index) => [id, { index, closed }]))
  const ordered = [...holds].sort((a, b) => byId.get(a.ticket)!.index - byId.get(b.ticket)!.index)
  const open: Link[] = [], unknown: Link[] = [], unconfirmed: Link[] = []
  const historical: HistoricalLink[] = []
  const unknownLists: { ticket: string }[] = []
  const outside = new Set<string>()
  for (const { ticket, on, reason } of ordered) {
    if (reason === 'missing prerequisite' || reason === 'restricted prerequisite') {
      outside.add(ticket)
      continue
    }
    if (on === undefined) {
      unknownLists.push({ ticket })
      continue
    }
    const closed = byId.get(on)?.closed
    if (stale) {
      const lastObserved = closed === true ? 'closed' : closed === false ? 'open' : 'unknown'
      historical.push({ ticket, on, lastObserved })
    } else if (closed === false) open.push({ ticket, on })
    else if (closed === true) unconfirmed.push({ ticket, on })
    else unknown.push({ ticket, on })
  }
  const groups = [
    { kind: 'open', label: 'Open prerequisite', items: open },
    { kind: 'stale', label: 'Stale evidence', items: historical },
    { kind: 'unknown', label: 'Prerequisite status unknown', items: unknown },
    { kind: 'unknown-list', label: 'Prerequisites unknown', items: unknownLists },
    { kind: 'outside', label: 'Prerequisite outside this list', items: Array.from(outside, ticket => ({ ticket })) },
    { kind: 'unconfirmed', label: 'Landing unconfirmed', items: unconfirmed },
  ] as const
  return { kind, revision, stale, groups: groups.filter(group => group.items.length) }
}
