import type { readOrder } from './readOrder.ts'

type Saved = Extract<ReturnType<typeof readOrder>, { ok: true }>['value']
/** The tickets, gates and dependency edges for one saved revision. */
export type Order = Pick<Saved, 'revision' | 'edges'> & { tickets: readonly { id: string }[], gates: readonly { key: string }[] }
/** Checks and gates confirmed at this revision. Unlisted prerequisites remain outstanding. */
export type Verified = { revision: string, checks: readonly string[], gates: readonly string[] }
/** A check or gate that prevents a ticket from starting. */
export type Hold = { ticket: string, on: string, kind: 'check' | 'gate' }

const lexical = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0
const sorted = (values: Iterable<string>) => [...values].sort(lexical)

/**
 * Compute dependency waves, a critical path, serialization conflicts and unmet checks or gates.
 * Verified results must match the plan revision. A wave position never grants permission to start.
 */
export function analyzeOrder({ revision, tickets, gates, edges }: Order, verified?: Verified) {
  const invalid = (path: string, message: string) => ({ ok: false, path, message }) as const
  if (verified && verified.revision !== revision) return invalid('verified.revision', 'Stale revision')
  const needs = new Map(tickets.map(({ id }) => [id, new Set<string>()]))
  const gateKeys = new Set(gates.map(gate => gate.key))
  const checked = new Set(verified?.checks), opened = new Set(verified?.gates)
  const conflicts = new Map<string, [string, string]>(), holds = new Map<string, Hold>()
  function hold(ticket: string, on: string, kind: Hold['kind']) { holds.set(JSON.stringify([ticket, kind, on]), { ticket, on, kind }) }

  for (const [i, { kind, from, to }] of edges.entries()) {
    if (!needs.has(from)) return invalid('edges[' + i + '].from', 'Unknown ticket')
    if (kind === 'gates' ? !gateKeys.has(to) : !needs.has(to)) return invalid('edges[' + i + '].to', 'Unknown target')
    if (kind === 'depends_on') {
      needs.get(from)!.add(to)
      if (!checked.has(to)) hold(from, to, 'check')
    } else if (kind === 'gates') {
      if (!opened.has(to)) hold(from, to, 'gate')
    } else if (kind === 'serializes_with') {
      const pair = sorted([from, to]) as [string, string]
      conflicts.set(JSON.stringify(pair), pair)
    }
    // contains and suggested_after describe the plan but never change its order.
  }

  // Take every ticket whose prerequisites are all in earlier waves.
  const depth = new Map<string, number>(), waves: string[][] = []
  let left = sorted(needs.keys())
  while (left.length) {
    const wave = left.filter(id => [...needs.get(id)!].every(need => depth.has(need)))
    if (!wave.length) {
      // Everything left waits on something left, so following it must repeat a ticket.
      const trail = [left[0]]
      for (;;) {
        const next = sorted(needs.get(trail.at(-1)!)!).find(need => !depth.has(need))!
        const start = trail.indexOf(next)
        if (start < 0) { trail.push(next); continue }
        const loop = trail.slice(start), first = loop.indexOf(sorted(loop)[0])
        const cycle = [...loop.slice(first), ...loop.slice(0, first), loop[first]]
        return { ...invalid('edges', 'Cycle'), cycle }
      }
    }
    for (const id of wave) depth.set(id, waves.length)
    waves.push(wave)
    left = left.filter(id => !depth.has(id))
  }

  // Walk back from the last wave. The smallest ID wins each tie.
  const criticalPath: string[] = []
  for (let id = waves.at(-1)?.[0]; id !== undefined;) {
    criticalPath.unshift(id)
    const before = depth.get(id)! - 1
    id = sorted(needs.get(id)!).find(need => depth.get(need) === before)
  }
  return {
    ok: true, revision, waves, criticalPath,
    conflicts: [...conflicts.values()].sort((a, b) => lexical(a[0], b[0]) || lexical(a[1], b[1])),
    holds: [...holds.values()].sort((a, b) => lexical(a.ticket, b.ticket) || lexical(a.kind, b.kind) || lexical(a.on, b.on)),
  } as const
}
