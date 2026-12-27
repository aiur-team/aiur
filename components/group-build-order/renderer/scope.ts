import type { analyzeOrder, Order } from '../planner/analyzeOrder.ts'

/** Titles and links paired with waves and holds computed over the complete plan. */
export type AnnotatedOrder = {
  major: number
  order: Omit<Order, 'tickets'> & { tickets: readonly { id: string, title: string, url: string }[] }
  analysis: Extract<ReturnType<typeof analyzeOrder>, { ok: true }>
}
/** A feature selection and the exact tickets and gates the current reader may see. */
export type ReadScope = {
  revision: string, feature: string, selected?: string
  readable: { tickets: readonly string[], gates: readonly string[] }
}

/**
 * Project one feature on the server using the reader’s current scope and full-plan wave numbers.
 * Collapse hidden holds per ticket. A restricted or stale feature returns `staleScope`.
 */
export function projectScope({ major, order, analysis }: AnnotatedOrder, scope: ReadScope) {
  if (major !== 1) return 'unsupportedMajor'
  const readable = new Set(scope.readable.tickets), gates = new Set(scope.readable.gates)
  // An unknown and a restricted feature look the same to the reader.
  if (scope.revision !== order.revision || analysis.revision !== order.revision ||
      !readable.has(scope.feature) || !order.tickets.some(({ id }) => id === scope.feature)) return 'staleScope'

  // A Set visits items added during the loop, so this reaches every descendant once.
  const members = new Set([scope.feature]), trail = new Set([scope.feature])
  for (const id of members) for (const { kind, from, to } of order.edges) if (kind === 'contains' && from === id) members.add(to)
  for (const id of trail) for (const { kind, from, to } of order.edges) if (kind === 'contains' && to === id) trail.add(from)

  const linked = order.edges.filter(({ kind, from, to }) => kind === 'depends_on' && members.has(from) ||
    kind === 'serializes_with' && (members.has(from) || members.has(to)))
  const near = new Set([...members, ...linked.flatMap(({ from, to }) => [from, to])])
  const visible = new Set([...near].filter(id => readable.has(id)))

  const waves = new Map(analysis.waves.flatMap((ids, wave) => ids.map(id => [id, wave] as const)))
  const tickets = order.tickets.filter(({ id }) => visible.has(id))
    .map(({ id, title, url }) => ({ id, title, url, wave: waves.get(id), external: !members.has(id) }))
  const names = new Map(order.tickets.map(({ id, title, url }) => [id, { id, title, url }]))

  const holds: ({ ticket: string, on: string, kind: 'check' | 'gate' } | { ticket: string, restricted: true })[] = []
  const opaque = new Set<string>()
  for (const { ticket, on, kind } of analysis.holds) {
    if (!members.has(ticket) || !visible.has(ticket)) continue
    if (kind === 'gate' ? gates.has(on) : visible.has(on)) holds.push({ ticket, on, kind })
    // One hold per ticket. A count or kind would describe what is hidden.
    else if (!opaque.has(ticket)) { opaque.add(ticket); holds.push({ ticket, restricted: true }) }
  }

  // An unnamed hold always sits between readable checks and gates for its ticket.
  if (opaque.size) {
    const rank = (hold: (typeof holds)[number]) => 'restricted' in hold ? 1 : hold.kind === 'check' ? 0 : 2
    holds.sort((a, b) => a.ticket === b.ticket ? rank(a) - rank(b) : a.ticket < b.ticket ? -1 : 1)
  }

  return {
    revision: order.revision, feature: scope.feature,
    selected: scope.selected !== undefined && visible.has(scope.selected) ? scope.selected : null,
    breadcrumbs: [...trail].reverse().filter(id => readable.has(id)).map(id => names.get(id)!),
    tickets, holds,
    links: linked.filter(({ from, to }) => visible.has(from) && visible.has(to)).map(({ kind, from, to }) => ({ kind, from, to })),
    // False when anything near this feature was left out.
    complete: visible.size === near.size && !opaque.size && [...trail].every(id => readable.has(id)),
  }
}
